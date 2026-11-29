from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.accesos.application.carriles import listar_carriles
from app.modules.auth.api.dependencies import requiere_rol
from app.modules.auth.domain.entities import Rol

router = APIRouter(prefix="/carriles", tags=["Carriles"])


class CarrilDisponible(BaseModel):
    id: UUID
    sede_id: UUID
    sede_nombre: str
    sentido: Literal["ENTRADA", "SALIDA"]


@router.get(
    "",
    response_model=list[CarrilDisponible],
    summary="Listar carriles disponibles",
    description=(
        "Devuelve los carriles de la sede (opcionalmente filtrados por sentido) "
        "para que el operador use el UUID mediante selector."
    ),
    dependencies=[Depends(requiere_rol(Rol.OPERADOR, Rol.ADMINISTRADOR))],
)
@router.get(
    "/",
    response_model=list[CarrilDisponible],
    include_in_schema=False,
    dependencies=[Depends(requiere_rol(Rol.OPERADOR, Rol.ADMINISTRADOR))],
)
def consultar_carriles(
    sentido: Literal["ENTRADA", "SALIDA"] | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[CarrilDisponible]:
    filas = listar_carriles(db, sentido=sentido)
    return [
        CarrilDisponible(
            id=carril.id,
            sede_id=carril.sede_id,
            sede_nombre=sede_nombre,
            sentido=carril.sentido,
        )
        for carril, sede_nombre in filas
    ]
