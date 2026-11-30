from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.accesos.application.services import (
    contar_vehiculos_dentro_por_tipo,
)
from app.modules.auth.api.dependencies import requiere_rol
from app.modules.auth.domain.entities import Rol
from app.modules.sedes.application.schemas import (
    CuposUpdate,
    OcupacionSedeResponse,
    OcupacionTipoResponse,
    SedeResponse,
)
from app.modules.sedes.application.services import (
    actualizar_cupos,
    listar_sedes,
    obtener_sede,
)

router = APIRouter(prefix="/sedes", tags=["Sedes"])
admin_dependency = Depends(requiere_rol(Rol.ADMINISTRADOR))
operator_or_admin_dependency = Depends(
    requiere_rol(Rol.OPERADOR, Rol.ADMINISTRADOR)
)


@router.get(
    "/",
    response_model=list[SedeResponse],
    dependencies=[admin_dependency],
)
def consultar_sedes(db: Session = Depends(get_db)) -> list[SedeResponse]:
    return [
        SedeResponse.model_validate(sede)
        for sede in listar_sedes(db)
    ]


@router.get(
    "/{sede_id}/cupos",
    response_model=SedeResponse,
    dependencies=[admin_dependency],
)
def consultar_cupos(sede_id: UUID, db: Session = Depends(get_db)) -> SedeResponse:
    sede = obtener_sede(db, sede_id)
    if sede is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La sede especificada no existe.",
        )
    return SedeResponse.model_validate(sede)


@router.get(
    "/{sede_id}/ocupacion",
    response_model=OcupacionSedeResponse,
    dependencies=[operator_or_admin_dependency],
    summary="Consultar ocupación actual por tipo de vehículo",
    description=(
        "Devuelve capacidad, ocupación física y cupos libres de una sede. "
        "La ocupación cuenta vehículos que siguen dentro de la sede según su "
        "último evento de entrada/salida, independientemente del día operativo. "
        "Cualquier operador autenticado puede consultar cualquier sede."
    ),
)
def consultar_ocupacion(
    sede_id: UUID,
    db: Session = Depends(get_db),
) -> OcupacionSedeResponse:
    sede = obtener_sede(db, sede_id)
    if sede is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La sede especificada no existe.",
        )

    def ocupacion_tipo(
        tipo_vehiculo: Literal["CARRO", "MOTO"],
        capacidad: int,
    ) -> OcupacionTipoResponse:
        ocupados = contar_vehiculos_dentro_por_tipo(
            db,
            sede.id,
            tipo_vehiculo,
        )
        libres = max(capacidad - ocupados, 0)
        return OcupacionTipoResponse(
            tipo_vehiculo=tipo_vehiculo,
            capacidad=capacidad,
            ocupados=ocupados,
            libres=libres,
            estado="LLENO" if libres == 0 else "DISPONIBLE",
        )

    return OcupacionSedeResponse(
        sede_id=sede.id,
        sede_nombre=sede.nombre,
        carro=ocupacion_tipo("CARRO", sede.cupos_carro),
        moto=ocupacion_tipo("MOTO", sede.cupos_moto),
    )


@router.put(
    "/{sede_id}/cupos",
    response_model=SedeResponse,
    dependencies=[admin_dependency],
)
def modificar_cupos(
    sede_id: UUID,
    cupos: CuposUpdate,
    db: Session = Depends(get_db),
) -> SedeResponse:
    sede = actualizar_cupos(
        db,
        sede_id=sede_id,
        cupos_carro=cupos.cupos_carro,
        cupos_moto=cupos.cupos_moto,
    )
    if sede is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="La sede especificada no existe.",
        )
    return SedeResponse.model_validate(sede)
