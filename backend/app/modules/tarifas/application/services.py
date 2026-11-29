from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.modules.accesos.application.services import vehiculo_en_parqueadero
from app.modules.accesos.infrastructure.models import Carril, EventoAcceso, Vehiculo
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.tarifas.application.schemas import TarifaCreate, TarifaUpdate
from app.modules.tarifas.infrastructure.models import Tarifa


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
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Ya existe una tarifa vigente con el nombre '{nombre.strip()}' "
                "en esta sede."
            ),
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
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "RN-02: La tarifa diurna debe ser mayor estricta "
                    "que la tarifa nocturna."
                ),
            )
    elif valor >= tarifa_opuesta.valor:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "RN-02: La tarifa nocturna no puede ser mayor o igual "
                "a la tarifa diurna."
            ),
        )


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

    if tarifa_actual:
        if tarifa_data.vigente_desde <= tarifa_actual.vigente_desde:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "La nueva tarifa debe iniciar después de la vigencia "
                    "de la tarifa actual."
                ),
            )
        _validar_nombre_unico(
            db,
            sede_id=tarifa_data.sede_id,
            nombre=tarifa_data.nombre,
            excluir_ids=(tarifa_actual.id,),
        )
        tarifa_actual.vigente_hasta = tarifa_data.vigente_desde - timedelta(days=1)
    else:
        _validar_nombre_unico(
            db,
            sede_id=tarifa_data.sede_id,
            nombre=tarifa_data.nombre,
        )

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
    db.commit()
    db.refresh(nueva_tarifa)
    return nueva_tarifa


def actualizar_tarifa(
    db: Session,
    tarifa_id: UUID,
    tarifa_data: TarifaUpdate,
) -> Tarifa:
    tarifa = db.get(Tarifa, tarifa_id)
    if tarifa is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La tarifa solicitada no existe.",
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
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Ya existe otra tarifa registrada para esa sede, vehículo, "
                "franja y fecha de inicio."
            ),
        )

    _validar_nombre_unico(
        db,
        sede_id=tarifa_data.sede_id,
        nombre=tarifa_data.nombre,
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

    db.commit()
    db.refresh(tarifa)
    return tarifa


def eliminar_tarifa(db: Session, tarifa_id: UUID) -> None:
    tarifa = db.get(Tarifa, tarifa_id)
    if tarifa is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La tarifa solicitada no existe.",
        )

    cobros_asociados = (
        db.query(func.count(Cobro.id))
        .filter(Cobro.tarifa_id == tarifa_id)
        .scalar()
        or 0
    )
    if cobros_asociados > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "No se puede eliminar la tarifa porque tiene cobros asociados; "
                "puedes desactivarla editando su estado."
            ),
        )

    if tarifa.activa and tarifa.vigente_hasta is None:
        placas_sede = (
            db.query(EventoAcceso.placa)
            .join(Carril, EventoAcceso.carril_id == Carril.id)
            .join(Vehiculo, EventoAcceso.placa == Vehiculo.placa)
            .filter(
                Carril.sede_id == tarifa.sede_id,
                Carril.sentido == "ENTRADA",
                Vehiculo.tipo == tarifa.tipo_vehiculo,
            )
            .distinct()
            .all()
        )
        hay_activos = any(
            vehiculo_en_parqueadero(db, placa, tarifa.sede_id)
            for (placa,) in placas_sede
        )
        if hay_activos:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "No se puede eliminar la tarifa porque hay vehículos activos "
                    f"de tipo {tarifa.tipo_vehiculo} dentro del parqueadero."
                ),
            )

    db.delete(tarifa)
    db.commit()


def listar_tarifas(
    db: Session,
    *,
    sede_id: UUID | None = None,
    tipo_vehiculo: str | None = None,
    franja: str | None = None,
    activa: bool | None = None,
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

    return query.order_by(
        Tarifa.sede_id,
        Tarifa.tipo_vehiculo,
        Tarifa.franja,
        Tarifa.vigente_desde.desc(),
        Tarifa.id,
    ).all()
