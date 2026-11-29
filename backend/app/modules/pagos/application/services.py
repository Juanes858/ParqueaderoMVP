from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import Clock, SystemClock
from app.core.config import build_operating_day_configuration
from app.core.operating_day import OperatingDayService
from app.modules.accesos.application.services import vehiculo_en_parqueadero
from app.modules.accesos.infrastructure.models import (
    Carril,
    EventoAcceso,
    Sede,
    Vehiculo,
)
from app.modules.cobros.domain.motor_cobro import (
    CalculadoraEstadia,
    ContextoEstadia,
    TarifaHoraConGraciaEstrategia,
    formatear_duracion_minutos,
)
from app.modules.cobros.domain.states import (
    TransicionCobroInvalidaError,
    estado_cobro,
)
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.pagos.domain.entities import Pago
from app.modules.pagos.domain.exceptions import (
    CobroNoEncontradoError,
    CobroYaPagadoError,
    PagoCobroDuplicadoError,
    PagoDuplicadoError,
    PagoNoPermitidoError,
    PaseNoEncontradoError,
    ReferenciaPagoEnUsoError,
)
from app.modules.pagos.infrastructure.repositories import SqlAlchemyPagoRepository
from app.modules.pases.domain.entities import Pase
from app.modules.pases.infrastructure.repositories import SqlAlchemyPaseRepository
from app.modules.tarifas.infrastructure.models import Tarifa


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
class ResultadoValidacionReferencia:
    codigo_referencia: str
    cobro_id: UUID
    placa: str
    sede_id: UUID
    sede_nombre: str
    tipo_vehiculo: str
    tarifa_nombre: str
    tarifa_valor: Decimal
    tiempo_gracia_min: int
    hora_entrada: datetime
    tiempo_transcurrido_min: int
    tiempo_formateado: str
    monto_a_cobrar: Decimal
    estado_referencia: str
    vehiculo_en_parqueadero: bool
    puede_confirmar: bool
    puede_salir: bool
    pagado_en: datetime | None = None


@dataclass(frozen=True)
class ResultadoConfirmacionReferencia:
    codigo_referencia: str
    cobro_id: UUID
    placa: str
    estado_referencia: str
    monto_pagado: Decimal
    pase_id: UUID
    pagado_en: datetime
    vence_pase_en: datetime
    salida_habilitada: bool


_CALCULADORA_ESTADIA = CalculadoraEstadia(TarifaHoraConGraciaEstrategia())


def _obtener_fecha_pago(db: Session, cobro_id: UUID) -> datetime | None:
    pago = SqlAlchemyPagoRepository(db).get_by_charge_id(cobro_id)
    if pago is not None:
        return pago.pagado_en
    pase = SqlAlchemyPaseRepository(db).get_by_charge_id(cobro_id)
    if pase is not None:
        return pase.vigente_desde
    return None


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
    ) -> ResultadoPagoEfectivo:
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
            medio="EFECTIVO",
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
            cobro_id=pago.cobro_id,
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


class ValidarCodigoReferenciaUseCase:
    def __init__(self, db: Session, clock: Clock | None = None) -> None:
        self._db = db
        self._clock = clock or SystemClock()

    def _hora_entrada_cobro(self, cobro: Cobro) -> datetime:
        if cobro.entrada_en is not None:
            return cobro.entrada_en
        evento = (
            self._db.query(EventoAcceso)
            .join(Carril, EventoAcceso.carril_id == Carril.id)
            .filter(
                EventoAcceso.placa == cobro.placa,
                Carril.sede_id == cobro.sede_id,
                Carril.sentido == "ENTRADA",
            )
            .order_by(EventoAcceso.ocurrido_en.desc())
            .first()
        )
        if evento is not None:
            return evento.ocurrido_en
        return datetime.combine(
            cobro.dia_operativo,
            datetime.min.time(),
            tzinfo=UTC,
        )

    def ejecutar(self, codigo_referencia: str) -> ResultadoValidacionReferencia:
        codigo = codigo_referencia.strip().upper()
        if not codigo:
            raise PagoNoPermitidoError("Ingresa un código de referencia válido.")

        cobro = (
            self._db.query(Cobro)
            .filter(Cobro.codigo_referencia == codigo)
            .first()
        )
        if cobro is None:
            raise CobroNoEncontradoError(
                f"No existe ningún ingreso asociado al código de referencia {codigo}."
            )

        sede = self._db.get(Sede, cobro.sede_id)
        tarifa = self._db.get(Tarifa, cobro.tarifa_id)
        vehiculo = self._db.get(Vehiculo, cobro.placa)
        if sede is None or tarifa is None:
            raise CobroNoEncontradoError(
                "No se encontraron la sede o tarifa asociadas al cobro."
            )

        hora_entrada = self._hora_entrada_cobro(cobro)
        if hora_entrada.tzinfo is None:
            hora_entrada = hora_entrada.replace(tzinfo=UTC)

        ahora = self._clock.now()
        if ahora.tzinfo is None:
            ahora = ahora.replace(tzinfo=UTC)

        tiempo_transcurrido_min = max(
            0,
            int((ahora - hora_entrada).total_seconds() // 60),
        )
        pagado_en: datetime | None = None
        if cobro.estado == "PAGADO":
            estado_referencia = "PAGADA"
            monto_a_cobrar = cobro.valor
            puede_confirmar = False
            puede_salir = True
            pagado_en = _obtener_fecha_pago(self._db, cobro.id)
        elif cobro.estado == "PENDIENTE":
            estado_referencia = "PENDIENTE"
            monto_a_cobrar = _CALCULADORA_ESTADIA.calcular(
                ContextoEstadia(
                    tarifa_valor=tarifa.valor,
                    tiempo_transcurrido_min=tiempo_transcurrido_min,
                    tiempo_gracia_min=tarifa.tiempo_gracia_min,
                )
            )
            puede_confirmar = True
            puede_salir = False
        else:
            estado_referencia = cobro.estado
            monto_a_cobrar = cobro.valor
            puede_confirmar = False
            puede_salir = False

        en_parqueadero = vehiculo_en_parqueadero(self._db, cobro.placa, cobro.sede_id)
        return ResultadoValidacionReferencia(
            codigo_referencia=codigo,
            cobro_id=cobro.id,
            placa=cobro.placa,
            sede_id=cobro.sede_id,
            sede_nombre=sede.nombre,
            tipo_vehiculo=vehiculo.tipo if vehiculo else tarifa.tipo_vehiculo,
            tarifa_nombre=tarifa.nombre,
            tarifa_valor=tarifa.valor,
            tiempo_gracia_min=tarifa.tiempo_gracia_min,
            hora_entrada=hora_entrada,
            tiempo_transcurrido_min=tiempo_transcurrido_min,
            tiempo_formateado=formatear_duracion_minutos(tiempo_transcurrido_min),
            monto_a_cobrar=monto_a_cobrar,
            estado_referencia=estado_referencia,
            vehiculo_en_parqueadero=en_parqueadero,
            puede_confirmar=puede_confirmar,
            puede_salir=puede_salir,
            pagado_en=pagado_en,
        )


class ConfirmarPagoPorReferenciaUseCase:
    def __init__(self, db: Session, clock: Clock | None = None) -> None:
        self._db = db
        self._clock = clock or SystemClock()

    def ejecutar(self, codigo_referencia: str) -> ResultadoConfirmacionReferencia:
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
                f"No existe ningún ingreso asociado al código de referencia {codigo}."
            )
        if cobro.estado == "PAGADO":
            pagado_en = _obtener_fecha_pago(self._db, cobro.id)
            fecha_texto = (
                f" el {pagado_en.strftime('%d/%m/%Y %H:%M')}"
                if pagado_en is not None
                else ""
            )
            en_parqueadero = vehiculo_en_parqueadero(
                self._db, cobro.placa, cobro.sede_id
            )
            estado_salida = (
                "vehículo aún pendiente de salida"
                if en_parqueadero
                else "vehículo ya registró salida"
            )
            raise CobroYaPagadoError(
                f"El código de referencia {codigo} ya fue pagado y "
                f"validado{fecha_texto} ({estado_salida}); "
                "no puede utilizarse dos veces."
            )
        if cobro.estado != "PENDIENTE":
            raise PagoNoPermitidoError(
                f"El código de referencia {codigo} está en estado {cobro.estado}."
            )

        validacion = ValidarCodigoReferenciaUseCase(
            self._db,
            self._clock,
        ).ejecutar(codigo)
        monto = validacion.monto_a_cobrar
        cobro.valor = monto

        if monto > Decimal("0.00"):
            self._db.flush()
            resultado_pago = RegistrarPagoEfectivoUseCase(
                self._db,
                self._clock,
            ).ejecutar(
                cobro_id=cobro.id,
                referencia_pago=codigo,
            )
            return ResultadoConfirmacionReferencia(
                codigo_referencia=codigo,
                cobro_id=cobro.id,
                placa=cobro.placa,
                estado_referencia="PAGADA",
                monto_pagado=resultado_pago.valor_pagado,
                pase_id=resultado_pago.pase_id,
                pagado_en=resultado_pago.pagado_en,
                vence_pase_en=resultado_pago.vence_pase_en,
                salida_habilitada=True,
            )

        sede = self._db.get(Sede, cobro.sede_id)
        if sede is None:
            raise RuntimeError("La sede asociada al cobro no existe.")

        pagado_en = self._clock.now()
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

        pase = Pase(
            id=uuid4(),
            cobro_id=cobro.id,
            placa=cobro.placa,
            sede_id=cobro.sede_id,
            dia_operativo=dia_operativo,
            vigente_desde=pagado_en,
            vigente_hasta=vence_pase_en,
        )
        cobro.estado = "PAGADO"
        SqlAlchemyPaseRepository(self._db).add(pase)
        self._db.commit()

        return ResultadoConfirmacionReferencia(
            codigo_referencia=codigo,
            cobro_id=cobro.id,
            placa=cobro.placa,
            estado_referencia="PAGADA",
            monto_pagado=Decimal("0.00"),
            pase_id=pase.id,
            pagado_en=pagado_en,
            vence_pase_en=vence_pase_en,
            salida_habilitada=True,
        )
