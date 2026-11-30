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
from app.modules.accesos.infrastructure.models import Carril, EventoAcceso, Sede
from app.modules.auth.infrastructure.seed import seed_users
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.tarifas.infrastructure.models import Tarifa


@pytest.fixture
def image_exit_client(
    db_session,
    tmp_path,
    monkeypatch,
) -> Iterator[tuple[TestClient, str, str, dict[str, str]]]:
    monkeypatch.setattr(settings, "lpr_image_storage_path", str(tmp_path))
    seed_users(db_session)
    sede = Sede(
        nombre=f"SalidaImagen-{uuid4()}",
        zona_horaria="America/Bogota",
        inicio_dia_operativo=time(6),
        cupos_carro=20,
        cupos_moto=10,
    )
    db_session.add(sede)
    db_session.flush()
    carril_entrada = Carril(sede_id=sede.id, sentido="ENTRADA")
    carril_salida = Carril(sede_id=sede.id, sentido="SALIDA")
    db_session.add_all([carril_entrada, carril_salida])
    db_session.add_all(
        [
            Tarifa(
                sede_id=sede.id,
                tipo_vehiculo="CARRO",
                franja="DIURNA",
                valor=Decimal("12000.00"),
                vigente_desde=date(2026, 1, 1),
            ),
            Tarifa(
                sede_id=sede.id,
                tipo_vehiculo="CARRO",
                franja="NOCTURNA",
                valor=Decimal("8000.00"),
                vigente_desde=date(2026, 1, 1),
            ),
            Tarifa(
                sede_id=sede.id,
                tipo_vehiculo="MOTO",
                franja="DIURNA",
                valor=Decimal("0.00"),
                vigente_desde=date(2026, 1, 1),
            ),
            Tarifa(
                sede_id=sede.id,
                tipo_vehiculo="MOTO",
                franja="NOCTURNA",
                valor=Decimal("0.00"),
                vigente_desde=date(2026, 1, 1),
            ),
        ]
    )
    db_session.commit()

    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            login = client.post(
                "/api/v1/auth/login",
                data={
                    "username": settings.seed_operador_username,
                    "password": settings.seed_operador_password,
                },
            )
            assert login.status_code == 200
            yield (
                client,
                str(carril_entrada.id),
                str(carril_salida.id),
                {"Authorization": f"Bearer {login.json()['access_token']}"},
            )
    finally:
        app.dependency_overrides.pop(get_db, None)


def _jpeg() -> BytesIO:
    return BytesIO(b"\xff\xd8\xffHU27-imagen-salida")


def test_image_exit_with_paid_charge_opens_barrier_and_preserves_charge(
    image_exit_client,
    db_session,
) -> None:
    client, carril_entrada_id, carril_salida_id, headers = image_exit_client

    entry = client.post(
        "/api/v1/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_entrada_id},
        files={"imagen": ("ABC123_0.95.jpg", _jpeg(), "image/jpeg")},
    )
    assert entry.status_code == 201, entry.text
    cobro_id = UUID(entry.json()["cobro_id"])
    codigo_referencia = entry.json()["codigo_referencia"]

    payment = client.post(
        "/api/v1/pagos/validar",
        headers=headers,
        json={"codigo_referencia": codigo_referencia},
    )
    assert payment.status_code == 200, payment.text

    cobro_antes = db_session.get(Cobro, cobro_id)
    assert cobro_antes is not None
    cobro_snapshot = (
        cobro_antes.valor,
        cobro_antes.estado,
        cobro_antes.dia_operativo,
        cobro_antes.tarifa_id,
    )

    exit_resp = client.post(
        "/api/v1/accesos/salida/imagen",
        headers=headers,
        data={"carril_id": carril_salida_id},
        files={"imagen": ("ABC123_0.94.jpg", _jpeg(), "image/jpeg")},
    )

    assert exit_resp.status_code == 200, exit_resp.text
    body = exit_resp.json()
    assert body["barrera_abre"] is True
    assert body["placa"] == "ABC123"
    assert body["carril_id"] == carril_salida_id
    assert body["cobro_id"] == str(cobro_id)

    salidas = (
        db_session.query(EventoAcceso)
        .filter(
            EventoAcceso.placa == "ABC123",
            EventoAcceso.carril_id == UUID(carril_salida_id),
        )
        .all()
    )
    assert len(salidas) == 1
    assert salidas[0].foto_url is not None

    db_session.expire_all()
    cobro_despues = db_session.get(Cobro, cobro_id)
    assert cobro_despues is not None
    assert (
        cobro_despues.valor,
        cobro_despues.estado,
        cobro_despues.dia_operativo,
        cobro_despues.tarifa_id,
    ) == cobro_snapshot


def test_image_exit_with_pending_charge_blocks_barrier_and_deletes_photo(
    image_exit_client,
    db_session,
    tmp_path,
) -> None:
    client, carril_entrada_id, carril_salida_id, headers = image_exit_client

    entry = client.post(
        "/api/v1/accesos/entrada/imagen",
        headers=headers,
        data={"carril_id": carril_entrada_id},
        files={"imagen": ("PEN123_0.95.jpg", _jpeg(), "image/jpeg")},
    )
    assert entry.status_code == 201, entry.text
    archivos_antes = set(tmp_path.iterdir())

    exit_resp = client.post(
        "/api/v1/accesos/salida/imagen",
        headers=headers,
        data={"carril_id": carril_salida_id},
        files={"imagen": ("PEN123_0.93.jpg", _jpeg(), "image/jpeg")},
    )

    assert exit_resp.status_code == 200, exit_resp.text
    body = exit_resp.json()
    assert body["barrera_abre"] is False
    assert body["cobro_id"] == entry.json()["cobro_id"]
    assert body.get("foto_url") is None
    assert set(tmp_path.iterdir()) == archivos_antes
    assert (
        db_session.query(EventoAcceso)
        .filter(
            EventoAcceso.placa == "PEN123",
            EventoAcceso.carril_id == UUID(carril_salida_id),
        )
        .count()
        == 0
    )


def test_image_exit_plate_not_inside_matches_manual_exit_error(
    image_exit_client,
    tmp_path,
) -> None:
    client, _, carril_salida_id, headers = image_exit_client

    manual_error = client.post(
        "/api/v1/accesos/salida",
        headers=headers,
        json={"placa": "OUT999", "carril_id": carril_salida_id},
    )
    image_error = client.post(
        "/api/v1/accesos/salida/imagen",
        headers=headers,
        data={"carril_id": carril_salida_id},
        files={"imagen": ("OUT999_0.95.jpg", _jpeg(), "image/jpeg")},
    )

    assert image_error.status_code == manual_error.status_code
    assert image_error.status_code == 409
    assert image_error.json() == manual_error.json()
    assert list(tmp_path.iterdir()) == []


def test_image_exit_with_entry_lane_rejects_invalid_lane(
    image_exit_client,
    tmp_path,
) -> None:
    client, carril_entrada_id, _, headers = image_exit_client

    manual_error = client.post(
        "/api/v1/accesos/salida",
        headers=headers,
        json={"placa": "ABC123", "carril_id": carril_entrada_id},
    )
    image_error = client.post(
        "/api/v1/accesos/salida/imagen",
        headers=headers,
        data={"carril_id": carril_entrada_id},
        files={"imagen": ("ABC123_0.95.jpg", _jpeg(), "image/jpeg")},
    )

    assert image_error.status_code == manual_error.status_code
    assert image_error.status_code == 400
    assert image_error.json() == manual_error.json()
    assert image_error.json()["detail"]["codigo"] == "CARRIL_NO_ES_SALIDA"
    assert list(tmp_path.iterdir()) == []
