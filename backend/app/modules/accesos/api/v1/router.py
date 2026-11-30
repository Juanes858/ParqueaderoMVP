from datetime import date, datetime
from decimal import Decimal
from random import Random
from typing import Literal
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.core.clock import Clock, get_clock
from app.core.config import settings
from app.core.database import get_db
from app.modules.accesos.application.carriles import (
    listar_carriles as listar_carriles_por_sentido,
)
from app.modules.accesos.application.entry import RegistrarEntradaUseCase
from app.modules.accesos.application.services import (
    ValidarSalidaVehiculoUseCase,
    listar_tarifas_vigentes_operador,
    listar_vehiculos_activos,
    vehiculo_en_parqueadero,
)
from app.modules.accesos.domain.exceptions import (
    CarrilNoEncontradoError,
    CarrilNoEsEntradaError,
    ConfianzaLPRInsuficienteError,
    CupoLlenoError,
    EventoAccesoDuplicadoError,
    ImagenDemasiadoGrandeError,
    IngresoRechazadoError,
    NombreImagenInvalidoError,
    PlacaNoEstaDentroError,
    PlacaYaDentroError,
    SedeNoEncontradaError,
    SinCuposConfiguradosError,
)
from app.modules.accesos.domain.factory import crear_lector_placa
from app.modules.accesos.domain.lectores import LecturaPlaca
from app.modules.accesos.domain.placa import (
    PLACA_COLOMBIANA_PATTERN,
    ClasificadorPlaca,
    PlacaInvalidaError,
)
from app.modules.accesos.infrastructure.imagen import (
    eliminar_imagen,
    guardar_imagen,
    validar_imagen,
)
from app.modules.accesos.infrastructure.models import Carril
from app.modules.auth.api.dependencies import requiere_rol
from app.modules.auth.domain.entities import Rol
from app.modules.cobros.domain.motor_cobro import TarifaNoConfiguradaError
from app.modules.configuracion.application.services import (
    obtener_configuracion_operativa,
)

router = APIRouter(prefix="/accesos", tags=["Accesos"])


def _validar_instante_con_zona(value: datetime | None) -> datetime | None:
    if value is not None and (value.tzinfo is None or value.utcoffset() is None):
        raise ValueError("ocurrido_en debe incluir zona horaria.")
    return value


class EntradaRequest(BaseModel):
    evento_id: UUID
    placa: str = Field(
        ...,
        pattern=PLACA_COLOMBIANA_PATTERN,
        json_schema_extra={"example": "ABC123"},
    )
    carril_id: UUID
    ocurrido_en: datetime | None = Field(
        default=None,
        description=(
            "Instante del evento con zona horaria. Si se omite, el servidor usa "
            "el reloj del servidor inyectado."
        ),
        examples=["2026-03-10T08:00:00-05:00"],
    )
    confianza_lpr: float = Field(default=1.0, ge=0, le=1)
    lectura_manual: bool = False
    foto_url: str | None = None

    @field_validator("placa", mode="before")
    @classmethod
    def normalizar_placa(cls, value: object) -> object:
        return ClasificadorPlaca.normalizar_opcional(value)

    @field_validator("ocurrido_en")
    @classmethod
    def exigir_instante_con_zona(cls, value: datetime | None) -> datetime | None:
        return _validar_instante_con_zona(value)


class EntradaSimuladaRequest(BaseModel):
    carril_id: UUID = Field(..., description="Carril de entrada donde se registra.")
    evento_id: UUID = Field(
        default_factory=uuid4,
        description="Identificador idempotente del evento.",
    )
    ocurrido_en: datetime | None = Field(
        default=None,
        description="Instante de la lectura; si se omite, usa la hora del servidor.",
        examples=["2026-03-10T08:00:00-05:00"],
    )
    placa: str | None = Field(
        default=None,
        pattern=PLACA_COLOMBIANA_PATTERN,
        description="Placa opcional para controlar la salida del simulador.",
        examples=["ABC123"],
    )
    confianza_lpr: float | None = Field(
        default=None,
        ge=0,
        le=1,
        description="Confianza opcional para controlar la salida del simulador.",
        examples=[0.99],
    )
    foto_url: str | None = None

    @field_validator("placa", mode="before")
    @classmethod
    def normalizar_placa(cls, value: object) -> object:
        return ClasificadorPlaca.normalizar_opcional(value)

    @field_validator("ocurrido_en")
    @classmethod
    def exigir_instante_con_zona(cls, value: datetime | None) -> datetime | None:
        return _validar_instante_con_zona(value)


class EntradaResponse(BaseModel):
    evento_id: UUID
    placa: str
    carril_id: UUID
    ocurrido_en: datetime
    dia_operativo: date
    franja: str
    cobro_creado: bool
    cobro_id: UUID | None
    tarifa_id: UUID | None
    valor: Decimal | None
    pase_vigente: bool
    lectura_manual: bool
    confianza_lpr: float
    foto_url: str | None = None
    codigo_referencia: str | None = None
    tipo_vehiculo: str | None = None

    model_config = ConfigDict(from_attributes=True)


class EntradaImagenResponse(BaseModel):
    evento_id: UUID | None = None
    placa: str
    carril_id: UUID
    ocurrido_en: datetime
    dia_operativo: date | None = None
    franja: str | None = None
    cobro_creado: bool = False
    cobro_id: UUID | None = None
    tarifa_id: UUID | None = None
    valor: Decimal | None = None
    pase_vigente: bool = False
    lectura_manual: bool = False
    confianza_lpr: float
    foto_url: str | None = None
    codigo_referencia: str | None = None
    tipo_vehiculo: str | None = None
    tipo_movimiento: str = "ENTRADA"
    barrera_abre: bool = True
    motivo: str | None = None


class SalidaRequest(BaseModel):
    placa: str = Field(
        ...,
        pattern=PLACA_COLOMBIANA_PATTERN,
        json_schema_extra={"example": "ABC123"},
    )
    carril_id: UUID
    foto_url: str | None = None

    @field_validator("placa", mode="before")
    @classmethod
    def normalizar_placa(cls, value: object) -> object:
        return ClasificadorPlaca.normalizar_opcional(value)


class SalidaResponse(BaseModel):
    placa: str
    carril_id: UUID
    tipo_vehiculo: str | None = None
    barrera_abre: bool
    motivo: str
    registrado_en: datetime
    cobro_id: UUID | None = None
    valor: Decimal | None = None
    codigo_referencia: str | None = None


class SalidaImagenResponse(SalidaResponse):
    confianza_lpr: float
    foto_url: str | None = None
    tipo_movimiento: str = "SALIDA"


class CarrilResponse(BaseModel):
    id: UUID
    sede_id: UUID
    sede_nombre: str
    sentido: str


class VehiculoActivoResponse(BaseModel):
    placa: str
    sede_id: UUID
    sede_nombre: str
    tipo_vehiculo: str
    hora_entrada: datetime
    cobro_id: UUID | None = None
    codigo_referencia: str | None = None
    valor: Decimal
    estado_cobro: str
    estado_operativo: str


class TarifaOperadorResponse(BaseModel):
    id: UUID
    sede_id: UUID
    sede_nombre: str
    nombre: str
    tipo_vehiculo: str
    franja: str
    valor: Decimal
    tiempo_gracia_min: int
    activa: bool
    vigente_desde: date


class ErrorDetalleResponse(BaseModel):
    codigo: str
    mensaje: str


class ErrorResponse(BaseModel):
    detail: ErrorDetalleResponse


def _error_http(status_code: int, codigo: str, mensaje: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"codigo": codigo, "mensaje": mensaje},
    )


def _http_error_ingreso(error: Exception) -> HTTPException:
    if isinstance(
        error,
        (
            CupoLlenoError,
            SinCuposConfiguradosError,
            PlacaYaDentroError,
            PlacaNoEstaDentroError,
            EventoAccesoDuplicadoError,
        ),
    ):
        return _error_http(status.HTTP_409_CONFLICT, error.codigo, error.mensaje)
    if isinstance(error, (CarrilNoEncontradoError, SedeNoEncontradaError)):
        return _error_http(status.HTTP_404_NOT_FOUND, error.codigo, error.mensaje)
    if isinstance(error, CarrilNoEsEntradaError):
        return _error_http(status.HTTP_400_BAD_REQUEST, error.codigo, error.mensaje)
    if isinstance(error, TarifaNoConfiguradaError):
        return _error_http(
            status.HTTP_409_CONFLICT,
            "TARIFA_NO_CONFIGURADA",
            str(error),
        )
    if isinstance(error, PlacaInvalidaError):
        return _error_http(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "PLACA_INVALIDA",
            str(error),
        )
    if isinstance(error, ConfianzaLPRInsuficienteError):
        return _error_http(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            error.codigo,
            error.mensaje,
        )
    if isinstance(error, ImagenDemasiadoGrandeError):
        return _error_http(
            status.HTTP_413_CONTENT_TOO_LARGE,
            error.codigo,
            error.mensaje,
        )
    if isinstance(error, IngresoRechazadoError):
        return _error_http(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            error.codigo,
            error.mensaje,
        )
    raise error


def _resolver_carril_salida(
    db: Session,
    sede_id: UUID,
    carril_salida_id: UUID | None,
) -> Carril:
    if carril_salida_id is not None:
        carril_salida = db.get(Carril, carril_salida_id)
        if carril_salida is None:
            raise _error_http(
                status.HTTP_404_NOT_FOUND,
                "CARRIL_NO_ENCONTRADO",
                "El carril de salida especificado no existe.",
            )
        if carril_salida.sentido != "SALIDA":
            raise _error_http(
                status.HTTP_400_BAD_REQUEST,
                "CARRIL_NO_ES_SALIDA",
                "El carril seleccionado no corresponde a un punto de salida.",
            )
        if carril_salida.sede_id != sede_id:
            raise _error_http(
                status.HTTP_400_BAD_REQUEST,
                "CARRIL_DE_OTRA_SEDE",
                "El carril de salida no pertenece a la sede seleccionada.",
            )
        return carril_salida

    carril_salida = (
        db.query(Carril)
        .filter(Carril.sede_id == sede_id, Carril.sentido == "SALIDA")
        .order_by(Carril.id)
        .first()
    )
    if carril_salida is None:
        raise _error_http(
            status.HTTP_400_BAD_REQUEST,
            "SIN_CARRIL_SALIDA",
            "La sede no tiene un carril de salida configurado.",
        )
    return carril_salida


@router.get(
    "/carriles",
    response_model=list[CarrilResponse],
    dependencies=[Depends(requiere_rol(Rol.OPERADOR, Rol.ADMINISTRADOR))],
)
def listar_carriles(
    sentido: Literal["ENTRADA", "SALIDA"] | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[CarrilResponse]:
    filas = listar_carriles_por_sentido(db, sentido=sentido)
    return [
        CarrilResponse(
            id=carril.id,
            sede_id=carril.sede_id,
            sede_nombre=sede_nombre,
            sentido=carril.sentido,
        )
        for carril, sede_nombre in filas
    ]


@router.get(
    "/vehiculos-activos",
    response_model=list[VehiculoActivoResponse],
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def consultar_vehiculos_activos(
    db: Session = Depends(get_db),
) -> list[VehiculoActivoResponse]:
    return [
        VehiculoActivoResponse.model_validate(item)
        for item in listar_vehiculos_activos(db)
    ]


@router.get(
    "/tarifas-vigentes",
    response_model=list[TarifaOperadorResponse],
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def consultar_tarifas_operador(
    sede_id: UUID | None = None,
    db: Session = Depends(get_db),
) -> list[TarifaOperadorResponse]:
    return [
        TarifaOperadorResponse.model_validate(item)
        for item in listar_tarifas_vigentes_operador(db, sede_id=sede_id)
    ]


_INGRESO_ERROR_RESPONSES = {
    status.HTTP_400_BAD_REQUEST: {"model": ErrorResponse},
    status.HTTP_404_NOT_FOUND: {"model": ErrorResponse},
    status.HTTP_409_CONFLICT: {"model": ErrorResponse},
    status.HTTP_422_UNPROCESSABLE_CONTENT: {"model": ErrorResponse},
}

_IMAGEN_ERROR_RESPONSES = {
    **_INGRESO_ERROR_RESPONSES,
    status.HTTP_413_CONTENT_TOO_LARGE: {"model": ErrorResponse},
}

_SALIDA_ERROR_RESPONSES = {
    status.HTTP_400_BAD_REQUEST: {"model": ErrorResponse},
    status.HTTP_404_NOT_FOUND: {"model": ErrorResponse},
    status.HTTP_409_CONFLICT: {"model": ErrorResponse},
}

_SALIDA_IMAGEN_ERROR_RESPONSES = {
    **_SALIDA_ERROR_RESPONSES,
    status.HTTP_413_CONTENT_TOO_LARGE: {"model": ErrorResponse},
    status.HTTP_422_UNPROCESSABLE_CONTENT: {"model": ErrorResponse},
}


async def _leer_imagen_lpr(
    *,
    imagen: UploadFile,
    placa_simulada: str | None,
    confianza_simulada: float | None,
    confidence_threshold: float,
) -> tuple[bytes, str, LecturaPlaca]:
    contenido = await imagen.read(settings.lpr_image_max_bytes + 1)
    if len(contenido) > settings.lpr_image_max_bytes:
        raise _error_http(
            status.HTTP_413_CONTENT_TOO_LARGE,
            "IMAGEN_DEMASIADO_GRANDE",
            f"La imagen supera el tamaño máximo permitido de "
            f"{settings.lpr_image_max_bytes} bytes.",
        )

    try:
        extension = validar_imagen(contenido, imagen.content_type)
    except ValueError as error:
        raise _error_http(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "ARCHIVO_NO_ES_IMAGEN",
            str(error),
        ) from error

    nombre_archivo = (imagen.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    lector = crear_lector_placa(
        "IMAGEN",
        nombre_archivo=nombre_archivo,
        placa=placa_simulada,
        confianza=confianza_simulada,
    )
    try:
        lectura = lector.leer()
    except (NombreImagenInvalidoError, PlacaInvalidaError) as error:
        raise _http_error_ingreso(error) from error

    if lectura.confianza < confidence_threshold and not lectura.lectura_manual:
        raise _http_error_ingreso(ConfianzaLPRInsuficienteError())

    return contenido, extension, lectura


@router.post(
    "/entrada",
    response_model=EntradaResponse,
    status_code=status.HTTP_201_CREATED,
    responses=_INGRESO_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def registrar_entrada(
    payload: EntradaRequest,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> EntradaResponse:
    configuracion = obtener_configuracion_operativa(db)
    try:
        resultado = RegistrarEntradaUseCase(
            db,
            clock=clock,
            confidence_threshold=configuracion.lpr_confidence_threshold,
            operating_periods=configuracion.operating_periods,
        ).ejecutar(
            evento_id=payload.evento_id,
            placa=payload.placa,
            carril_id=payload.carril_id,
            ocurrido_en=payload.ocurrido_en,
            confianza_lpr=payload.confianza_lpr,
            lectura_manual=payload.lectura_manual,
            foto_url=payload.foto_url,
        )
    except (
        CarrilNoEncontradoError,
        CarrilNoEsEntradaError,
        ConfianzaLPRInsuficienteError,
        EventoAccesoDuplicadoError,
        IngresoRechazadoError,
        PlacaInvalidaError,
        SedeNoEncontradaError,
        TarifaNoConfiguradaError,
        CupoLlenoError,
        SinCuposConfiguradosError,
        PlacaYaDentroError,
    ) as error:
        raise _http_error_ingreso(error) from error
    return EntradaResponse.model_validate(resultado)


@router.post(
    "/entrada/imagen",
    response_model=EntradaImagenResponse,
    status_code=status.HTTP_201_CREATED,
    responses=_IMAGEN_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
async def registrar_entrada_por_imagen(
    response: Response,
    imagen: UploadFile = File(...),
    carril_id: UUID = Form(...),
    carril_salida_id: UUID | None = Form(default=None),
    placa_simulada: str | None = Form(default=None),
    confianza_simulada: float | None = Form(default=None, ge=0, le=1),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> EntradaImagenResponse:
    configuracion = obtener_configuracion_operativa(db)
    contenido, extension, lectura = await _leer_imagen_lpr(
        imagen=imagen,
        placa_simulada=placa_simulada,
        confianza_simulada=confianza_simulada,
        confidence_threshold=configuracion.lpr_confidence_threshold,
    )

    carril_entrada = db.get(Carril, carril_id)
    if carril_entrada is None:
        raise _http_error_ingreso(CarrilNoEncontradoError())
    if carril_entrada.sentido != "ENTRADA":
        raise _http_error_ingreso(CarrilNoEsEntradaError())

    foto_url = guardar_imagen(
        contenido,
        extension,
        settings.lpr_image_storage_path,
    )

    if vehiculo_en_parqueadero(db, lectura.placa, carril_entrada.sede_id):
        eliminar_imagen(foto_url)
        raise _http_error_ingreso(PlacaYaDentroError(lectura.placa))

    try:
        resultado = RegistrarEntradaUseCase(
            db,
            clock=clock,
            confidence_threshold=configuracion.lpr_confidence_threshold,
            operating_periods=configuracion.operating_periods,
        ).ejecutar(
            evento_id=uuid4(),
            placa=lectura.placa,
            carril_id=carril_id,
            ocurrido_en=clock.now(),
            confianza_lpr=lectura.confianza,
            lectura_manual=lectura.lectura_manual,
            foto_url=foto_url,
        )
    except (
        CarrilNoEncontradoError,
        CarrilNoEsEntradaError,
        ConfianzaLPRInsuficienteError,
        EventoAccesoDuplicadoError,
        IngresoRechazadoError,
        PlacaInvalidaError,
        SedeNoEncontradaError,
        TarifaNoConfiguradaError,
        CupoLlenoError,
        SinCuposConfiguradosError,
        PlacaYaDentroError,
    ) as error:
        eliminar_imagen(foto_url)
        raise _http_error_ingreso(error) from error

    response.status_code = status.HTTP_201_CREATED
    return EntradaImagenResponse(
        evento_id=resultado.evento_id,
        placa=resultado.placa,
        carril_id=resultado.carril_id,
        ocurrido_en=resultado.ocurrido_en,
        dia_operativo=resultado.dia_operativo,
        franja=resultado.franja,
        cobro_creado=resultado.cobro_creado,
        cobro_id=resultado.cobro_id,
        tarifa_id=resultado.tarifa_id,
        valor=resultado.valor,
        pase_vigente=resultado.pase_vigente,
        lectura_manual=resultado.lectura_manual,
        confianza_lpr=resultado.confianza_lpr,
        foto_url=resultado.foto_url,
        codigo_referencia=resultado.codigo_referencia,
        tipo_vehiculo=resultado.tipo_vehiculo,
        tipo_movimiento="ENTRADA",
        barrera_abre=True,
        motivo=(
            f"Ingreso autorizado para {resultado.placa} con pase vigente."
            if resultado.pase_vigente
            else f"Ingreso registrado por imagen ({resultado.franja})."
        ),
    )


@router.post(
    "/entrada/simulada",
    response_model=EntradaResponse,
    status_code=status.HTTP_201_CREATED,
    responses=_INGRESO_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def registrar_entrada_simulada(
    payload: EntradaSimuladaRequest,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> EntradaResponse:
    configuracion = obtener_configuracion_operativa(db)
    lector = crear_lector_placa(
        settings.lpr_reader_type,
        aleatorio=Random(),
        placa=payload.placa,
        confianza=payload.confianza_lpr,
    )
    try:
        resultado = RegistrarEntradaUseCase(
            db,
            clock=clock,
            confidence_threshold=configuracion.lpr_confidence_threshold,
            operating_periods=configuracion.operating_periods,
        ).ejecutar_con_lector(
            evento_id=payload.evento_id,
            carril_id=payload.carril_id,
            lector=lector,
            ocurrido_en=payload.ocurrido_en,
            foto_url=payload.foto_url,
        )
    except (
        CarrilNoEncontradoError,
        CarrilNoEsEntradaError,
        ConfianzaLPRInsuficienteError,
        EventoAccesoDuplicadoError,
        IngresoRechazadoError,
        PlacaInvalidaError,
        SedeNoEncontradaError,
        TarifaNoConfiguradaError,
        CupoLlenoError,
        SinCuposConfiguradosError,
        PlacaYaDentroError,
    ) as error:
        raise _http_error_ingreso(error) from error
    return EntradaResponse.model_validate(resultado)


@router.post(
    "/salida",
    response_model=SalidaResponse,
    status_code=status.HTTP_200_OK,
    responses=_SALIDA_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
def validar_salida(
    payload: SalidaRequest,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> SalidaResponse:
    """
    HU-07 Salida: La barrera no abre con deuda.
    """
    configuracion = obtener_configuracion_operativa(db)
    caso_uso = ValidarSalidaVehiculoUseCase(
        db,
        clock,
        operating_periods=configuracion.operating_periods,
    )
    resultado = caso_uso.ejecutar(
        placa=payload.placa, carril_id=payload.carril_id, foto_url=payload.foto_url
    )
    return resultado


@router.post(
    "/salida/imagen",
    response_model=SalidaImagenResponse,
    status_code=status.HTTP_200_OK,
    responses=_SALIDA_IMAGEN_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.OPERADOR))],
)
async def registrar_salida_por_imagen(
    imagen: UploadFile = File(...),
    carril_id: UUID = Form(...),
    placa_simulada: str | None = Form(default=None),
    confianza_simulada: float | None = Form(default=None, ge=0, le=1),
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> SalidaImagenResponse:
    configuracion = obtener_configuracion_operativa(db)
    contenido, extension, lectura = await _leer_imagen_lpr(
        imagen=imagen,
        placa_simulada=placa_simulada,
        confianza_simulada=confianza_simulada,
        confidence_threshold=configuracion.lpr_confidence_threshold,
    )

    carril_salida = db.get(Carril, carril_id)
    if carril_salida is None:
        raise _error_http(
            status.HTTP_404_NOT_FOUND,
            "CARRIL_NO_ENCONTRADO",
            "El carril especificado no existe.",
        )
    if carril_salida.sentido != "SALIDA":
        raise _error_http(
            status.HTTP_400_BAD_REQUEST,
            "CARRIL_NO_ES_SALIDA",
            "El carril seleccionado no corresponde a un punto de salida.",
        )

    foto_url = guardar_imagen(
        contenido,
        extension,
        settings.lpr_image_storage_path,
    )
    caso_uso = ValidarSalidaVehiculoUseCase(
        db,
        clock,
        operating_periods=configuracion.operating_periods,
    )
    try:
        resultado = caso_uso.ejecutar(
            placa=lectura.placa,
            carril_id=carril_id,
            foto_url=foto_url,
            confianza_lpr=lectura.confianza,
        )
    except Exception:
        eliminar_imagen(foto_url)
        raise

    if not resultado["barrera_abre"]:
        eliminar_imagen(foto_url)
        foto_url_respuesta: str | None = None
    else:
        foto_url_respuesta = foto_url

    return SalidaImagenResponse(
        **resultado,
        confianza_lpr=lectura.confianza,
        foto_url=foto_url_respuesta,
        tipo_movimiento="SALIDA",
    )
