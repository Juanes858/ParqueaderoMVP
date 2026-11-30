from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import Clock, SystemClock
from app.core.config import build_operating_day_configuration
from app.core.operating_day import OperatingDayService
from app.modules.accesos.application.services import contar_vehiculos_dentro_por_tipo
from app.modules.accesos.infrastructure.models import Sede
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.tarifas.application.schemas import TarifaCreate, TarifaUpdate
from app.modules.tarifas.infrastructure.models import Tarifa
from app.modules.tarifas.infrastructure.repositories import SqlAlchemyTarifaRepository


def _tarifa_error(
    status_code: int,
    codigo: str,
    mensaje: str,
) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"codigo": codigo, "mensaje": mensaje},
    )


def _validar_nombre_unico(
    db: Session,
    *,
    sede_id: UUID,
    nombre: str,
    excluir_ids: tuple[UUID, ...] = (),
) -> None:
    """Evita duplicar nombres de tarifa activos/vigentes en una misma sede."""
    nombre_normalizado = nombre.strip().lower()
    if not nombre_normalizado:
        return
    query = db.query(Tarifa.id).filter(
        Tarifa.sede_id == sede_id,
        func.lower(func.trim(Tarifa.nombre)) == nombre_normalizado,
        Tarifa.vigente_hasta.is_(None),
    )
    if excluir_ids:
        query = query.filter(~Tarifa.id.in_(excluir_ids))
    if query.first() is not None:
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "NOMBRE_TARIFA_DUPLICADO",
            f"Ya existe una tarifa vigente con el nombre '{nombre.strip()}' "
            "en esta sede.",
        )


def _validar_vigencia_sin_solapamiento(
    db: Session,
    *,
    sede_id: UUID,
    tipo_vehiculo: str,
    franja: str,
    vigente_desde: date,
    vigente_hasta: date | None,
    excluir_ids: tuple[UUID, ...] = (),
) -> None:
    """Evita vigencias solapadas para misma sede, tipo y franja."""
    fin_candidato = vigente_hasta or date.max
    query = db.query(Tarifa.id).filter(
        Tarifa.sede_id == sede_id,
        Tarifa.tipo_vehiculo == tipo_vehiculo.upper(),
        Tarifa.franja == franja.upper(),
        Tarifa.vigente_desde <= fin_candidato,
        or_(Tarifa.vigente_hasta.is_(None), Tarifa.vigente_hasta >= vigente_desde),
    )
    if excluir_ids:
        query = query.filter(~Tarifa.id.in_(excluir_ids))
    if query.first() is not None:
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "VIGENCIA_SOLAPADA",
            "La vigencia se solapa con otra tarifa existente para esa sede, "
            "tipo de vehículo y franja.",
        )


def _validar_regla_nocturna(
    db: Session,
    *,
    sede_id: UUID,
    tipo_vehiculo: str,
    franja: str,
    valor: Decimal,
    vigente_desde: date,
    excluir_id: UUID | None = None,
) -> None:
    franja_opuesta = "NOCTURNA" if franja.upper() == "DIURNA" else "DIURNA"
    query = db.query(Tarifa).filter(
        Tarifa.sede_id == sede_id,
        Tarifa.tipo_vehiculo == tipo_vehiculo.upper(),
        Tarifa.franja == franja_opuesta,
        Tarifa.activa.is_(True),
        Tarifa.vigente_desde <= vigente_desde,
        or_(
            Tarifa.vigente_hasta.is_(None),
            Tarifa.vigente_hasta >= vigente_desde,
        ),
    )
    if excluir_id is not None:
        query = query.filter(Tarifa.id != excluir_id)

    tarifa_opuesta = query.first()
    if not tarifa_opuesta:
        return

    if franja.upper() == "DIURNA":
        if valor <= tarifa_opuesta.valor:
            raise _tarifa_error(
                status.HTTP_400_BAD_REQUEST,
                "RN_02",
                "RN-02: La tarifa diurna debe ser mayor estricta "
                "que la tarifa nocturna.",
            )
    elif valor >= tarifa_opuesta.valor:
        raise _tarifa_error(
            status.HTTP_400_BAD_REQUEST,
            "RN_02",
            "RN-02: La tarifa nocturna no puede ser mayor o igual "
            "a la tarifa diurna.",
        )


def obtener_tarifa_por_id(db: Session, tarifa_id: UUID) -> Tarifa:
    tarifa = db.get(Tarifa, tarifa_id)
    if tarifa is None:
        raise _tarifa_error(
            status.HTTP_404_NOT_FOUND,
            "TARIFA_NO_ENCONTRADA",
            "La tarifa solicitada no existe.",
        )
    return tarifa


def crear_o_actualizar_tarifa(
    db: Session,
    tarifa_data: TarifaCreate,
) -> Tarifa:
    if tarifa_data.activa:
        _validar_regla_nocturna(
            db,
            sede_id=tarifa_data.sede_id,
            tipo_vehiculo=tarifa_data.tipo_vehiculo,
            franja=tarifa_data.franja,
            valor=tarifa_data.valor,
            vigente_desde=tarifa_data.vigente_desde,
        )

    tarifa_actual = (
        db.query(Tarifa)
        .filter(
            Tarifa.sede_id == tarifa_data.sede_id,
            Tarifa.tipo_vehiculo == tarifa_data.tipo_vehiculo.upper(),
            Tarifa.franja == tarifa_data.franja.upper(),
            Tarifa.vigente_hasta.is_(None),
        )
        .first()
    )

    excluir_ids: tuple[UUID, ...] = ()
    if tarifa_actual is not None:
        if tarifa_data.vigente_desde <= tarifa_actual.vigente_desde:
            raise _tarifa_error(
                status.HTTP_409_CONFLICT,
                "VIGENCIA_SOLAPADA",
                "La nueva tarifa debe iniciar después de la vigencia "
                "de la tarifa actual.",
            )
        excluir_ids = (tarifa_actual.id,)

    _validar_nombre_unico(
        db,
        sede_id=tarifa_data.sede_id,
        nombre=tarifa_data.nombre,
        excluir_ids=excluir_ids,
    )
    _validar_vigencia_sin_solapamiento(
        db,
        sede_id=tarifa_data.sede_id,
        tipo_vehiculo=tarifa_data.tipo_vehiculo,
        franja=tarifa_data.franja,
        vigente_desde=tarifa_data.vigente_desde,
        vigente_hasta=tarifa_data.vigente_hasta,
        excluir_ids=excluir_ids,
    )

    if tarifa_actual is not None:
        tarifa_actual.vigente_hasta = tarifa_data.vigente_desde - timedelta(days=1)

    nueva_tarifa = Tarifa(
        sede_id=tarifa_data.sede_id,
        nombre=tarifa_data.nombre,
        tipo_vehiculo=tarifa_data.tipo_vehiculo.upper(),
        franja=tarifa_data.franja.upper(),
        valor=tarifa_data.valor,
        tiempo_gracia_min=tarifa_data.tiempo_gracia_min,
        activa=tarifa_data.activa,
        vigente_desde=tarifa_data.vigente_desde,
        vigente_hasta=tarifa_data.vigente_hasta,
    )
    db.add(nueva_tarifa)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "TARIFA_DUPLICADA",
            "Ya existe una tarifa con esa sede, tipo de vehículo, franja y vigencia.",
        ) from error
    db.refresh(nueva_tarifa)
    return nueva_tarifa


def actualizar_tarifa(
    db: Session,
    tarifa_id: UUID,
    tarifa_data: TarifaUpdate,
) -> Tarifa:
    tarifa = obtener_tarifa_por_id(db, tarifa_id)

    cobros_asociados = (
        db.query(func.count(Cobro.id))
        .filter(Cobro.tarifa_id == tarifa_id)
        .scalar()
        or 0
    )
    if cobros_asociados > 0 and Decimal(tarifa_data.valor) != Decimal(tarifa.valor):
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "TARIFA_EN_USO",
            "La tarifa ya tiene cobros asociados y no puede cambiar su valor; "
            "debes crear una nueva versión.",
        )

    duplicada = (
        db.query(Tarifa.id)
        .filter(
            Tarifa.id != tarifa_id,
            Tarifa.sede_id == tarifa_data.sede_id,
            Tarifa.tipo_vehiculo == tarifa_data.tipo_vehiculo.upper(),
            Tarifa.franja == tarifa_data.franja.upper(),
            Tarifa.vigente_desde == tarifa_data.vigente_desde,
        )
        .first()
    )
    if duplicada is not None:
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "TARIFA_DUPLICADA",
            "Ya existe otra tarifa registrada para esa sede, vehículo, "
            "franja y fecha de inicio.",
        )

    _validar_nombre_unico(
        db,
        sede_id=tarifa_data.sede_id,
        nombre=tarifa_data.nombre,
        excluir_ids=(tarifa_id,),
    )
    _validar_vigencia_sin_solapamiento(
        db,
        sede_id=tarifa_data.sede_id,
        tipo_vehiculo=tarifa_data.tipo_vehiculo,
        franja=tarifa_data.franja,
        vigente_desde=tarifa_data.vigente_desde,
        vigente_hasta=tarifa_data.vigente_hasta,
        excluir_ids=(tarifa_id,),
    )

    if tarifa_data.activa:
        _validar_regla_nocturna(
            db,
            sede_id=tarifa_data.sede_id,
            tipo_vehiculo=tarifa_data.tipo_vehiculo,
            franja=tarifa_data.franja,
            valor=tarifa_data.valor,
            vigente_desde=tarifa_data.vigente_desde,
            excluir_id=tarifa_id,
        )

    tarifa.sede_id = tarifa_data.sede_id
    tarifa.nombre = tarifa_data.nombre
    tarifa.tipo_vehiculo = tarifa_data.tipo_vehiculo.upper()
    tarifa.franja = tarifa_data.franja.upper()
    tarifa.valor = tarifa_data.valor
    tarifa.tiempo_gracia_min = tarifa_data.tiempo_gracia_min
    tarifa.activa = tarifa_data.activa
    tarifa.vigente_desde = tarifa_data.vigente_desde
    tarifa.vigente_hasta = tarifa_data.vigente_hasta

    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "TARIFA_DUPLICADA",
            "Ya existe otra tarifa para esa sede, vehículo, franja y vigencia.",
        ) from error
    db.refresh(tarifa)
    return tarifa


def dia_operativo_de_sede(
    sede: Sede,
    clock: Clock | None = None,
) -> date:
    """Devuelve el día operativo vigente para la sede usando su horario y zona."""
    reloj = clock or SystemClock()
    configuracion = replace(
        build_operating_day_configuration(),
        operating_day_start=sede.inicio_dia_operativo,
        timezone=sede.zona_horaria,
    )
    return OperatingDayService(reloj, configuracion).dia_operativo(reloj.now())


def estado_vigencia_tarifa(tarifa: Tarifa, dia_operativo: date) -> str:
    """Clasifica si la tarifa está VIGENTE, PROGRAMADA, VENCIDO o INACTIVA."""
    if not tarifa.activa:
        return "INACTIVA"
    if tarifa.vigente_hasta is not None and tarifa.vigente_hasta < dia_operativo:
        return "VENCIDO"
    if tarifa.vigente_desde > dia_operativo:
        return "PROGRAMADA"
    return "VIGENTE"


def _es_tarifa_vigente_hoy(
    db: Session,
    tarifa: Tarifa,
    clock: Clock,
) -> bool:
    sede = db.get(Sede, tarifa.sede_id)
    if sede is None:
        return False
    hoy_operativo = dia_operativo_de_sede(sede, clock)
    vigente_hoy = SqlAlchemyTarifaRepository(db).obtener_tarifa_activa(
        sede_id=tarifa.sede_id,
        tipo_vehiculo=tarifa.tipo_vehiculo,
        franja=tarifa.franja,
        dia_operativo=hoy_operativo,
    )
    return vigente_hoy is not None and vigente_hoy.id == tarifa.id


def eliminar_tarifa(
    db: Session,
    tarifa_id: UUID,
    clock: Clock | None = None,
) -> None:
    tarifa = obtener_tarifa_por_id(db, tarifa_id)

    cobros_asociados = (
        db.query(func.count(Cobro.id))
        .filter(Cobro.tarifa_id == tarifa_id)
        .scalar()
        or 0
    )
    if cobros_asociados > 0:
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "TARIFA_EN_USO",
            "No se puede eliminar la tarifa porque tiene cobros asociados; "
            "puedes desactivarla o crear una nueva versión.",
        )

    reloj = clock or SystemClock()
    if (
        _es_tarifa_vigente_hoy(db, tarifa, reloj)
        and contar_vehiculos_dentro_por_tipo(
            db, tarifa.sede_id, tarifa.tipo_vehiculo
        )
        > 0
    ):
        raise _tarifa_error(
            status.HTTP_409_CONFLICT,
            "TARIFA_CON_VEHICULOS_DENTRO",
            "No se puede eliminar la tarifa vigente porque hay vehículos "
            f"de tipo {tarifa.tipo_vehiculo} dentro del parqueadero.",
        )

    # No reabrir versiones anteriores cerradas: solo se elimina el registro actual.
    db.delete(tarifa)
    db.commit()


def listar_tarifas(
    db: Session,
    *,
    sede_id: UUID | None = None,
    tipo_vehiculo: str | None = None,
    franja: str | None = None,
    activa: bool | None = None,
    solo_vigentes: bool = False,
    clock: Clock | None = None,
) -> list[Tarifa]:
    query = db.query(Tarifa)
    if sede_id is not None:
        query = query.filter(Tarifa.sede_id == sede_id)
    if tipo_vehiculo is not None:
        query = query.filter(Tarifa.tipo_vehiculo == tipo_vehiculo.upper())
    if franja is not None:
        query = query.filter(Tarifa.franja == franja.upper())
    if activa is not None:
        query = query.filter(Tarifa.activa.is_(activa))

    tarifas = query.order_by(
        Tarifa.sede_id,
        Tarifa.tipo_vehiculo,
        Tarifa.franja,
        Tarifa.vigente_desde.desc(),
        Tarifa.id,
    ).all()
    if not solo_vigentes:
        return tarifas

    reloj = clock or SystemClock()
    dias_por_sede: dict[UUID, date] = {}
    vigentes: list[Tarifa] = []
    for tarifa in tarifas:
        dia_op = dias_por_sede.get(tarifa.sede_id)
        if dia_op is None:
            sede = db.get(Sede, tarifa.sede_id)
            if sede is None:
                continue
            dia_op = dia_operativo_de_sede(sede, reloj)
            dias_por_sede[tarifa.sede_id] = dia_op
        if estado_vigencia_tarifa(tarifa, dia_op) == "VIGENTE":
            vigentes.append(tarifa)
    return vigentes
