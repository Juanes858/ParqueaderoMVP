from dataclasses import replace
from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import case, or_
from sqlalchemy.orm import Session

from app.core.clock import Clock, SystemClock
from app.core.config import build_operating_day_configuration
from app.core.operating_day import OperatingDayService
from app.modules.accesos.domain.placa import ClasificadorPlaca, PlacaInvalidaError
from app.modules.accesos.infrastructure.models import (
    Carril,
    EventoAcceso,
    Sede,
    Vehiculo,
)
from app.modules.cobros.domain.states import estado_cobro
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.pases.infrastructure.repositories import SqlAlchemyPaseRepository
from app.modules.tarifas.infrastructure.models import Tarifa


def _normalizar_placa_segura(placa: str) -> str:
    try:
        return ClasificadorPlaca.normalizar(placa)
    except PlacaInvalidaError:
        return placa.strip().upper().replace(" ", "").replace("-", "")


def vehiculo_en_parqueadero(db: Session, placa: str, sede_id: UUID) -> bool:
    """Indica si el último evento de la placa en la sede fue una ENTRADA."""
    placa_normalizada = _normalizar_placa_segura(placa)
    ultimo_sentido = (
        db.query(Carril.sentido)
        .join(EventoAcceso, EventoAcceso.carril_id == Carril.id)
        .filter(
            EventoAcceso.placa == placa_normalizada,
            Carril.sede_id == sede_id,
        )
        .order_by(
            EventoAcceso.ocurrido_en.desc(),
            case((Carril.sentido == "SALIDA", 1), else_=0).desc(),
        )
        .limit(1)
        .scalar()
    )
    return ultimo_sentido == "ENTRADA"


def obtener_estado_ingreso_activo(
    db: Session,
    placa: str,
    sede_id: UUID,
) -> dict[str, str | None] | None:
    """Si el vehículo está activo en la sede, devuelve su hora de entrada y código."""
    placa_normalizada = _normalizar_placa_segura(placa)
    ultimo = (
        db.query(Carril.sentido, EventoAcceso.ocurrido_en)
        .join(EventoAcceso, EventoAcceso.carril_id == Carril.id)
        .filter(
            EventoAcceso.placa == placa_normalizada,
            Carril.sede_id == sede_id,
        )
        .order_by(
            EventoAcceso.ocurrido_en.desc(),
            case((Carril.sentido == "SALIDA", 1), else_=0).desc(),
        )
        .first()
    )
    if ultimo is None or ultimo.sentido != "ENTRADA":
        return None

    cobro = (
        db.query(Cobro)
        .filter(
            Cobro.placa == placa_normalizada,
            Cobro.sede_id == sede_id,
        )
        .order_by(
            Cobro.entrada_en.desc().nullslast(),
            Cobro.dia_operativo.desc(),
        )
        .first()
    )
    hora_entrada = (
        (cobro.entrada_en if cobro and cobro.entrada_en else ultimo.ocurrido_en)
        .strftime("%d/%m/%Y %H:%M")
    )
    return {
        "placa": placa_normalizada,
        "hora_entrada": hora_entrada,
        "codigo_referencia": cobro.codigo_referencia if cobro else None,
    }


def listar_vehiculos_activos(db: Session) -> list[dict]:
    """Lista los vehículos actualmente dentro del parqueadero."""
    filas = (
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
        .order_by(
            EventoAcceso.ocurrido_en.asc(),
            case((Carril.sentido == "ENTRADA", 0), else_=1).asc(),
        )
        .all()
    )

    agrupado: dict[tuple[str, UUID], dict] = {}
    for fila in filas:
        clave = (fila.placa, fila.sede_id)
        if clave not in agrupado:
            agrupado[clave] = {
                "placa": fila.placa,
                "sede_id": fila.sede_id,
                "sede_nombre": fila.sede_nombre,
                "tipo_vehiculo": fila.tipo_vehiculo,
                "ultimo_sentido": fila.sentido,
                "ultima_entrada": fila.ocurrido_en,
            }
        registro = agrupado[clave]
        registro["ultimo_sentido"] = fila.sentido
        if fila.sentido == "ENTRADA":
            registro["ultima_entrada"] = fila.ocurrido_en

    activos: list[dict] = []
    for item in agrupado.values():
        if item["ultimo_sentido"] != "ENTRADA":
            continue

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
    def __init__(self, db: Session, clock: Clock | None = None):
        self.db = db
        self._clock = clock or SystemClock()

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
                detail="El carril especificado no existe.",
            )
        if carril.sentido != "SALIDA":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El carril seleccionado no corresponde a un punto de salida.",
            )

        sede = self.db.query(Sede).filter(Sede.id == carril.sede_id).first()
        if sede is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="La sede asociada al carril no existe.",
            )

        vehiculo = self.db.query(Vehiculo).filter(Vehiculo.placa == placa).first()
        if vehiculo is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="El vehículo no está registrado.",
            )

        instante = self._clock.now()
        configuracion = replace(
            build_operating_day_configuration(),
            operating_day_start=sede.inicio_dia_operativo,
            timezone=sede.zona_horaria,
        )
        dia_operativo = OperatingDayService(
            clock=self._clock,
            configuration=configuracion,
        ).dia_operativo(instante)

        cobro = (
            self.db.query(Cobro)
            .filter(
                Cobro.placa == placa,
                Cobro.sede_id == sede.id,
                Cobro.dia_operativo == dia_operativo,
            )
            .first()
        )
        if cobro is None:
            cobro = (
                self.db.query(Cobro)
                .filter(
                    Cobro.placa == placa,
                    Cobro.sede_id == sede.id,
                    Cobro.estado == "PAGADO",
                )
                .order_by(Cobro.dia_operativo.desc())
                .first()
            )

        barrera_abre = True
        motivo = "Salida autorizada: sin cobro o sin deuda vigente."
        if cobro is not None:
            estado = estado_cobro(cobro.estado)
            pase = SqlAlchemyPaseRepository(self.db).get_by_charge_id(cobro.id)
            pase_vigente = pase is not None and pase.esta_vigente(instante)
            barrera_abre = estado.autoriza_salida(pase_vigente)
            if not barrera_abre and cobro.estado == "PENDIENTE":
                motivo = (
                    "F-05: Salida rechazada. El vehículo posee una deuda "
                    f"pendiente (Cobro ID: {cobro.id})."
                )
            elif not barrera_abre and cobro.estado == "PAGADO":
                motivo = (
                    "Salida rechazada: el pase asociado al cobro no está vigente."
                )
            elif not barrera_abre:
                motivo = (
                    f"Salida rechazada: el cobro está en estado {cobro.estado}."
                )
            else:
                motivo = "Salida autorizada mediante un pase vigente."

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
            "barrera_abre": barrera_abre,
            "motivo": motivo,
            "registrado_en": registrado_en,
            "cobro_id": cobro.id if cobro is not None else None,
            "valor": cobro.valor if cobro is not None else Decimal("0.00"),
            "codigo_referencia": cobro.codigo_referencia if cobro is not None else None,
        }
