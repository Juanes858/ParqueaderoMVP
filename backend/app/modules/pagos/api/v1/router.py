from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import Clock, get_clock
from app.core.database import get_db
from app.modules.accesos.infrastructure.models import Sede
from app.modules.auth.api.dependencies import requiere_rol
from app.modules.auth.domain.entities import Rol
from app.modules.cobros.domain.states import TransicionCobroInvalidaError
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.pagos.application.services import (
    ConfirmarPagoPasarelaUseCase,
    CrearIntencionPagoUseCase,
    RegistrarPagoEfectivoUseCase,
    ValidarPagoPorCodigoUseCase,
)
from app.modules.pagos.domain.exceptions import (
    CobroNoEncontradoError,
    CobroYaPagadoError,
    IntentoPagoNoEncontradoError,
    PagoNoPermitidoError,
    PaseNoEncontradoError,
    ReferenciaPagoEnUsoError,
)
from app.modules.pagos.domain.pasarela import PasarelaPago
from app.modules.pagos.infrastructure.pasarela_simulada import SimuladorPasarela

router = APIRouter(prefix="/pagos", tags=["Pagos"])


def get_pasarela_pago() -> PasarelaPago:
    return SimuladorPasarela()


class PagoEfectivoRequest(BaseModel):
    cobro_id: UUID
    referencia_pago: str = Field(min_length=1, max_length=255)

    model_config = ConfigDict(extra="forbid")

    @field_validator("referencia_pago", mode="before")
    @classmethod
    def normalizar_referencia(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class PagoEfectivoResponse(BaseModel):
    pago_id: UUID
    cobro_id: UUID
    referencia_pago: str
    valor_pagado: Decimal
    metodo_pago: Literal["EFECTIVO"]
    estado_cobro: str
    pase_id: UUID
    dia_operativo: date
    pagado_en: datetime
    vence_pase_en: datetime


class ValidarPagoRequest(BaseModel):
    codigo_referencia: str = Field(min_length=1, max_length=24)

    model_config = ConfigDict(extra="forbid")

    @field_validator("codigo_referencia", mode="before")
    @classmethod
    def normalizar_codigo(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().upper()
        return value


class ValidarPagoResponse(BaseModel):
    codigo_referencia: str
    cobro_id: UUID
    pago_id: UUID
    pase_id: UUID
    placa: str
    valor_pagado: Decimal
    estado_cobro: str
    dia_operativo: date
    pagado_en: datetime
    vence_pase_en: datetime
    salida_habilitada: bool


class CobroPendienteResponse(BaseModel):
    cobro_id: UUID
    placa: str
    sede_id: UUID
    sede_nombre: str
    dia_operativo: date
    valor: Decimal


class ErrorResponse(BaseModel):
    detail: str


class ErrorDetallePagoResponse(BaseModel):
    codigo: str
    mensaje: str


class ErrorValidacionPagoResponse(BaseModel):
    detail: ErrorDetallePagoResponse


class CrearIntencionPasarelaRequest(BaseModel):
    cobro_id: UUID
    medio: Literal["TARJETA", "PSE", "NEQUI"]

    model_config = ConfigDict(extra="forbid")


class IntencionPasarelaResponse(BaseModel):
    intento_id: UUID
    cobro_id: UUID
    referencia_pasarela: str
    medio: Literal["TARJETA", "PSE", "NEQUI"]
    valor: Decimal
    estado: str
    creado_en: datetime


class ConfirmarPasarelaRequest(BaseModel):
    referencia_pasarela: str = Field(min_length=1, max_length=64)

    model_config = ConfigDict(extra="forbid")

    @field_validator("referencia_pasarela", mode="before")
    @classmethod
    def normalizar_referencia_pasarela(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class ConfirmacionPasarelaResponse(BaseModel):
    intento_id: UUID
    referencia_pasarela: str
    estado_intento: str
    aprobado: bool
    cobro_id: UUID
    estado_cobro: str
    pago_id: UUID | None = None
    pase_id: UUID | None = None
    medio: str
    valor_pagado: Decimal | None = None
    codigo_referencia: str | None = None
    placa: str
    dia_operativo: date | None = None
    pagado_en: datetime | None = None
    vence_pase_en: datetime | None = None
    salida_habilitada: bool
    repetido: bool
    motivo: str


@router.get(
    "/pendientes",
    response_model=list[CobroPendienteResponse],
    summary="Listar cobros pendientes para el operador",
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def consultar_cobros_pendientes(
    db: Session = Depends(get_db),
) -> list[CobroPendienteResponse]:
    filas = db.execute(
        select(Cobro, Sede.nombre)
        .join(Sede, Cobro.sede_id == Sede.id)
        .where(Cobro.estado == "PENDIENTE")
        .order_by(Cobro.dia_operativo.desc(), Cobro.placa)
    ).all()
    return [
        CobroPendienteResponse(
            cobro_id=cobro.id,
            placa=cobro.placa,
            sede_id=cobro.sede_id,
            sede_nombre=sede_nombre,
            dia_operativo=cobro.dia_operativo,
            valor=cobro.valor,
        )
        for cobro, sede_nombre in filas
    ]


@router.post(
    "/validar",
    summary="Validar pago por código de referencia único",
    description=(
        "Valida el código de referencia generado al ingreso, registra el pago en "
        "efectivo (pase diario vigente hasta fin del día operativo) y habilita "
        "la salida. Rechaza códigos usados, inexistentes o de cobros no pagables."
    ),
    response_model=ValidarPagoResponse,
    status_code=status.HTTP_200_OK,
    responses={
        status.HTTP_404_NOT_FOUND: {
            "model": ErrorValidacionPagoResponse,
            "description": "Código de referencia no encontrado.",
        },
        status.HTTP_409_CONFLICT: {
            "model": ErrorValidacionPagoResponse,
            "description": (
                "Código de referencia ya utilizado o cobro en estado no pagable."
            ),
        },
    },
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def validar_pago_por_codigo(
    payload: ValidarPagoRequest,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> ValidarPagoResponse:
    try:
        resultado = ValidarPagoPorCodigoUseCase(db, clock).ejecutar(
            payload.codigo_referencia
        )
    except CobroNoEncontradoError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "codigo": "REFERENCIA_NO_ENCONTRADA",
                "mensaje": str(error),
            },
        ) from error
    except (CobroYaPagadoError, ReferenciaPagoEnUsoError) as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "codigo": "REFERENCIA_YA_USADA",
                "mensaje": str(error),
            },
        ) from error
    except (
        PagoNoPermitidoError,
        PaseNoEncontradoError,
        TransicionCobroInvalidaError,
    ) as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "codigo": "COBRO_NO_PAGABLE",
                "mensaje": str(error),
            },
        ) from error

    return ValidarPagoResponse(
        codigo_referencia=resultado.codigo_referencia,
        cobro_id=resultado.cobro_id,
        pago_id=resultado.pago_id,
        pase_id=resultado.pase_id,
        placa=resultado.placa,
        valor_pagado=resultado.valor_pagado,
        estado_cobro=resultado.estado_cobro,
        dia_operativo=resultado.dia_operativo,
        pagado_en=resultado.pagado_en,
        vence_pase_en=resultado.vence_pase_en,
        salida_habilitada=resultado.salida_habilitada,
    )


@router.post(
    "/efectivo",
    summary="Registrar un pago en efectivo",
    description=(
        "Paga el valor exacto del cobro pendiente y genera su pase. "
        "Repetir la misma referencia para el mismo cobro devuelve el resultado "
        "original; no se permite usarla para otro cobro."
    ),
    response_model=PagoEfectivoResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_200_OK: {
            "model": PagoEfectivoResponse,
            "description": "Reintento idempotente; devuelve el pago original.",
        },
        status.HTTP_404_NOT_FOUND: {
            "model": ErrorResponse,
            "description": "El cobro no existe.",
        },
        status.HTTP_409_CONFLICT: {
            "model": ErrorResponse,
            "description": (
                "El cobro ya fue pagado con otra referencia, está anulado/vencido, "
                "o la referencia ya pertenece a otro cobro."
            ),
        },
        status.HTTP_422_UNPROCESSABLE_CONTENT: {
            "description": (
                "Solicitud inválida; no se acepta que el cliente "
                "envíe el valor."
            ),
        },
    },
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def registrar_pago_efectivo(
    payload: PagoEfectivoRequest,
    response: Response,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> PagoEfectivoResponse:
    try:
        resultado = RegistrarPagoEfectivoUseCase(db, clock).ejecutar(
            cobro_id=payload.cobro_id,
            referencia_pago=payload.referencia_pago,
        )
    except CobroNoEncontradoError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except (
        CobroYaPagadoError,
        PagoNoPermitidoError,
        PaseNoEncontradoError,
        ReferenciaPagoEnUsoError,
        TransicionCobroInvalidaError,
    ) as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error

    response.status_code = (
        status.HTTP_200_OK if resultado.repetido else status.HTTP_201_CREATED
    )
    return PagoEfectivoResponse(
        pago_id=resultado.pago_id,
        cobro_id=resultado.cobro_id,
        referencia_pago=resultado.referencia_pago,
        valor_pagado=resultado.valor_pagado,
        metodo_pago="EFECTIVO",
        estado_cobro=resultado.estado_cobro,
        pase_id=resultado.pase_id,
        dia_operativo=resultado.dia_operativo,
        pagado_en=resultado.pagado_en,
        vence_pase_en=resultado.vence_pase_en,
    )


@router.post(
    "/pasarela/intencion",
    summary="Crear intención de pago en pasarela simulada",
    response_model=IntencionPasarelaResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_404_NOT_FOUND: {"model": ErrorValidacionPagoResponse},
        status.HTTP_409_CONFLICT: {"model": ErrorValidacionPagoResponse},
    },
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def crear_intencion_pasarela(
    payload: CrearIntencionPasarelaRequest,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
    pasarela: PasarelaPago = Depends(get_pasarela_pago),
) -> IntencionPasarelaResponse:
    try:
        resultado = CrearIntencionPagoUseCase(db, pasarela, clock).ejecutar(
            cobro_id=payload.cobro_id,
            medio=payload.medio,
        )
    except CobroNoEncontradoError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"codigo": "COBRO_NO_ENCONTRADO", "mensaje": str(error)},
        ) from error
    except CobroYaPagadoError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"codigo": "COBRO_YA_PAGADO", "mensaje": str(error)},
        ) from error
    except PagoNoPermitidoError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"codigo": "COBRO_NO_PAGABLE", "mensaje": str(error)},
        ) from error

    return IntencionPasarelaResponse(
        intento_id=resultado.intento_id,
        cobro_id=resultado.cobro_id,
        referencia_pasarela=resultado.referencia_pasarela,
        medio=resultado.medio,
        valor=resultado.valor,
        estado=resultado.estado,
        creado_en=resultado.creado_en,
    )


@router.post(
    "/pasarela/confirmar",
    summary="Confirmar pago en pasarela simulada (idempotente)",
    response_model=ConfirmacionPasarelaResponse,
    status_code=status.HTTP_200_OK,
    responses={
        status.HTTP_404_NOT_FOUND: {"model": ErrorValidacionPagoResponse},
        status.HTTP_409_CONFLICT: {"model": ErrorValidacionPagoResponse},
    },
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def confirmar_pago_pasarela(
    payload: ConfirmarPasarelaRequest,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
    pasarela: PasarelaPago = Depends(get_pasarela_pago),
) -> ConfirmacionPasarelaResponse:
    try:
        resultado = ConfirmarPagoPasarelaUseCase(db, pasarela, clock).ejecutar(
            payload.referencia_pasarela
        )
    except IntentoPagoNoEncontradoError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"codigo": "INTENTO_NO_ENCONTRADO", "mensaje": str(error)},
        ) from error
    except CobroNoEncontradoError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"codigo": "COBRO_NO_ENCONTRADO", "mensaje": str(error)},
        ) from error
    except (
        CobroYaPagadoError,
        PagoNoPermitidoError,
        PaseNoEncontradoError,
        ReferenciaPagoEnUsoError,
        TransicionCobroInvalidaError,
    ) as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"codigo": "COBRO_NO_PAGABLE", "mensaje": str(error)},
        ) from error

    return ConfirmacionPasarelaResponse(
        intento_id=resultado.intento_id,
        referencia_pasarela=resultado.referencia_pasarela,
        estado_intento=resultado.estado_intento,
        aprobado=resultado.aprobado,
        cobro_id=resultado.cobro_id,
        estado_cobro=resultado.estado_cobro,
        pago_id=resultado.pago_id,
        pase_id=resultado.pase_id,
        medio=resultado.medio,
        valor_pagado=resultado.valor_pagado,
        codigo_referencia=resultado.codigo_referencia,
        placa=resultado.placa,
        dia_operativo=resultado.dia_operativo,
        pagado_en=resultado.pagado_en,
        vence_pase_en=resultado.vence_pase_en,
        salida_habilitada=resultado.salida_habilitada,
        repetido=resultado.repetido,
        motivo=resultado.motivo,
    )
