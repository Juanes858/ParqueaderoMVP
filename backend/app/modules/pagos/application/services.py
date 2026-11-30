from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import Clock, SystemClock
from app.core.config import build_operating_day_configuration
from app.core.operating_day import OperatingDayService
from app.modules.accesos.infrastructure.models import Sede
from app.modules.cobros.domain.states import (
    TransicionCobroInvalidaError,
    estado_cobro,
)
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.pagos.domain.entities import Pago
from app.modules.pagos.domain.exceptions import (
    CobroNoEncontradoError,
    CobroYaPagadoError,
    IntentoPagoNoEncontradoError,
    PagoCobroDuplicadoError,
    PagoDuplicadoError,
    PagoNoPermitidoError,
    PaseNoEncontradoError,
    ReferenciaPagoEnUsoError,
)
from app.modules.pagos.domain.pasarela import PasarelaPago
from app.modules.pagos.infrastructure.models import IntentoPago
from app.modules.pagos.infrastructure.repositories import SqlAlchemyPagoRepository
from app.modules.pases.domain.entities import Pase
from app.modules.pases.infrastructure.repositories import SqlAlchemyPaseRepository


@dataclass(frozen=True)
class ResultadoPagoEfectivo:
    pago_id: UUID
    cobro_id: UUID
    referencia_pago: str
    valor_pagado: Decimal
    metodo_pago: str
    estado_cobro: str
    pase_id: UUID
    dia_operativo: date
    pagado_en: datetime
    vence_pase_en: datetime
    repetido: bool


@dataclass(frozen=True)
class ResultadoValidarCodigoPago:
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


@dataclass(frozen=True)
class ResultadoIntencionPago:
    intento_id: UUID
    cobro_id: UUID
    referencia_pasarela: str
    medio: str
    valor: Decimal
    estado: str
    creado_en: datetime


@dataclass(frozen=True)
class ResultadoConfirmacionPago:
    intento_id: UUID
    referencia_pasarela: str
    estado_intento: str
    aprobado: bool
    cobro_id: UUID
    estado_cobro: str
    pago_id: UUID | None
    pase_id: UUID | None
    medio: str
    valor_pagado: Decimal | None
    codigo_referencia: str | None
    placa: str
    dia_operativo: date | None
    pagado_en: datetime | None
    vence_pase_en: datetime | None
    salida_habilitada: bool
    repetido: bool
    motivo: str


_MEDIOS_PAGO_VALIDOS = frozenset({"EFECTIVO", "TARJETA", "PSE", "NEQUI"})
_MEDIOS_PASARELA_VALIDOS = frozenset({"TARJETA", "PSE", "NEQUI"})


class RegistrarPagoEfectivoUseCase:
    def __init__(self, db: Session, clock: Clock | None = None) -> None:
        self._db = db
        self._clock = clock or SystemClock()
        self._pagos = SqlAlchemyPagoRepository(db)
        self._pases = SqlAlchemyPaseRepository(db)

    def ejecutar(
        self,
        cobro_id: UUID,
        referencia_pago: str,
        *,
        medio: str = "EFECTIVO",
        commit: bool = True,
    ) -> ResultadoPagoEfectivo:
        if medio not in _MEDIOS_PAGO_VALIDOS:
            raise PagoNoPermitidoError(f"Medio de pago no permitido: {medio}.")
        referencia = referencia_pago.strip()
        if not referencia:
            raise PagoNoPermitidoError("La referencia de pago es obligatoria.")
        existente = self._pagos.get_by_reference(referencia)
        if existente is not None:
            if existente.cobro_id != cobro_id:
                raise ReferenciaPagoEnUsoError(
                    "La referencia de pago ya pertenece a otro cobro."
                )
            return self._resultado_existente(existente)

        cobro = self._db.scalar(
            select(Cobro)
            .where(Cobro.id == cobro_id)
            .with_for_update()
        )
        if cobro is None:
            raise CobroNoEncontradoError("El cobro solicitado no existe.")

        existente = self._pagos.get_by_reference(referencia)
        if existente is not None:
            if existente.cobro_id != cobro_id:
                raise ReferenciaPagoEnUsoError(
                    "La referencia de pago ya pertenece a otro cobro."
                )
            return self._resultado_existente(existente)

        pago_previo = self._pagos.get_by_charge_id(cobro_id)
        if pago_previo is not None:
            if pago_previo.referencia_pasarela == referencia:
                return self._resultado_existente(pago_previo)
            raise CobroYaPagadoError(
                "El cobro ya tiene un pago registrado con otra referencia."
            )

        try:
            estado_pagado = estado_cobro(cobro.estado).confirmar_pago()
        except TransicionCobroInvalidaError as error:
            raise PagoNoPermitidoError(str(error)) from error

        if cobro.valor <= Decimal("0.00"):
            raise PagoNoPermitidoError(
                "No se puede registrar un pago para un cobro de valor cero."
            )

        sede = self._db.get(Sede, cobro.sede_id)
        if sede is None:
            raise RuntimeError("La sede asociada al cobro no existe.")

        pagado_en = self._clock.now()
        if pagado_en.tzinfo is None or pagado_en.utcoffset() is None:
            raise ValueError("El reloj debe entregar un instante con zona horaria.")
        configuracion = replace(
            build_operating_day_configuration(),
            operating_day_start=sede.inicio_dia_operativo,
            timezone=sede.zona_horaria,
        )
        operating_day = OperatingDayService(self._clock, configuracion)
        dia_operativo = operating_day.dia_operativo(pagado_en)
        vence_pase_en = datetime.combine(
            dia_operativo + timedelta(days=1),
            sede.inicio_dia_operativo,
            tzinfo=configuracion.zone,
        ).astimezone(UTC)
        pago = Pago(
            id=uuid4(),
            cobro_id=cobro.id,
            medio=medio,
            valor=cobro.valor,
            referencia_pasarela=referencia,
            pagado_en=pagado_en,
        )
        pase = Pase(
            id=uuid4(),
            cobro_id=cobro.id,
            placa=cobro.placa,
            sede_id=cobro.sede_id,
            dia_operativo=dia_operativo,
            vigente_desde=pagado_en,
            vigente_hasta=vence_pase_en,
        )

        try:
            with self._db.begin_nested():
                self._pagos.add(pago)
                cobro.estado = estado_pagado.codigo
                self._pases.add(pase)
        except PagoDuplicadoError:
            existente = self._pagos.get_by_reference(referencia)
            if existente is None:
                raise
            if existente.cobro_id != cobro_id:
                raise ReferenciaPagoEnUsoError(
                    "La referencia de pago ya pertenece a otro cobro."
                ) from None
            return self._resultado_existente(existente)
        except PagoCobroDuplicadoError:
            existente = self._pagos.get_by_charge_id(cobro_id)
            if existente is None:
                raise
            if existente.referencia_pasarela != referencia:
                raise CobroYaPagadoError(
                    "El cobro ya tiene un pago registrado con otra referencia."
                ) from None
            return self._resultado_existente(existente)

        if commit:
            self._db.commit()
        return ResultadoPagoEfectivo(
            pago_id=pago.id,
            cobro_id=cobro.id,
            referencia_pago=referencia,
            valor_pagado=pago.valor,
            metodo_pago=pago.medio,
            estado_cobro=estado_pagado.codigo,
            pase_id=pase.id,
            dia_operativo=pase.dia_operativo,
            pagado_en=pagado_en,
            vence_pase_en=vence_pase_en,
            repetido=False,
        )

    def _resultado_existente(self, pago: Pago) -> ResultadoPagoEfectivo:
        cobro = self._db.get(Cobro, pago.cobro_id)
        if cobro is None:
            raise CobroNoEncontradoError("El cobro asociado al pago no existe.")
        pase = self._pases.get_by_charge_id(pago.cobro_id)
        if pase is None:
            raise PaseNoEncontradoError(
                "El pago existente no tiene un pase asociado."
            )
        return ResultadoPagoEfectivo(
            pago_id=pago.id,
            cobro_id=cobro.id,
            referencia_pago=pago.referencia_pasarela,
            valor_pagado=pago.valor,
            metodo_pago=pago.medio,
            estado_cobro="PAGADO",
            pase_id=pase.id,
            dia_operativo=pase.dia_operativo,
            pagado_en=pago.pagado_en,
            vence_pase_en=pase.vigente_hasta,
            repetido=True,
        )


class ValidarPagoPorCodigoUseCase:
    def __init__(self, db: Session, clock: Clock | None = None) -> None:
        self._db = db
        self._clock = clock or SystemClock()

    def ejecutar(self, codigo_referencia: str) -> ResultadoValidarCodigoPago:
        codigo = codigo_referencia.strip().upper()
        if not codigo:
            raise PagoNoPermitidoError("El código de referencia es obligatorio.")

        cobro = self._db.scalar(
            select(Cobro)
            .where(Cobro.codigo_referencia == codigo)
            .with_for_update()
        )
        if cobro is None:
            raise CobroNoEncontradoError(
                f"No existe ningún cobro asociado al código de referencia {codigo}."
            )
        if cobro.estado == "PAGADO":
            raise CobroYaPagadoError(
                f"El código de referencia {codigo} ya fue pagado y validado; "
                "no puede utilizarse nuevamente."
            )
        if cobro.estado != "PENDIENTE":
            raise PagoNoPermitidoError(
                f"El código de referencia {codigo} no admite pago "
                f"(estado actual: {cobro.estado})."
            )

        resultado = RegistrarPagoEfectivoUseCase(self._db, self._clock).ejecutar(
            cobro_id=cobro.id,
            referencia_pago=codigo,
        )
        if resultado.repetido:
            raise CobroYaPagadoError(
                f"El código de referencia {codigo} ya fue pagado y validado; "
                "no puede utilizarse nuevamente."
            )

        return ResultadoValidarCodigoPago(
            codigo_referencia=codigo,
            cobro_id=cobro.id,
            pago_id=resultado.pago_id,
            pase_id=resultado.pase_id,
            placa=cobro.placa,
            valor_pagado=resultado.valor_pagado,
            estado_cobro=resultado.estado_cobro,
            dia_operativo=resultado.dia_operativo,
            pagado_en=resultado.pagado_en,
            vence_pase_en=resultado.vence_pase_en,
            salida_habilitada=True,
        )


class CrearIntencionPagoUseCase:
    def __init__(
        self,
        db: Session,
        pasarela: PasarelaPago,
        clock: Clock | None = None,
    ) -> None:
        self._db = db
        self._pasarela = pasarela
        self._clock = clock or SystemClock()

    def ejecutar(self, cobro_id: UUID, medio: str) -> ResultadoIntencionPago:
        if medio not in _MEDIOS_PASARELA_VALIDOS:
            raise PagoNoPermitidoError(
                f"El medio {medio} no está habilitado para pago por pasarela."
            )

        cobro = self._db.scalar(
            select(Cobro)
            .where(Cobro.id == cobro_id)
            .with_for_update()
        )
        if cobro is None:
            raise CobroNoEncontradoError("El cobro solicitado no existe.")
        if cobro.estado == "PAGADO":
            raise CobroYaPagadoError("El cobro ya fue pagado.")
        if cobro.estado != "PENDIENTE":
            raise PagoNoPermitidoError(
                f"El cobro en estado {cobro.estado} no admite iniciar pago."
            )
        if cobro.valor <= Decimal("0.00"):
            raise PagoNoPermitidoError(
                "No se puede iniciar un pago para un cobro de valor cero."
            )

        referencia = self._pasarela.crear_intencion(cobro.id, medio, cobro.valor)
        creado_en = self._clock.now()
        intento = IntentoPago(
            id=uuid4(),
            cobro_id=cobro.id,
            medio=medio,
            valor=cobro.valor,
            referencia_pasarela=referencia,
            estado="PENDIENTE",
            creado_en=creado_en,
        )
        self._db.add(intento)
        self._db.commit()

        return ResultadoIntencionPago(
            intento_id=intento.id,
            cobro_id=intento.cobro_id,
            referencia_pasarela=intento.referencia_pasarela,
            medio=intento.medio,
            valor=intento.valor,
            estado=intento.estado,
            creado_en=intento.creado_en,
        )


class ConfirmarPagoPasarelaUseCase:
    def __init__(
        self,
        db: Session,
        pasarela: PasarelaPago,
        clock: Clock | None = None,
    ) -> None:
        self._db = db
        self._pasarela = pasarela
        self._clock = clock or SystemClock()

    def ejecutar(self, referencia_pasarela: str) -> ResultadoConfirmacionPago:
        referencia = referencia_pasarela.strip()
        if not referencia:
            raise IntentoPagoNoEncontradoError(
                "La referencia de pasarela es obligatoria."
            )

        intento = self._db.scalar(
            select(IntentoPago)
            .where(IntentoPago.referencia_pasarela == referencia)
            .with_for_update()
        )
        if intento is None:
            raise IntentoPagoNoEncontradoError(
                f"No existe un intento de pago para la referencia {referencia}."
            )

        cobro = self._db.get(Cobro, intento.cobro_id)
        if cobro is None:
            raise CobroNoEncontradoError("El cobro asociado al intento no existe.")

        if intento.estado == "CONFIRMADO":
            pago_existente = RegistrarPagoEfectivoUseCase(
                self._db, self._clock
            ).ejecutar(
                cobro_id=intento.cobro_id,
                referencia_pago=intento.referencia_pasarela,
                medio=intento.medio,
                commit=False,
            )
            return self._construir_aprobado(
                intento=intento,
                cobro=cobro,
                pago_res=pago_existente,
                repetido=True,
                motivo="Pago ya confirmado previamente.",
            )

        if intento.estado == "RECHAZADO":
            return self._construir_rechazado(
                intento=intento,
                cobro=cobro,
                repetido=True,
                motivo="Pago rechazado previamente por la pasarela.",
            )

        confirmacion = self._pasarela.confirmar(referencia)
        if not confirmacion.aprobado:
            intento.estado = "RECHAZADO"
            self._db.commit()
            return self._construir_rechazado(
                intento=intento,
                cobro=cobro,
                repetido=False,
                motivo=confirmacion.motivo,
            )

        pago_res = RegistrarPagoEfectivoUseCase(self._db, self._clock).ejecutar(
            cobro_id=intento.cobro_id,
            referencia_pago=intento.referencia_pasarela,
            medio=intento.medio,
            commit=False,
        )
        intento.estado = "CONFIRMADO"
        self._db.commit()

        return self._construir_aprobado(
            intento=intento,
            cobro=cobro,
            pago_res=pago_res,
            repetido=pago_res.repetido,
            motivo=confirmacion.motivo,
        )

    @staticmethod
    def _construir_aprobado(
        *,
        intento: IntentoPago,
        cobro: Cobro,
        pago_res: ResultadoPagoEfectivo,
        repetido: bool,
        motivo: str,
    ) -> ResultadoConfirmacionPago:
        return ResultadoConfirmacionPago(
            intento_id=intento.id,
            referencia_pasarela=intento.referencia_pasarela,
            estado_intento=intento.estado,
            aprobado=True,
            cobro_id=cobro.id,
            estado_cobro=pago_res.estado_cobro,
            pago_id=pago_res.pago_id,
            pase_id=pago_res.pase_id,
            medio=pago_res.metodo_pago,
            valor_pagado=pago_res.valor_pagado,
            codigo_referencia=cobro.codigo_referencia,
            placa=cobro.placa,
            dia_operativo=pago_res.dia_operativo,
            pagado_en=pago_res.pagado_en,
            vence_pase_en=pago_res.vence_pase_en,
            salida_habilitada=True,
            repetido=repetido,
            motivo=motivo,
        )

    @staticmethod
    def _construir_rechazado(
        *,
        intento: IntentoPago,
        cobro: Cobro,
        repetido: bool,
        motivo: str,
    ) -> ResultadoConfirmacionPago:
        return ResultadoConfirmacionPago(
            intento_id=intento.id,
            referencia_pasarela=intento.referencia_pasarela,
            estado_intento=intento.estado,
            aprobado=False,
            cobro_id=cobro.id,
            estado_cobro=cobro.estado,
            pago_id=None,
            pase_id=None,
            medio=intento.medio,
            valor_pagado=None,
            codigo_referencia=cobro.codigo_referencia,
            placa=cobro.placa,
            dia_operativo=None,
            pagado_en=None,
            vence_pase_en=None,
            salida_habilitada=False,
            repetido=repetido,
            motivo=motivo,
        )
