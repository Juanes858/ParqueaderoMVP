from collections.abc import Iterator
from datetime import UTC, date, datetime, time
from decimal import Decimal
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
from app.modules.cobros.infrastructure.models import Cobro
from app.modules.tarifas.infrastructure.models import Tarifa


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


def _token(client: TestClient, *, administrator: bool) -> str:
    if administrator:
        username = settings.seed_admin_username
        password = settings.seed_admin_password
    else:
        username = settings.seed_operador_username
        password = settings.seed_operador_password
    response = client.post(
        "/auth/login",
        data={"username": username, "password": password},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def _new_sede(name: str = "Administración") -> Sede:
    return Sede(
        nombre=f"{name}-{uuid4()}",
        zona_horaria="America/Bogota",
        inicio_dia_operativo=time(6),
        cupos_carro=20,
        cupos_moto=10,
    )


def _add_tarifa(
    db_session: Session,
    *,
    sede: Sede,
    tipo_vehiculo: str,
    franja: str,
    valor: Decimal,
    vigente_desde: date,
    vigente_hasta: date | None = None,
) -> Tarifa:
    tarifa = Tarifa(
        sede_id=sede.id,
        tipo_vehiculo=tipo_vehiculo,
        franja=franja,
        valor=valor,
        vigente_desde=vigente_desde,
        vigente_hasta=vigente_hasta,
    )
    db_session.add(tarifa)
    db_session.flush()
    return tarifa


def test_admin_tariff_list_filters_and_keeps_version_history(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    antigua = _add_tarifa(
        db_session,
        sede=sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("15000"),
        vigente_desde=date(2026, 3, 1),
        vigente_hasta=date(2026, 3, 9),
    )
    actual = _add_tarifa(
        db_session,
        sede=sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("16000"),
        vigente_desde=date(2026, 3, 10),
    )
    _add_tarifa(
        db_session,
        sede=sede,
        tipo_vehiculo="CARRO",
        franja="NOCTURNA",
        valor=Decimal("9000"),
        vigente_desde=date(2026, 3, 1),
    )
    token = _token(client, administrator=True)

    response = client.get(
        "/tarifas/",
        params={
            "sede_id": str(sede.id),
            "tipo_vehiculo": "CARRO",
            "franja": "DIURNA",
        },
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [
        str(actual.id),
        str(antigua.id),
    ]
    assert response.json()[0]["vigente_hasta"] is None
    assert response.json()[1]["vigente_hasta"] == "2026-03-09"


def test_admin_tariff_create_applies_rn02_and_versions_rn07(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}
    payload = {
        "sede_id": str(sede.id),
        "tipo_vehiculo": "CARRO",
        "franja": "DIURNA",
        "valor": "12000",
        "vigente_desde": "2026-03-10",
    }

    day_rate = client.post("/tarifas/", json=payload, headers=headers)
    assert day_rate.status_code == 201

    invalid_night_rate = client.post(
        "/tarifas/",
        json={
            **payload,
            "franja": "NOCTURNA",
            "valor": "12000",
        },
        headers=headers,
    )
    assert invalid_night_rate.status_code == 400
    assert "RN-02" in invalid_night_rate.json()["detail"]

    night_rate = client.post(
        "/tarifas/",
        json={
            **payload,
            "franja": "NOCTURNA",
            "valor": "10000",
        },
        headers=headers,
    )
    assert night_rate.status_code == 201

    revised_night_rate = client.post(
        "/tarifas/",
        json={
            **payload,
            "franja": "NOCTURNA",
            "valor": "9000",
            "vigente_desde": "2026-03-11",
        },
        headers=headers,
    )
    assert revised_night_rate.status_code == 201
    previous_id = night_rate.json()["id"]
    previous = db_session.get(Tarifa, previous_id)
    assert previous is not None
    assert previous.vigente_hasta == date(2026, 3, 10)


def test_admin_can_list_and_update_site_capacities(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}

    sedes = client.get("/sedes/", headers=headers)
    assert sedes.status_code == 200
    assert any(item["id"] == str(sede.id) for item in sedes.json())

    current = client.get(f"/sedes/{sede.id}/cupos", headers=headers)
    assert current.status_code == 200
    assert current.json()["cupos_carro"] == 20

    updated = client.put(
        f"/sedes/{sede.id}/cupos",
        json={"cupos_carro": 35, "cupos_moto": 15},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["cupos_carro"] == 35
    assert updated.json()["cupos_moto"] == 15
    assert sede.cupos_carro == 35
    assert sede.cupos_moto == 15


def test_capacity_update_rejects_negative_values_and_unknown_site(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}

    negative = client.put(
        f"/sedes/{sede.id}/cupos",
        json={"cupos_carro": -1, "cupos_moto": 0},
        headers=headers,
    )
    assert negative.status_code == 422

    missing = client.get(f"/sedes/{uuid4()}/cupos", headers=headers)
    assert missing.status_code == 404


def test_access_event_consultation_normalizes_plate_filters_dates_and_paginates(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    carril = Carril(sede_id=sede.id, sentido="ENTRADA")
    db_session.add_all(
        [
            carril,
            Vehiculo(placa="ABC123", tipo="CARRO"),
            Vehiculo(placa="DEF456", tipo="CARRO"),
        ]
    )
    db_session.flush()
    first_event = EventoAcceso(
        id=uuid4(),
        placa="ABC123",
        carril_id=carril.id,
        ocurrido_en=datetime(2026, 3, 10, 14, 0, tzinfo=UTC),
        confianza_lpr=0.99,
        lectura_manual=False,
    )
    second_event = EventoAcceso(
        id=uuid4(),
        placa="ABC123",
        carril_id=carril.id,
        ocurrido_en=datetime(2026, 3, 10, 15, 0, tzinfo=UTC),
        confianza_lpr=0.95,
        lectura_manual=True,
    )
    db_session.add_all([first_event, second_event])
    db_session.flush()
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}
    params = {
        "placa": "abc123",
        "desde": "2026-03-10",
        "hasta": "2026-03-10",
        "page_size": 1,
    }

    first_page = client.get(
        "/consultas/eventos",
        params={**params, "page": 1},
        headers=headers,
    )
    second_page = client.get(
        "/consultas/eventos",
        params={**params, "page": 2},
        headers=headers,
    )

    assert first_page.status_code == 200
    assert first_page.json()["total"] == 2
    assert first_page.json()["total_pages"] == 2
    assert len(first_page.json()["items"]) == 1
    assert len(second_page.json()["items"]) == 1
    assert first_page.json()["items"][0]["id"] != second_page.json()["items"][0]["id"]


def test_charge_consultation_filters_plate_dates_and_state(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    db_session.add_all(
        [
            Vehiculo(placa="ABC123", tipo="CARRO"),
            Vehiculo(placa="DEF456", tipo="CARRO"),
        ]
    )
    tarifa = _add_tarifa(
        db_session,
        sede=sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("12000"),
        vigente_desde=date(2026, 1, 1),
    )
    db_session.add_all(
        [
            Cobro(
                placa="ABC123",
                sede_id=sede.id,
                dia_operativo=date(2026, 3, 10),
                tarifa_id=tarifa.id,
                valor=Decimal("12000"),
                estado="PENDIENTE",
            ),
            Cobro(
                placa="ABC123",
                sede_id=sede.id,
                dia_operativo=date(2026, 3, 11),
                tarifa_id=tarifa.id,
                valor=Decimal("12000"),
                estado="PAGADO",
            ),
            Cobro(
                placa="DEF456",
                sede_id=sede.id,
                dia_operativo=date(2026, 3, 10),
                tarifa_id=tarifa.id,
                valor=Decimal("12000"),
                estado="PENDIENTE",
            ),
        ]
    )
    db_session.flush()
    token = _token(client, administrator=True)

    response = client.get(
        "/consultas/cobros",
        params={
            "placa": "abc123",
            "desde": "2026-03-10",
            "hasta": "2026-03-10",
            "estado": "PENDIENTE",
        },
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["placa"] == "ABC123"
    assert response.json()["items"][0]["estado"] == "PENDIENTE"


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("get", "/tarifas/", None),
        ("get", "/sedes/", None),
        ("get", f"/sedes/{uuid4()}/cupos", None),
        ("put", f"/sedes/{uuid4()}/cupos", {"cupos_carro": 1, "cupos_moto": 1}),
        ("get", "/consultas/eventos", None),
        ("get", "/consultas/cobros", None),
    ],
)
def test_admin_routes_require_authentication_and_admin_role(
    client: TestClient,
    method: str,
    path: str,
    payload: dict[str, int] | None,
) -> None:
    request = getattr(client, method)
    unauthenticated = request(path, json=payload) if payload else request(path)
    assert unauthenticated.status_code == 401

    operator_token = _token(client, administrator=False)
    operator_response = (
        request(
            path,
            json=payload,
            headers={"Authorization": f"Bearer {operator_token}"},
        )
        if payload
        else request(
            path,
            headers={"Authorization": f"Bearer {operator_token}"},
        )
    )
    assert operator_response.status_code == 403


def test_consultations_reject_invalid_date_ranges_and_page_sizes(
    client: TestClient,
) -> None:
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}

    invalid_range = client.get(
        "/consultas/eventos",
        params={"desde": "2026-03-11", "hasta": "2026-03-10"},
        headers=headers,
    )
    assert invalid_range.status_code == 422

    invalid_page_size = client.get(
        "/consultas/cobros",
        params={"page_size": 101},
        headers=headers,
    )
    assert invalid_page_size.status_code == 422


def test_admin_tariff_full_crud_edit_and_delete(
    client: TestClient,
    db_session: Session,
) -> None:
    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}

    created = client.post(
        "/tarifas/",
        json={
            "sede_id": str(sede.id),
            "nombre": "Carro Hora Base",
            "tipo_vehiculo": "CARRO",
            "franja": "DIURNA",
            "valor": "12000",
            "tiempo_gracia_min": 15,
            "activa": True,
            "vigente_desde": "2026-03-10",
        },
        headers=headers,
    )
    assert created.status_code == 201
    tarifa_id = created.json()["id"]
    assert created.json()["nombre"] == "Carro Hora Base"
    assert created.json()["tiempo_gracia_min"] == 15

    updated = client.put(
        f"/tarifas/{tarifa_id}",
        json={
            "sede_id": str(sede.id),
            "nombre": "Carro Hora Editada",
            "tipo_vehiculo": "CARRO",
            "franja": "DIURNA",
            "valor": "13500",
            "tiempo_gracia_min": 10,
            "activa": False,
            "vigente_desde": "2026-03-10",
        },
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["nombre"] == "Carro Hora Editada"
    assert updated.json()["activa"] is False

    deleted = client.delete(f"/tarifas/{tarifa_id}", headers=headers)
    assert deleted.status_code == 204
    assert db_session.get(Tarifa, tarifa_id) is None

    invalida = client.post(
        "/tarifas/",
        json={
            "sede_id": str(sede.id),
            "nombre": "Tarifa Cero",
            "tipo_vehiculo": "CARRO",
            "franja": "DIURNA",
            "valor": "0",
            "tiempo_gracia_min": 0,
            "activa": True,
            "vigente_desde": "2026-03-10",
        },
        headers=headers,
    )
    assert invalida.status_code == 422


def test_admin_daily_revenue_summary_aggregates_payments_by_day(
    client: TestClient,
    db_session: Session,
) -> None:
    from app.modules.pagos.infrastructure.models import Pago

    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    db_session.add(Vehiculo(placa="REV123", tipo="CARRO"))
    tarifa = _add_tarifa(
        db_session,
        sede=sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("15000"),
        vigente_desde=date(2026, 1, 1),
    )
    cobro_1 = Cobro(
        placa="REV123",
        sede_id=sede.id,
        dia_operativo=date(2026, 3, 10),
        tarifa_id=tarifa.id,
        valor=Decimal("15000"),
        estado="PAGADO",
    )
    cobro_2 = Cobro(
        placa="REV123",
        sede_id=sede.id,
        dia_operativo=date(2026, 3, 11),
        tarifa_id=tarifa.id,
        valor=Decimal("20000"),
        estado="PAGADO",
    )
    db_session.add_all([cobro_1, cobro_2])
    db_session.flush()
    db_session.add_all(
        [
            Pago(
                cobro_id=cobro_1.id,
                medio="EFECTIVO",
                valor=Decimal("15000"),
                referencia_pasarela="PAY-1001",
                pagado_en=datetime(2026, 3, 10, 15, 0, tzinfo=UTC),
            ),
            Pago(
                cobro_id=cobro_2.id,
                medio="EFECTIVO",
                valor=Decimal("20000"),
                referencia_pasarela="PAY-1002",
                pagado_en=datetime(2026, 3, 11, 16, 0, tzinfo=UTC),
            ),
        ]
    )
    db_session.flush()
    token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {token}"}

    response = client.get(
        "/consultas/ingresos-diarios",
        params={"desde": "2026-03-10", "hasta": "2026-03-11"},
        headers=headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total_pagos"] == 2
    assert Decimal(body["total_acumulado"]) == Decimal("35000.00")
    assert len(body["items"]) == 2
    assert body["items"][0]["dia"] == "2026-03-11"
    assert Decimal(body["items"][0]["total_ingresado"]) == Decimal("20000.00")


def test_admin_can_delete_consultation_records_and_reset_plate(
    client: TestClient,
    db_session: Session,
) -> None:
    from app.modules.pagos.infrastructure.models import Pago
    from app.modules.pases.infrastructure.models import Pase

    sede = _new_sede()
    db_session.add(sede)
    db_session.flush()
    carril = Carril(sede_id=sede.id, sentido="ENTRADA")
    db_session.add(carril)
    db_session.add(Vehiculo(placa="RST123", tipo="CARRO"))
    db_session.flush()
    tarifa = _add_tarifa(
        db_session,
        sede=sede,
        tipo_vehiculo="CARRO",
        franja="DIURNA",
        valor=Decimal("12000"),
        vigente_desde=date(2026, 1, 1),
    )
    evento = EventoAcceso(
        id=uuid4(),
        placa="RST123",
        carril_id=carril.id,
        ocurrido_en=datetime(2026, 3, 10, 14, 0, tzinfo=UTC),
        confianza_lpr=0.99,
        lectura_manual=False,
    )
    cobro = Cobro(
        placa="RST123",
        sede_id=sede.id,
        dia_operativo=date(2026, 3, 10),
        tarifa_id=tarifa.id,
        valor=Decimal("12000"),
        estado="PAGADO",
    )
    db_session.add_all([evento, cobro])
    db_session.flush()
    pago = Pago(
        cobro_id=cobro.id,
        medio="EFECTIVO",
        valor=Decimal("12000"),
        referencia_pasarela="PAY-8888",
        pagado_en=datetime(2026, 3, 10, 15, 0, tzinfo=UTC),
    )
    pase = Pase(
        cobro_id=cobro.id,
        dia_operativo=date(2026, 3, 10),
        placa="RST123",
        sede_id=sede.id,
        vigente_desde=datetime(2026, 3, 10, 15, 0, tzinfo=UTC),
        vigente_hasta=datetime(2026, 3, 11, 6, 0, tzinfo=UTC),
    )
    db_session.add_all([pago, pase])
    db_session.flush()

    op_token = _token(client, administrator=False)
    forbidden = client.delete(
        "/consultas/vehiculos/RST123",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert forbidden.status_code == 403

    admin_token = _token(client, administrator=True)
    headers = {"Authorization": f"Bearer {admin_token}"}
    deleted = client.delete("/consultas/vehiculos/rst-123", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json()["placa"] == "RST123"
    assert deleted.json()["eventos_eliminados"] == 1
    assert deleted.json()["cobros_eliminados"] == 1
    assert deleted.json()["pases_eliminados"] == 1
    assert deleted.json()["pagos_eliminados"] == 1
    assert db_session.get(Vehiculo, "RST123") is None
