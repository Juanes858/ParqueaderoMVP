from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.clock import Clock, get_clock
from app.core.database import get_db
from app.modules.auth.api.dependencies import requiere_rol
from app.modules.auth.domain.entities import Rol
from app.modules.tarifas.application.schemas import (
    TarifaCreate,
    TarifaResponse,
    TarifaUpdate,
)
from app.modules.tarifas.application.services import (
    actualizar_tarifa,
    crear_o_actualizar_tarifa,
    eliminar_tarifa,
    listar_tarifas,
    obtener_tarifa_por_id,
)

router = APIRouter(prefix="/tarifas", tags=["Tarifas"])


class ErrorDetalleTarifaResponse(BaseModel):
    codigo: str
    mensaje: str


class ErrorTarifaResponse(BaseModel):
    detail: ErrorDetalleTarifaResponse


_TARIFA_ERROR_RESPONSES = {
    status.HTTP_400_BAD_REQUEST: {"model": ErrorTarifaResponse},
    status.HTTP_404_NOT_FOUND: {"model": ErrorTarifaResponse},
    status.HTTP_409_CONFLICT: {"model": ErrorTarifaResponse},
}


@router.get(
    "/",
    response_model=list[TarifaResponse],
    dependencies=[Depends(requiere_rol(Rol.ADMINISTRADOR))],
)
def consultar_tarifas(
    sede_id: UUID | None = None,
    tipo_vehiculo: Literal["CARRO", "MOTO"] | None = Query(default=None),
    franja: Literal["DIURNA", "NOCTURNA"] | None = Query(default=None),
    activa: bool | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[TarifaResponse]:
    return [
        TarifaResponse.model_validate(tarifa)
        for tarifa in listar_tarifas(
            db,
            sede_id=sede_id,
            tipo_vehiculo=tipo_vehiculo,
            franja=franja,
            activa=activa,
        )
    ]


@router.get(
    "/{tarifa_id}",
    response_model=TarifaResponse,
    responses={status.HTTP_404_NOT_FOUND: {"model": ErrorTarifaResponse}},
    dependencies=[Depends(requiere_rol(Rol.ADMINISTRADOR))],
)
def consultar_tarifa(
    tarifa_id: UUID,
    db: Session = Depends(get_db),
) -> TarifaResponse:
    return obtener_tarifa_por_id(db=db, tarifa_id=tarifa_id)


@router.post(
    "/",
    response_model=TarifaResponse,
    status_code=status.HTTP_201_CREATED,
    responses=_TARIFA_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.ADMINISTRADOR))],
)
def administrar_tarifa(
    tarifa_data: TarifaCreate,
    db: Session = Depends(get_db),
) -> TarifaResponse:
    return crear_o_actualizar_tarifa(db=db, tarifa_data=tarifa_data)


@router.put(
    "/{tarifa_id}",
    response_model=TarifaResponse,
    responses=_TARIFA_ERROR_RESPONSES,
    dependencies=[Depends(requiere_rol(Rol.ADMINISTRADOR))],
)
def editar_tarifa(
    tarifa_id: UUID,
    tarifa_data: TarifaUpdate,
    db: Session = Depends(get_db),
) -> TarifaResponse:
    return actualizar_tarifa(db=db, tarifa_id=tarifa_id, tarifa_data=tarifa_data)


@router.delete(
    "/{tarifa_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        status.HTTP_404_NOT_FOUND: {"model": ErrorTarifaResponse},
        status.HTTP_409_CONFLICT: {"model": ErrorTarifaResponse},
    },
    dependencies=[Depends(requiere_rol(Rol.ADMINISTRADOR))],
)
def borrar_tarifa(
    tarifa_id: UUID,
    db: Session = Depends(get_db),
    clock: Clock = Depends(get_clock),
) -> Response:
    eliminar_tarifa(db=db, tarifa_id=tarifa_id, clock=clock)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
