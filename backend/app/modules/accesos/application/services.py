from dataclasses import replace
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import case, or_
from sqlalchemy.orm import Session

from app.core.clock import Clock, SystemClock
from app.core.config import build_operating_day_configuration
from app.core.operating_day import OperatingDayService, OperatingPeriod
from app.modules.accesos.domain.exceptions import PlacaNoEstaDentroError
from app.modules.accesos.domain.placa import ClasificadorPlaca, PlacaInvalidaError
from app.modules.accesos.infrastructure.models import (
    Carril,
    EventoAcceso,
    Sede,
    Vehiculo,
)
from app.modules.cobros.domain.motor_cobro import (
    EstrategiaCobroConfigurada,
    MotorCobro,
    TarifaNoConfiguradaError,
)
from app.modules.cobros.domain.states import estado_cobro
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.cobros.infrastructure.repositories import SqlAlchemyCobroRepository
from app.modules.pases.infrastructure.repositories import SqlAlchemyPaseRepository
from app.modules.tarifas.infrastructure.models import Tarifa
from app.modules.tarifas.infrastructure.repositories import SqlAlchemyTarifaRepository


def _normalizar_placa_segura(placa: str) -> str:
    try:
        return ClasificadorPlaca.normalizar(placa)
    except PlacaInvalidaError:
        return placa.strip().upper().replace(" ", "").replace("-", "")


def listar_vehiculos_dentro_de_sede(
    db: Session,
    sede_id: UUID | None = None,
    *,
    tipo_vehiculo: str | None = None,
    placa: str | None = None,
) -> list[dict]:
    """Fuente única de vehículos dentro: último evento por (placa, sede) es ENTRADA."""
    query = (
        db.query(
            EventoAcceso.placa,
            Carril.sede_id,
            Sede.nombre.label("sede_nombre"),
            Vehiculo.tipo.label("tipo_vehiculo"),
            Carril.sentido,
            EventoAcceso.ocurrido_en,
        )
        .join(Carril, EventoAcceso.carril_id == Carril.id)
        .join(Sede, Carril.sede_id == Sede.id)
        .join(Vehiculo, EventoAcceso.placa == Vehiculo.placa)
    )
    if sede_id is not None:
        query = query.filter(Carril.sede_id == sede_id)
    if tipo_vehiculo is not None:
        query = query.filter(Vehiculo.tipo == tipo_vehiculo.upper())
    if placa is not None:
        query = query.filter(EventoAcceso.placa == _normalizar_placa_segura(placa))

    filas = query.order_by(
        EventoAcceso.ocurrido_en.asc(),
        case((Carril.sentido == "ENTRADA", 0), else_=1).asc(),
        EventoAcceso.id.asc(),
    ).all()

    agrupado: dict[tuple[str, UUID], dict] = {}
    for fila in filas:
        clave = (fila.placa, fila.sede_id)
        registro = agrupado.get(clave)
        if registro is None:
            agrupado[clave] = {
                "placa": fila.placa,
                "sede_id": fila.sede_id,
                "sede_nombre": fila.sede_nombre,
                "tipo_vehiculo": fila.tipo_vehiculo,
                "ultimo_sentido": fila.sentido,
                "ultima_entrada": fila.ocurrido_en,
            }
            continue
        registro["ultimo_sentido"] = fila.sentido
        if fila.sentido == "ENTRADA":
            registro["ultima_entrada"] = fila.ocurrido_en

    return [
        item
        for item in agrupado.values()
        if item["ultimo_sentido"] == "ENTRADA"
    ]


def contar_vehiculos_dentro_por_tipo(
    db: Session,
    sede_id: UUID,
    tipo_vehiculo: str,
) -> int:
    """Cuenta vehículos actualmente dentro de la sede para un tipo dado."""
    return len(
        listar_vehiculos_dentro_de_sede(
            db,
            sede_id=sede_id,
            tipo_vehiculo=tipo_vehiculo,
        )
    )


def vehiculo_en_parqueadero(db: Session, placa: str, sede_id: UUID) -> bool:
    """Indica si el último evento de la placa en la sede fue una ENTRADA."""
    return bool(
        listar_vehiculos_dentro_de_sede(
            db,
            sede_id=sede_id,
            placa=placa,
        )
    )


def listar_vehiculos_activos(db: Session) -> list[dict]:
    """Lista los vehículos actualmente dentro del parqueadero."""
    dentro = listar_vehiculos_dentro_de_sede(db)

    activos: list[dict] = []
    for item in dentro:

        cobro = (
            db.query(Cobro)
            .filter(
                Cobro.placa == item["placa"],
                Cobro.sede_id == item["sede_id"],
            )
            .order_by(
                Cobro.entrada_en.desc().nullslast(),
                Cobro.dia_operativo.desc(),
            )
            .first()
        )
        if cobro is None:
            estado_cobro_str = "SIN_COBRO"
            estado_operativo = "SIN_COBRO"
            valor = Decimal("0.00")
            codigo_referencia = None
            cobro_id = None
            hora_entrada = item["ultima_entrada"]
        else:
            estado_cobro_str = cobro.estado
            if cobro.estado == "PAGADO":
                estado_operativo = "LISTO_PARA_SALIR"
            elif cobro.estado == "PENDIENTE":
                estado_operativo = "PENDIENTE_PAGO"
            else:
                estado_operativo = "EN_PARQUEADERO"
            valor = cobro.valor
            codigo_referencia = cobro.codigo_referencia
            cobro_id = cobro.id
            hora_entrada = cobro.entrada_en or item["ultima_entrada"]

        activos.append(
            {
                "placa": item["placa"],
                "sede_id": item["sede_id"],
                "sede_nombre": item["sede_nombre"],
                "tipo_vehiculo": item["tipo_vehiculo"],
                "hora_entrada": hora_entrada,
                "cobro_id": cobro_id,
                "codigo_referencia": codigo_referencia,
                "valor": valor,
                "estado_cobro": estado_cobro_str,
                "estado_operativo": estado_operativo,
            }
        )

    activos.sort(key=lambda x: x["hora_entrada"], reverse=True)
    return activos


def listar_tarifas_vigentes_operador(
    db: Session,
    sede_id: UUID | None = None,
) -> list[dict]:
    """Devuelve tarifas activas y vigentes para consulta rápida del operador."""
    query = (
        db.query(Tarifa, Sede.nombre.label("sede_nombre"))
        .join(Sede, Tarifa.sede_id == Sede.id)
        .filter(
            Tarifa.activa.is_(True),
            or_(Tarifa.vigente_hasta.is_(None)),
        )
    )
    if sede_id is not None:
        query = query.filter(Tarifa.sede_id == sede_id)

    filas = query.order_by(
        Sede.nombre,
        Tarifa.tipo_vehiculo,
        Tarifa.franja,
    ).all()
    return [
        {
            "id": tarifa.id,
            "sede_id": tarifa.sede_id,
            "sede_nombre": sede_nombre,
            "nombre": tarifa.nombre,
            "tipo_vehiculo": tarifa.tipo_vehiculo,
            "franja": tarifa.franja,
            "valor": tarifa.valor,
            "tiempo_gracia_min": tarifa.tiempo_gracia_min,
            "activa": tarifa.activa,
            "vigente_desde": tarifa.vigente_desde,
        }
        for tarifa, sede_nombre in filas
    ]


class ValidarSalidaVehiculoUseCase:
    def __init__(
        self,
        db: Session,
        clock: Clock | None = None,
        operating_periods: tuple[OperatingPeriod, ...] | None = None,
    ):
        self.db = db
        self._clock = clock or SystemClock()
        self._operating_periods = operating_periods

    def ejecutar(
        self,
        placa: str,
        carril_id: UUID,
        foto_url: str | None = None,
        confianza_lpr: float = 1.0,
    ) -> dict[str, UUID | Decimal | bool | str | datetime | None]:
        placa = placa.strip().upper()

        carril = self.db.query(Carril).filter(Carril.id == carril_id).first()
        if not carril:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "codigo": "CARRIL_NO_ENCONTRADO",
                    "mensaje": "El carril especificado no existe.",
                },
            )
        if carril.sentido != "SALIDA":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "codigo": "CARRIL_NO_ES_SALIDA",
                    "mensaje": (
                        "El carril seleccionado no corresponde a un punto de salida."
                    ),
                },
            )

        sede = self.db.query(Sede).filter(Sede.id == carril.sede_id).first()
        if sede is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "codigo": "SEDE_NO_ENCONTRADA",
                    "mensaje": "La sede asociada al carril no existe.",
                },
            )

        dentro = listar_vehiculos_dentro_de_sede(
            self.db,
            sede_id=sede.id,
            placa=placa,
        )
        if not dentro:
            err = PlacaNoEstaDentroError(placa)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"codigo": err.codigo, "mensaje": err.mensaje},
            )
        ultima_entrada = dentro[0]["ultima_entrada"]

        vehiculo = self.db.query(Vehiculo).filter(Vehiculo.placa == placa).first()
        if vehiculo is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "codigo": "VEHICULO_NO_REGISTRADO",
                    "mensaje": "El vehículo no está registrado.",
                },
            )

        instante = self._clock.now()
        configuracion = replace(
            build_operating_day_configuration(periods=self._operating_periods),
            operating_day_start=sede.inicio_dia_operativo,
            timezone=sede.zona_horaria,
        )
        operating_day_service = OperatingDayService(
            clock=self._clock,
            configuration=configuracion,
        )
        dia_operativo = operating_day_service.dia_operativo(instante)

        cobro: Cobro | None = None
        barrera_abre = True
        motivo = "Salida autorizada: sin cobro o sin deuda vigente."

        if vehiculo.tipo != "MOTO":
            cobro, barrera_abre, motivo = self._resolver_salida_carro(
                placa=placa,
                sede=sede,
                tipo_vehiculo=vehiculo.tipo,
                instante=instante,
                dia_operativo=dia_operativo,
                operating_day_service=operating_day_service,
                ultima_entrada=ultima_entrada,
            )

        registrado_en = instante
        if barrera_abre:
            nuevo_evento = EventoAcceso(
                id=uuid4(),
                placa=placa,
                carril_id=carril_id,
                ocurrido_en=instante,
                confianza_lpr=confianza_lpr,
                lectura_manual=False,
                foto_url=foto_url,
            )
            self.db.add(nuevo_evento)
            self.db.commit()
            registrado_en = nuevo_evento.ocurrido_en

        return {
            "placa": placa,
            "carril_id": carril_id,
            "tipo_vehiculo": vehiculo.tipo,
            "barrera_abre": barrera_abre,
            "motivo": motivo,
            "registrado_en": registrado_en,
            "cobro_id": cobro.id if cobro is not None else None,
            "valor": cobro.valor if cobro is not None else Decimal("0.00"),
            "codigo_referencia": cobro.codigo_referencia if cobro is not None else None,
        }

    def _resolver_salida_carro(
        self,
        *,
        placa: str,
        sede: Sede,
        tipo_vehiculo: str,
        instante: datetime,
        dia_operativo: date,
        operating_day_service: OperatingDayService,
        ultima_entrada: datetime,
    ) -> tuple[Cobro | None, bool, str]:
        cobro_pendiente = (
            self.db.query(Cobro)
            .filter(
                Cobro.placa == placa,
                Cobro.sede_id == sede.id,
                Cobro.estado == "PENDIENTE",
            )
            .order_by(Cobro.dia_operativo.asc())
            .first()
        )
        if cobro_pendiente is not None:
            return (
                cobro_pendiente,
                False,
                "F-05: Salida rechazada. El vehículo posee una deuda pendiente "
                f"(Cobro ID: {cobro_pendiente.id}, "
                f"día operativo: {cobro_pendiente.dia_operativo.isoformat()}).",
            )

        cobro = (
            self.db.query(Cobro)
            .filter(
                Cobro.placa == placa,
                Cobro.sede_id == sede.id,
                Cobro.dia_operativo == dia_operativo,
            )
            .first()
        )
        cobro_referencia = cobro
        if cobro_referencia is None:
            cobro_referencia = (
                self.db.query(Cobro)
                .filter(
                    Cobro.placa == placa,
                    Cobro.sede_id == sede.id,
                    Cobro.estado == "PAGADO",
                )
                .order_by(Cobro.dia_operativo.desc())
                .first()
            )

        pase_vigente = False
        if cobro_referencia is not None:
            pase = SqlAlchemyPaseRepository(self.db).get_by_charge_id(
                cobro_referencia.id
            )
            pase_vigente = pase is not None and pase.esta_vigente(instante)

        if (
            cobro_referencia is not None
            and estado_cobro(cobro_referencia.estado).autoriza_salida(pase_vigente)
        ):
            return (
                cobro_referencia,
                True,
                "Salida autorizada mediante un pase vigente.",
            )

        if cobro is None:
            try:
                liquidacion = MotorCobro(
                    EstrategiaCobroConfigurada(
                        SqlAlchemyTarifaRepository(self.db),
                        operating_day_service,
                    )
                ).liquidar(sede.id, tipo_vehiculo, instante)
            except TarifaNoConfiguradaError as error:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "codigo": "TARIFA_NO_CONFIGURADA",
                        "mensaje": str(error),
                    },
                ) from error

            if liquidacion.tarifa.valor <= Decimal("0.00"):
                return (
                    None,
                    True,
                    "Salida autorizada: sin cobro o sin deuda vigente.",
                )

            cobro_nuevo, _ = SqlAlchemyCobroRepository(
                self.db
            ).crear_o_recuperar_pendiente(
                placa=placa,
                sede_id=sede.id,
                dia_operativo=dia_operativo,
                tarifa_id=liquidacion.tarifa.id,
                valor=liquidacion.tarifa.valor,
                entrada_en=ultima_entrada,
            )
            self.db.commit()
            return (
                cobro_nuevo,
                False,
                "Salida rechazada: debe pagar el cobro del nuevo día operativo "
                f"(Cobro ID: {cobro_nuevo.id}, "
                f"día operativo: {cobro_nuevo.dia_operativo.isoformat()}).",
            )

        if cobro.estado == "PAGADO":
            return (
                cobro,
                False,
                "Salida rechazada: el pase asociado al cobro no está vigente.",
            )
        return (
            cobro,
            False,
            f"Salida rechazada: el cobro está en estado {cobro.estado}.",
        )
