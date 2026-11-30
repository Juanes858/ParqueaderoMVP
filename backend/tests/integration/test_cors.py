from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import parse_cors_origins, settings
from app.core.database import get_db
from app.main import app
from app.modules.auth.infrastructure.seed import seed_users

VERCEL_ORIGIN = "https://parqueaderomvp-front.vercel.app"
UNAUTHORIZED_ORIGIN = "https://origen-no-autorizado.example.com"


@pytest.fixture
def cors_client(db_session: Session) -> Iterator[TestClient]:
    seed_users(db_session)

    def override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def test_health_allows_vercel_origin() -> None:
    with TestClient(app) as client:
        response = client.get("/health", headers={"Origin": VERCEL_ORIGIN})

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers.get("access-control-allow-origin") == VERCEL_ORIGIN


def test_login_allows_vercel_origin_and_keeps_jwt_flow(
    cors_client: TestClient,
) -> None:
    login = cors_client.post(
        "/api/v1/auth/login",
        headers={"Origin": VERCEL_ORIGIN},
        data={
            "username": settings.seed_admin_username,
            "password": settings.seed_admin_password,
        },
    )
    assert login.status_code == 200
    assert login.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
    token = login.json()["access_token"]

    me = cors_client.get(
        "/api/v1/auth/me",
        headers={
            "Origin": VERCEL_ORIGIN,
            "Authorization": f"Bearer {token}",
        },
    )
    assert me.status_code == 200
    assert me.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
    assert me.json()["rol"] == "ADMINISTRADOR"


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
def test_options_preflight_allows_methods_and_required_headers(
    method: str,
) -> None:
    with TestClient(app) as client:
        response = client.options(
            "/api/v1/auth/login",
            headers={
                "Origin": VERCEL_ORIGIN,
                "Access-Control-Request-Method": method,
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == VERCEL_ORIGIN
    assert response.headers.get("access-control-allow-credentials") is None

    allowed_methods = {
        item.strip().upper()
        for item in response.headers.get("access-control-allow-methods", "").split(",")
        if item.strip()
    }
    assert {"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"} <= allowed_methods

    allowed_headers = {
        item.strip().lower()
        for item in response.headers.get("access-control-allow-headers", "").split(",")
        if item.strip()
    }
    assert {"authorization", "content-type"} <= allowed_headers


def test_unauthorized_origin_does_not_receive_cors_headers(
    cors_client: TestClient,
) -> None:
    health = cors_client.get("/health", headers={"Origin": UNAUTHORIZED_ORIGIN})
    assert health.status_code == 200
    assert "access-control-allow-origin" not in health.headers

    preflight = cors_client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": UNAUTHORIZED_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization, Content-Type",
        },
    )
    assert preflight.status_code == 400
    assert "access-control-allow-origin" not in preflight.headers

    login = cors_client.post(
        "/api/v1/auth/login",
        headers={"Origin": UNAUTHORIZED_ORIGIN},
        data={
            "username": settings.seed_admin_username,
            "password": settings.seed_admin_password,
        },
    )
    assert login.status_code == 200
    assert "access-control-allow-origin" not in login.headers


def test_parse_cors_origins_supports_csv_json_and_rejects_wildcard() -> None:
    assert parse_cors_origins(
        "https://parqueaderomvp-front.vercel.app/, http://localhost:5173"
    ) == [
        "https://parqueaderomvp-front.vercel.app",
        "http://localhost:5173",
    ]
    assert parse_cors_origins('["https://parqueaderomvp-front.vercel.app"]') == [
        "https://parqueaderomvp-front.vercel.app"
    ]
    with pytest.raises(ValueError, match="comodín"):
        parse_cors_origins("*")
