from typing import Literal

from sqlalchemy.orm import Session

from app.modules.accesos.infrastructure.models import Carril, Sede


def listar_carriles(
    db: Session,
    sentido: Literal["ENTRADA", "SALIDA"] | None = None,
) -> list[tuple[Carril, str]]:
    query = db.query(Carril, Sede.nombre).join(Sede, Carril.sede_id == Sede.id)
    if sentido is not None:
        query = query.filter(Carril.sentido == sentido)
    return query.order_by(Sede.nombre, Carril.sentido, Carril.id).all()
