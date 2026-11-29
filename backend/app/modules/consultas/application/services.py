from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Query, Session

from app.core.config import settings
from app.modules.accesos.domain.placa import ClasificadorPlaca, PlacaInvalidaError
from app.modules.accesos.infrastructure.models import EventoAcceso, Vehiculo
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.pagos.infrastructure.models import Pago
from app.modules.pases.infrastructure.models import Pase

EstadoCobro = Literal["PENDIENTE", "PAGADO", "ANULADO", "VENCIDO"]


def consultar_eventos(
    db: Session,
    *,
    placa: str | None,
    desde: date | None,
    hasta: date | None,
    page: int,
    page_size: int,
) -> tuple[list[EventoAcceso], int]:
    query = db.query(EventoAcceso)
    if placa:
        query = query.filter(
            EventoAcceso.placa == str(ClasificadorPlaca.normalizar_opcional(placa))
        )
    zone = ZoneInfo(settings.operating_timezone)
    if desde is not None:
        inicio = datetime.combine(desde, time.min, tzinfo=zone)
        query = query.filter(EventoAcceso.ocurrido_en >= inicio)
    if hasta is not None:
        fin = datetime.combine(hasta, time.max, tzinfo=zone)
        query = query.filter(EventoAcceso.ocurrido_en <= fin)

    total = query.count()
    items = (
        query.order_by(EventoAcceso.ocurrido_en.desc(), EventoAcceso.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return items, total


def consultar_cobros(
    db: Session,
    *,
    placa: str | None,
    desde: date | None,
    hasta: date | None,
    estado: EstadoCobro | None,
    page: int,
    page_size: int,
) -> tuple[list[Cobro], int]:
    query: Query = db.query(Cobro)
    if placa:
        query = query.filter(
            Cobro.placa == str(ClasificadorPlaca.normalizar_opcional(placa))
        )
    if desde is not None:
        query = query.filter(Cobro.dia_operativo >= desde)
    if hasta is not None:
        query = query.filter(Cobro.dia_operativo <= hasta)
    if estado is not None:
        query = query.filter(Cobro.estado == estado)

    total = query.count()
    items = (
        query.order_by(Cobro.dia_operativo.desc(), Cobro.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return items, total


def consultar_ingresos_por_dia(
    db: Session,
    *,
    desde: date | None,
    hasta: date | None,
) -> tuple[list[dict], Decimal, int]:
    query = db.query(
        Cobro.dia_operativo.label("dia"),
        func.count(Pago.id).label("cantidad_pagos"),
        func.coalesce(func.sum(Pago.valor), Decimal("0.00")).label("total_ingresado"),
    ).join(Cobro, Pago.cobro_id == Cobro.id)

    if desde is not None:
        query = query.filter(Cobro.dia_operativo >= desde)
    if hasta is not None:
        query = query.filter(Cobro.dia_operativo <= hasta)

    filas = (
        query.group_by(Cobro.dia_operativo)
        .order_by(Cobro.dia_operativo.desc())
        .all()
    )

    items = [
        {
            "dia": fila.dia,
            "cantidad_pagos": int(fila.cantidad_pagos),
            "total_ingresado": Decimal(fila.total_ingresado).quantize(
                Decimal("0.01")
            ),
        }
        for fila in filas
    ]
    total_acumulado = sum(
        (item["total_ingresado"] for item in items),
        Decimal("0.00"),
    )
    total_pagos = sum(item["cantidad_pagos"] for item in items)
    return items, total_acumulado, total_pagos


def total_paginas(total: int, page_size: int) -> int:
    return (total + page_size - 1) // page_size


def eliminar_evento_acceso(db: Session, evento_id: UUID) -> None:
    evento = db.get(EventoAcceso, evento_id)
    if evento is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El evento de acceso solicitado no existe.",
        )
    db.delete(evento)
    db.commit()


def eliminar_cobro_con_dependencias(db: Session, cobro_id: UUID) -> None:
    cobro = db.get(Cobro, cobro_id)
    if cobro is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El cobro solicitado no existe.",
        )
    db.query(Pago).filter(Pago.cobro_id == cobro_id).delete(synchronize_session=False)
    db.query(Pase).filter(Pase.cobro_id == cobro_id).delete(synchronize_session=False)
    db.delete(cobro)
    db.commit()


def reiniciar_registros_placa(db: Session, placa: str) -> dict[str, int | str]:
    try:
        placa_norm = ClasificadorPlaca.normalizar(placa)
    except PlacaInvalidaError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        ) from error

    cobro_ids = [
        row[0]
        for row in db.query(Cobro.id).filter(Cobro.placa == placa_norm).all()
    ]

    pagos_eliminados = 0
    if cobro_ids:
        pagos_eliminados = (
            db.query(Pago)
            .filter(Pago.cobro_id.in_(cobro_ids))
            .delete(synchronize_session=False)
        )

    pase_filter = (
        or_(Pase.placa == placa_norm, Pase.cobro_id.in_(cobro_ids))
        if cobro_ids
        else (Pase.placa == placa_norm)
    )
    pases_eliminados = (
        db.query(Pase).filter(pase_filter).delete(synchronize_session=False)
    )
    cobros_eliminados = (
        db.query(Cobro)
        .filter(Cobro.placa == placa_norm)
        .delete(synchronize_session=False)
    )
    eventos_eliminados = (
        db.query(EventoAcceso)
        .filter(EventoAcceso.placa == placa_norm)
        .delete(synchronize_session=False)
    )
    vehiculos_eliminados = (
        db.query(Vehiculo)
        .filter(Vehiculo.placa == placa_norm)
        .delete(synchronize_session=False)
    )

    total = (
        pagos_eliminados
        + pases_eliminados
        + cobros_eliminados
        + eventos_eliminados
        + vehiculos_eliminados
    )
    if total == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No existen registros para la placa {placa_norm}.",
        )

    db.commit()
    return {
        "placa": placa_norm,
        "eventos_eliminados": int(eventos_eliminados),
        "cobros_eliminados": int(cobros_eliminados),
        "pases_eliminados": int(pases_eliminados),
        "pagos_eliminados": int(pagos_eliminados),
    }
