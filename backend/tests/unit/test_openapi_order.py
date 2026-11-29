from fastapi.testclient import TestClient

from app.main import app


def test_openapi_expone_tags_ordenados_y_rutas_bajo_api_v1() -> None:
    client = TestClient(app)
    schema = client.get("/openapi.json").json()

    tag_names = [tag["name"] for tag in schema["tags"]]
    assert tag_names == [
        "Autenticación",
        "Accesos",
        "Carriles",
        "Pagos",
        "Tarifas",
        "Sedes",
        "Configuración",
        "Consultas",
        "Auditoría",
        "Sistema",
    ]

    paths = list(schema["paths"].keys())
    assert paths
    assert all(path.startswith("/api/v1/") for path in paths), paths
    assert "/api/v1/auth/login" in paths
    assert "/api/v1/health" in paths
    assert "/auth/login" not in paths
    assert "/health" not in paths

    oauth_flow = schema["components"]["securitySchemes"]["OAuth2PasswordBearer"][
        "flows"
    ]["password"]
    assert oauth_flow["tokenUrl"] == "/api/v1/auth/login"

    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/health").status_code == 200
