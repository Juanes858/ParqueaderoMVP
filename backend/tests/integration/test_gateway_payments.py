from collections.abc import Callable, Iterator
from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.clock import FixedClock, get_clock
from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.modules.accesos.infrastructure.models import Carril, Sede, Vehiculo
from app.modules.auth.infrastructure.seed import seed_users
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.pagos.infrastructure.models import Pago
from app.modules.pases.infrastructure.models import Pase
from app.modules.tarifas.infrastructure.models import Tarifa

LOCAL_ZONE = ZoneInfo("America/Bogota")


@pytest.fixture
def gateway_client(
    db_session: Session,
) -> Iterator[tuple[TestClient, dict[str, str], Callable[[datetime], None]]]:
    seed_users(db_session)
    clock = {"value": FixedClock(datetime(2026, 3, 10, 10, tzinfo=LOCAL_ZONE))}

    def override_get_db() -> Iterator[Session]:
        yield db_session

    def set_time(instant: datetime) -> None:
        clock["value"] = FixedClock(instant)

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_clock] = lambda: clock["value"]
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
                {"Authorization": f"Bearer {login.json()['access_token']}"},
                set_time,
            )
    finally:
        app.dependency_overrides.pop(get_clock, None)
        app.dependency_overrides.pop(get_db, None)


def _new_charge(
    session: Session,
    *,
    plate: str = "PAS123",
    state: str = "PENDIENTE",
) -> Cobro:
    sede = Sede(
        nombre=f"Pasarela-{uuid4()}",
        zona_horaria="America/Bogota",
        inicio_dia_operativo=time(6),
        cupos_carro=20,
        cupos_moto=10,
    )
    session.add(sede)
    session.flush()
    session.add_all(
        [
            Carril(sede_id=sede.id, sentido="ENTRADA"),
            Carril(sede_id=sede.id, sentido="SALIDA"),
            Vehiculo(placa=plate, tipo="CARRO"),
        ]
    )
    tariff = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("12000.00"),
        vigente_desde=date(2026, 1, 1),
    )
    session.add(tariff)
    session.flush()
    charge = Cobro(
        placa=plate,
        sede_id=sede.id,
        dia_operativo=date(2026, 3, 10),
        tarifa_id=tariff.id,
        valor=tariff.valor,
        estado=state,
    )
    session.add(charge)
    session.commit()
    return charge


def test_create_gateway_intent_for_pending_charge_returns_unique_reference(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="PENDIENTE")

    resp1 = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "TARJETA"},
    )
    resp2 = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "TARJETA"},
    )

    assert resp1.status_code == 201, resp1.text
    assert resp2.status_code == 201, resp2.text
    body1 = resp1.json()
    body2 = resp2.json()
    assert body1["referencia_pasarela"].startswith("PAS-")
    assert body2["referencia_pasarela"].startswith("PAS-")
    assert body1["referencia_pasarela"] != body2["referencia_pasarela"]
    assert body1["medio"] == "TARJETA"
    assert Decimal(str(body1["valor"])) == cobro.valor
    assert body1["estado"] == "PENDIENTE"

    db_session.expire_all()
    cobro_actual = db_session.get(Cobro, cobro.id)
    assert cobro_actual is not None
    assert cobro_actual.estado == "PENDIENTE"


def test_confirm_gateway_intent_marks_charge_paid_and_creates_payment_and_pass(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="PENDIENTE")

    intent_resp = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "TARJETA"},
    )
    assert intent_resp.status_code == 201, intent_resp.text
    referencia = intent_resp.json()["referencia_pasarela"]

    confirm_resp = client.post(
        "/api/v1/pagos/pasarela/confirmar",
        headers=headers,
        json={"referencia_pasarela": referencia},
    )

    assert confirm_resp.status_code == 200, confirm_resp.text
    body = confirm_resp.json()
    assert body["aprobado"] is True
    assert body["estado_intento"] == "CONFIRMADO"
    assert body["estado_cobro"] == "PAGADO"
    assert body["medio"] == "TARJETA"
    assert body["referencia_pasarela"] == referencia
    assert body["salida_habilitada"] is True

    db_session.expire_all()
    cobro_actual = db_session.get(Cobro, cobro.id)
    pago = db_session.get(Pago, UUID(body["pago_id"]))
    pase = db_session.get(Pase, UUID(body["pase_id"]))
    assert cobro_actual is not None and cobro_actual.estado == "PAGADO"
    assert pago is not None
    assert pago.medio == "TARJETA"
    assert pago.referencia_pasarela == referencia
    assert pago.valor == cobro.valor
    assert pase is not None
    assert pase.cobro_id == cobro.id
    assert pase.dia_operativo == date(2026, 3, 10)


def test_confirm_same_gateway_reference_twice_is_idempotent(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="PENDIENTE")

    intent_resp = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "PSE"},
    )
    assert intent_resp.status_code == 201, intent_resp.text
    referencia = intent_resp.json()["referencia_pasarela"]

    first = client.post(
        "/api/v1/pagos/pasarela/confirmar",
        headers=headers,
        json={"referencia_pasarela": referencia},
    )
    second = client.post(
        "/api/v1/pagos/pasarela/confirmar",
        headers=headers,
        json={"referencia_pasarela": referencia},
    )

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    first_body = first.json()
    second_body = second.json()
    assert second_body["pago_id"] == first_body["pago_id"]
    assert second_body["pase_id"] == first_body["pase_id"]
    assert second_body["referencia_pasarela"] == first_body["referencia_pasarela"]
    assert second_body["estado_cobro"] == "PAGADO"
    assert second_body["repetido"] is True

    assert db_session.query(Pago).filter(Pago.cobro_id == cobro.id).count() == 1
    assert db_session.query(Pase).filter(Pase.cobro_id == cobro.id).count() == 1


def test_create_gateway_intent_for_paid_charge_returns_409(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="PAGADO")
    intentos_antes = db_session.execute(
        text("SELECT COUNT(*) FROM intento_pago WHERE cobro_id = :cobro_id"),
        {"cobro_id": cobro.id},
    ).scalar_one()

    response = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "NEQUI"},
    )

    assert response.status_code == 409, response.text
    intentos_despues = db_session.execute(
        text("SELECT COUNT(*) FROM intento_pago WHERE cobro_id = :cobro_id"),
        {"cobro_id": cobro.id},
    ).scalar_one()
    assert intentos_despues == intentos_antes


def test_create_gateway_intent_for_annulled_charge_returns_409(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="ANULADO")

    response = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "TARJETA"},
    )

    assert response.status_code == 409, response.text
    assert db_session.query(Pago).filter(Pago.cobro_id == cobro.id).count() == 0
    assert db_session.query(Pase).filter(Pase.cobro_id == cobro.id).count() == 0


def test_confirm_unknown_gateway_reference_returns_404(
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client

    response = client.post(
        "/api/v1/pagos/pasarela/confirmar",
        headers=headers,
        json={"referencia_pasarela": "PAS-NOEXISTE99"},
    )

    assert response.status_code == 404, response.text
    assert response.json()["detail"]["codigo"] == "INTENTO_NO_ENCONTRADO"


def test_create_gateway_intent_rejects_cash_medium_with_422(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="PENDIENTE")

    response = client.post(
        "/api/v1/pagos/pasarela/intencion",
        headers=headers,
        json={"cobro_id": str(cobro.id), "medio": "EFECTIVO"},
    )

    assert response.status_code == 422, response.text


def test_gateway_rejection_keeps_charge_pending_without_payment(
    db_session: Session,
    gateway_client: tuple[TestClient, dict[str, str], Callable[[datetime], None]],
) -> None:
    from app.modules.pagos.api.v1.router import get_pasarela_pago
    from app.modules.pagos.infrastructure.pasarela_simulada import SimuladorPasarela

    client, headers, _ = gateway_client
    cobro = _new_charge(db_session, state="PENDIENTE")

    app.dependency_overrides[get_pasarela_pago] = lambda: SimuladorPasarela(
        aprobar=False
    )
    try:
        intent_resp = client.post(
            "/api/v1/pagos/pasarela/intencion",
            headers=headers,
            json={"cobro_id": str(cobro.id), "medio": "PSE"},
        )
        assert intent_resp.status_code == 201, intent_resp.text
        referencia = intent_resp.json()["referencia_pasarela"]

        confirm_resp = client.post(
            "/api/v1/pagos/pasarela/confirmar",
            headers=headers,
            json={"referencia_pasarela": referencia},
        )
    finally:
        app.dependency_overrides.pop(get_pasarela_pago, None)

    assert confirm_resp.status_code == 200, confirm_resp.text
    body = confirm_resp.json()
    assert body["aprobado"] is False
    assert body["estado_intento"] == "RECHAZADO"
    assert body["estado_cobro"] == "PENDIENTE"
    assert body["pago_id"] is None
    assert body["pase_id"] is None

    db_session.expire_all()
    cobro_actual = db_session.get(Cobro, cobro.id)
    assert cobro_actual is not None and cobro_actual.estado == "PENDIENTE"
    assert db_session.query(Pago).filter(Pago.cobro_id == cobro.id).count() == 0
    assert db_session.query(Pase).filter(Pase.cobro_id == cobro.id).count() == 0
