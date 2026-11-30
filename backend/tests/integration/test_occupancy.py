from collections.abc import Iterator
from datetime import UTC, datetime, time, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.modules.accesos.infrastructure.models import (
    Carril,
    EventoAcceso,
    Sede,
    Vehiculo,
)
from app.modules.auth.infrastructure.seed import seed_users


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    seed_users(db_session)

    def override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def _operator_headers(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/login",
        data={
            "username": settings.seed_operador_username,
            "password": settings.seed_operador_password,
        },
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _new_sede(
    db_session: Session,
    *,
    cupos_carro: int = 20,
    cupos_moto: int = 10,
) -> tuple[Sede, Carril, Carril]:
    sede = Sede(
        nombre=f"Ocupacion-{uuid4()}",
        zona_horaria="America/Bogota",
        inicio_dia_operativo=time(6),
        cupos_carro=cupos_carro,
        cupos_moto=cupos_moto,
    )
    db_session.add(sede)
    db_session.flush()
    entrada = Carril(sede_id=sede.id, sentido="ENTRADA")
    salida = Carril(sede_id=sede.id, sentido="SALIDA")
    db_session.add_all([entrada, salida])
    db_session.flush()
    return sede, entrada, salida


def _registrar_evento(
    db_session: Session,
    *,
    placa: str,
    tipo_vehiculo: str,
    carril: Carril,
    ocurrido_en: datetime,
) -> None:
    if db_session.get(Vehiculo, placa) is None:
        db_session.add(Vehiculo(placa=placa, tipo=tipo_vehiculo))
        db_session.flush()
    db_session.add(
        EventoAcceso(
            id=uuid4(),
            placa=placa,
            carril_id=carril.id,
            ocurrido_en=ocurrido_en,
            confianza_lpr=0.99,
            lectura_manual=False,
        )
    )
    db_session.flush()


def _get_occupancy(
    client: TestClient,
    sede: Sede,
    headers: dict[str, str],
) -> dict:
    response = client.get(
        f"/api/v1/sedes/{sede.id}/ocupacion",
        headers=headers,
    )
    assert response.status_code == 200
    return response.json()


def test_operator_sees_capacity_with_no_vehicles_inside(
    client: TestClient,
    db_session: Session,
) -> None:
    sede, _, _ = _new_sede(db_session, cupos_carro=4, cupos_moto=3)

    occupancy = _get_occupancy(client, sede, _operator_headers(client))

    assert occupancy["carro"] == {
        "tipo_vehiculo": "CARRO",
        "capacidad": 4,
        "ocupados": 0,
        "libres": 4,
        "estado": "DISPONIBLE",
    }
    assert occupancy["moto"] == {
        "tipo_vehiculo": "MOTO",
        "capacidad": 3,
        "ocupados": 0,
        "libres": 3,
        "estado": "DISPONIBLE",
    }


def test_occupancy_counts_vehicles_inside_by_type(
    client: TestClient,
    db_session: Session,
) -> None:
    sede, entrada, _ = _new_sede(db_session)
    now = datetime.now(UTC)
    _registrar_evento(
        db_session,
        placa="OCC123",
        tipo_vehiculo="CARRO",
        carril=entrada,
        ocurrido_en=now,
    )
    _registrar_evento(
        db_session,
        placa="OCC12A",
        tipo_vehiculo="MOTO",
        carril=entrada,
        ocurrido_en=now + timedelta(seconds=1),
    )

    occupancy = _get_occupancy(client, sede, _operator_headers(client))

    assert occupancy["carro"]["ocupados"] == 1
    assert occupancy["carro"]["libres"] == 19
    assert occupancy["moto"]["ocupados"] == 1
    assert occupancy["moto"]["libres"] == 9


def test_exit_releases_occupancy(
    client: TestClient,
    db_session: Session,
) -> None:
    sede, entrada, salida = _new_sede(db_session, cupos_carro=1)
    now = datetime.now(UTC)
    _registrar_evento(
        db_session,
        placa="OUT123",
        tipo_vehiculo="CARRO",
        carril=entrada,
        ocurrido_en=now,
    )
    _registrar_evento(
        db_session,
        placa="OUT123",
        tipo_vehiculo="CARRO",
        carril=salida,
        ocurrido_en=now + timedelta(seconds=1),
    )

    occupancy = _get_occupancy(client, sede, _operator_headers(client))

    assert occupancy["carro"]["ocupados"] == 0
    assert occupancy["carro"]["libres"] == 1
    assert occupancy["carro"]["estado"] == "DISPONIBLE"


def test_full_capacity_reports_full_state(
    client: TestClient,
    db_session: Session,
) -> None:
    sede, entrada, _ = _new_sede(db_session, cupos_carro=1)
    _registrar_evento(
        db_session,
        placa="FUL123",
        tipo_vehiculo="CARRO",
        carril=entrada,
        ocurrido_en=datetime.now(UTC),
    )

    occupancy = _get_occupancy(client, sede, _operator_headers(client))

    assert occupancy["carro"]["ocupados"] == 1
    assert occupancy["carro"]["libres"] == 0
    assert occupancy["carro"]["estado"] == "LLENO"


def test_vehicle_entered_yesterday_is_still_counted_today(
    client: TestClient,
    db_session: Session,
) -> None:
    sede, entrada, _ = _new_sede(db_session)
    yesterday = datetime.now(UTC) - timedelta(days=1)
    _registrar_evento(
        db_session,
        placa="STY123",
        tipo_vehiculo="CARRO",
        carril=entrada,
        ocurrido_en=yesterday,
    )

    occupancy = _get_occupancy(client, sede, _operator_headers(client))

    assert occupancy["carro"]["ocupados"] == 1
    assert occupancy["carro"]["libres"] == 19
