from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth.api.dependencies import requiere_rol
from app.modules.auth.domain.entities import Rol
from app.modules.consultas.application.schemas import (
    CobroConsultaResponse,
    EventoConsultaResponse,
    IngresoDiarioResponse,
    PaginaCobrosResponse,
    PaginaEventosResponse,
    ResumenIngresosDiariosResponse,
)
from app.modules.consultas.application.services import (
    EstadoCobro,
    consultar_cobros,
    consultar_eventos,
    consultar_ingresos_por_dia,
    eliminar_cobro_con_dependencias,
    eliminar_evento_acceso,
    reiniciar_registros_placa,
    total_paginas,
)

router = APIRouter(
    prefix="/consultas",
    tags=["Consultas"],
    dependencies=[Depends(requiere_rol(Rol.ADMINISTRADOR))],
)
PlacaFilter = Annotated[str | None, Query(max_length=16)]
PageNumber = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]


def _validar_rango(desde: date | None, hasta: date | None) -> None:
    if desde is not None and hasta is not None and desde > hasta:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La fecha 'desde' no puede ser posterior a 'hasta'.",
        )


@router.get("/eventos", response_model=PaginaEventosResponse)
def consultar_eventos_acceso(
    placa: PlacaFilter = None,
    desde: date | None = None,
    hasta: date | None = None,
    page: PageNumber = 1,
    page_size: PageSize = 20,
    db: Session = Depends(get_db),
) -> PaginaEventosResponse:
    _validar_rango(desde, hasta)
    items, total = consultar_eventos(
        db,
        placa=placa,
        desde=desde,
        hasta=hasta,
        page=page,
        page_size=page_size,
    )
    return PaginaEventosResponse(
        items=[EventoConsultaResponse.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_paginas(total, page_size),
    )


@router.get("/cobros", response_model=PaginaCobrosResponse)
def consultar_cobros_parqueadero(
    placa: PlacaFilter = None,
    desde: date | None = None,
    hasta: date | None = None,
    estado: EstadoCobro | None = None,
    page: PageNumber = 1,
    page_size: PageSize = 20,
    db: Session = Depends(get_db),
) -> PaginaCobrosResponse:
    _validar_rango(desde, hasta)
    items, total = consultar_cobros(
        db,
        placa=placa,
        desde=desde,
        hasta=hasta,
        estado=estado,
        page=page,
        page_size=page_size,
    )
    return PaginaCobrosResponse(
        items=[CobroConsultaResponse.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_paginas(total, page_size),
    )


@router.get("/ingresos-diarios", response_model=ResumenIngresosDiariosResponse)
def consultar_recaudo_diario(
    desde: date | None = None,
    hasta: date | None = None,
    db: Session = Depends(get_db),
) -> ResumenIngresosDiariosResponse:
    _validar_rango(desde, hasta)
    items, total_acumulado, total_pagos = consultar_ingresos_por_dia(
        db,
        desde=desde,
        hasta=hasta,
    )
    return ResumenIngresosDiariosResponse(
        items=[IngresoDiarioResponse(**item) for item in items],
        total_acumulado=total_acumulado,
        total_pagos=total_pagos,
    )


@router.delete(
    "/eventos/{evento_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Eliminar un evento de acceso",
)
def eliminar_evento_consulta(
    evento_id: UUID,
    db: Session = Depends(get_db),
) -> Response:
    eliminar_evento_acceso(db, evento_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/cobros/{cobro_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Eliminar un cobro y sus pagos/pases asociados",
)
def eliminar_cobro_consulta(
    cobro_id: UUID,
    db: Session = Depends(get_db),
) -> Response:
    eliminar_cobro_con_dependencias(db, cobro_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/vehiculos/{placa}",
    status_code=status.HTTP_200_OK,
    summary="Reiniciar historial operativo completo de una placa",
)
def reiniciar_placa_consulta(
    placa: str,
    db: Session = Depends(get_db),
) -> dict[str, int | str]:
    return reiniciar_registros_placa(db, placa)
