from collections.abc import Iterator
from datetime import date, time
from decimal import Decimal
from io import BytesIO
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.modules.accesos.infrastructure.models import (
    Carril,
    EventoAcceso,
    Sede,
)
from app.modules.auth.infrastructure.seed import seed_users
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.tarifas.infrastructure.models import Tarifa


@pytest.fixture
def image_entry_client(db_session) -> Iterator[tuple[TestClient, str, dict[str, str]]]:
    seed_users(db_session)
    sede = Sede(
        nombre=f"Imagen-{uuid4()}",
        zona_horaria="America/Bogota",
        inicio_dia_operativo=time(6),
        cupos_carro=20,
        cupos_moto=10,
    )
    db_session.add(sede)
    db_session.flush()
    carril = Carril(sede_id=sede.id, sentido="ENTRADA")
    db_session.add(carril)
    carril_salida = Carril(sede_id=sede.id, sentido="SALIDA")
    db_session.add(carril_salida)
    tarifa = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("12000.00"),
        vigente_desde=date(2026, 1, 1),
    )
    db_session.add(tarifa)
    nocturna = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo="CARRO",
        franja="NOCTURNA",
        valor=Decimal("8000.00"),
        vigente_desde=date(2026, 1, 1),
    )
    db_session.add(nocturna)
    moto_diurna = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo="MOTO",
        franja="DIURNA",
        valor=Decimal("0.00"),
        vigente_desde=date(2026, 1, 1),
    )
    moto_nocturna = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo="MOTO",
        franja="NOCTURNA",
        valor=Decimal("0.00"),
        vigente_desde=date(2026, 1, 1),
    )
    db_session.add_all([moto_diurna, moto_nocturna])
    db_session.commit()

    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            login = client.post(
                "/auth/login",
                data={
                    "username": settings.seed_operador_username,
                    "password": settings.seed_operador_password,
                },
            )
            assert login.status_code == 200
            yield (
                client,
                str(carril.id),
                {"Authorization": f"Bearer {login.json()['access_token']}"},
            )
    finally:
        app.dependency_overrides.pop(get_db, None)


def _jpeg() -> BytesIO:
    return BytesIO(b"\xff\xd8\xffHU27-imagen-simulada")


def test_operator_lists_database_lanes_by_direction(
    image_entry_client,
) -> None:
    client, _, headers = image_entry_client
    response = client.get("/accesos/carriles", headers=headers)

    assert response.status_code == 200
    assert {carril["sentido"] for carril in response.json()} >= {
        "ENTRADA",
        "SALIDA",
    }


def test_image_entry_registers_plate_with_photo_url(
    image_entry_client,
) -> None:
    client, carril_id, headers = image_entry_client
    response = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC123_0.92.jpg", _jpeg(), "image/jpeg")},
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["placa"] == "ABC123"
    assert body["confianza_lpr"] == 0.92
    assert body["foto_url"].endswith(".jpg")


def test_image_entry_rejects_vehicle_already_inside_on_entry_lane(
    image_entry_client,
    db_session,
) -> None:
    client, carril_id, headers = image_entry_client
    carril_entrada = db_session.get(Carril, UUID(carril_id))
    assert carril_entrada is not None
    carril_salida = (
        db_session.query(Carril)
        .filter(
            Carril.sede_id == carril_entrada.sede_id,
            Carril.sentido == "SALIDA",
        )
        .one()
    )
    first = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC123_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert first.status_code == 201, first.text
    cobro_id = UUID(first.json()["cobro_id"])
    cobro_before = db_session.get(Cobro, cobro_id)
    assert cobro_before is not None
    cobro_snapshot = (
        cobro_before.valor,
        cobro_before.estado,
        cobro_before.dia_operativo,
        cobro_before.tarifa_id,
    )
    eventos_antes = db_session.query(EventoAcceso).count()

    second = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC123_0.92.jpg", _jpeg(), "image/jpeg")},
    )

    assert second.status_code == 409, second.text
    assert second.json()["detail"]["codigo"] == "PLACA_YA_DENTRO"
    assert (
        db_session.query(EventoAcceso)
        .filter(EventoAcceso.carril_id == carril_salida.id)
        .count()
        == 0
    )
    assert db_session.query(EventoAcceso).count() == eventos_antes
    cobro_after = db_session.get(Cobro, cobro_id)
    assert cobro_after is not None
    assert (
        cobro_after.valor,
        cobro_after.estado,
        cobro_after.dia_operativo,
        cobro_after.tarifa_id,
    ) == cobro_snapshot


def test_image_entry_low_confidence_requires_manual(
    image_entry_client,
) -> None:
    client, carril_id, headers = image_entry_client
    response = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC123_0.40.jpg", _jpeg(), "image/jpeg")},
    )

    assert response.status_code == 422
    assert response.json()["detail"]["codigo"] == "CONFIANZA_LPR_INSUFICIENTE"


def test_image_entry_rejects_invalid_name_without_record(
    image_entry_client,
) -> None:
    client, carril_id, headers = image_entry_client
    response = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("sin-formato.jpg", _jpeg(), "image/jpeg")},
    )

    assert response.status_code == 422


def test_image_entry_rejects_invalid_plate(
    image_entry_client,
) -> None:
    client, carril_id, headers = image_entry_client
    response = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("AB1234_0.92.jpg", _jpeg(), "image/jpeg")},
    )

    assert response.status_code == 422


def test_image_entry_rejects_non_image(
    image_entry_client,
) -> None:
    client, carril_id, headers = image_entry_client
    response = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC123_0.92.jpg", BytesIO(b"texto"), "text/plain")},
    )

    assert response.status_code == 422


def test_image_entry_rejects_oversized_image(
    image_entry_client,
) -> None:
    client, carril_id, headers = image_entry_client
    response = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={
            "imagen": (
                "ABC123_0.92.jpg",
                BytesIO(b"\xff\xd8\xff" + b"x" * (settings.lpr_image_max_bytes + 1)),
                "image/jpeg",
            )
        },
    )

    assert response.status_code == 413


def test_unpaid_car_exit_endpoint_rejects_pending_charge(
    image_entry_client,
    db_session,
) -> None:
    client, carril_id, headers = image_entry_client
    first = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC123_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert first.status_code == 201, first.text
    assert first.json()["tipo_movimiento"] == "ENTRADA"
    assert first.json()["cobro_creado"] is True

    carril_entrada = db_session.get(Carril, UUID(carril_id))
    assert carril_entrada is not None
    carril_salida = (
        db_session.query(Carril)
        .filter(
            Carril.sede_id == carril_entrada.sede_id,
            Carril.sentido == "SALIDA",
        )
        .one()
    )
    exit_response = client.post(
        "/accesos/salida",
        headers=headers,
        json={"placa": "ABC123", "carril_id": str(carril_salida.id)},
    )
    assert exit_response.status_code == 200, exit_response.text
    body = exit_response.json()
    assert body["barrera_abre"] is False
    assert body["cobro_id"] == first.json()["cobro_id"]
    assert "deuda pendiente" in body["motivo"]


def test_image_entry_rejects_inside_vehicle_and_exit_endpoint_allows_reentry(
    image_entry_client,
    db_session,
) -> None:
    client, carril_id, headers = image_entry_client
    first = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC12D_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert first.status_code == 201, first.text
    assert first.json()["tipo_movimiento"] == "ENTRADA"

    carril_entrada = db_session.get(Carril, UUID(carril_id))
    assert carril_entrada is not None
    carril_salida = (
        db_session.query(Carril)
        .filter(
            Carril.sede_id == carril_entrada.sede_id,
            Carril.sentido == "SALIDA",
        )
        .one()
    )
    second = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC12D_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert second.status_code == 409, second.text
    assert second.json()["detail"]["codigo"] == "PLACA_YA_DENTRO"

    exit_response = client.post(
        "/accesos/salida",
        headers=headers,
        json={"placa": "ABC12D", "carril_id": str(carril_salida.id)},
    )
    assert exit_response.status_code == 200, exit_response.text
    assert exit_response.json()["barrera_abre"] is True
    assert exit_response.json()["carril_id"] == str(carril_salida.id)

    third = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ABC12D_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert third.status_code == 201, third.text
    assert third.json()["tipo_movimiento"] == "ENTRADA"

    activos = client.get("/accesos/vehiculos-activos", headers=headers)
    assert activos.status_code == 200
    assert any(item["placa"] == "ABC12D" for item in activos.json())


def test_active_vehicles_and_image_entry_rejects_after_prior_orphan_exit(
    image_entry_client,
    db_session,
) -> None:
    from datetime import UTC, datetime, timedelta

    from app.modules.accesos.infrastructure.models import EventoAcceso, Vehiculo

    client, carril_id, headers = image_entry_client
    carril_entrada = db_session.get(Carril, carril_id)
    carril_salida = (
        db_session.query(Carril)
        .filter(Carril.sede_id == carril_entrada.sede_id, Carril.sentido == "SALIDA")
        .first()
    )
    db_session.add(Vehiculo(placa="ORP123", tipo="CARRO"))
    db_session.flush()
    db_session.add(
        EventoAcceso(
            id=uuid4(),
            placa="ORP123",
            carril_id=carril_salida.id,
            ocurrido_en=datetime.now(UTC) - timedelta(hours=1),
            confianza_lpr=1.0,
            lectura_manual=False,
        )
    )
    db_session.commit()

    entry = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ORP123_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert entry.status_code == 201, entry.text
    assert entry.json()["tipo_movimiento"] == "ENTRADA"
    code = entry.json()["codigo_referencia"]
    assert code is not None

    activos = client.get("/accesos/vehiculos-activos", headers=headers)
    assert activos.status_code == 200
    encontrado = next(
        (item for item in activos.json() if item["placa"] == "ORP123"),
        None,
    )
    assert encontrado is not None
    assert encontrado["codigo_referencia"] == code

    exit_event_count = (
        db_session.query(EventoAcceso)
        .filter(EventoAcceso.carril_id == carril_salida.id)
        .count()
    )
    duplicate_entry = client.post(
        "/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_id},
        files={"imagen": ("ORP123_0.92.jpg", _jpeg(), "image/jpeg")},
    )
    assert duplicate_entry.status_code == 409, duplicate_entry.text
    assert duplicate_entry.json()["detail"]["codigo"] == "PLACA_YA_DENTRO"
    assert (
        db_session.query(EventoAcceso)
        .filter(EventoAcceso.carril_id == carril_salida.id)
        .count()
        == exit_event_count
    )
