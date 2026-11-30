from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.modules.accesos.api.v1.carriles import router as carriles_router
from app.modules.accesos.api.v1.router import router as accesos_router
from app.modules.auth.api.router import router as auth_router
from app.modules.cobros.api.v1.router import router as cobros_router
from app.modules.configuracion.api.router import router as configuracion_router
from app.modules.consultas.api.v1.router import router as consultas_router
from app.modules.pagos.api.v1.router import router as pagos_router
from app.modules.sedes.api.v1.router import router as sedes_router
from app.modules.tarifas.api.v1.router import router as tarifas_router

API_V1_PREFIX = "/api/v1"

OPENAPI_TAGS = [
    {
        "name": "Autenticación",
        "description": "Inicio de sesión JWT OAuth2 y perfil del usuario autenticado.",
    },
    {
        "name": "Accesos",
        "description": (
            "Registro de ingresos (placa, simulado o imagen LPR), validación de "
            "salida, vehículos activos y tarifas vigentes para el operador."
        ),
    },
    {
        "name": "Carriles",
        "description": (
            "Listado de carriles disponibles y filtro por sentido (ENTRADA o SALIDA)."
        ),
    },
    {
        "name": "Pagos",
        "description": (
            "Validación de pago por código de referencia único, efectivo y "
            "cobros pendientes."
        ),
    },
    {
        "name": "Tarifas",
        "description": (
            "Administración CRUD de tarifas, vigencias y reglas RN-01, RN-02 y RN-07."
        ),
    },
    {
        "name": "Sedes",
        "description": "Consulta de sedes y actualización de cupos de carros y motos.",
    },
    {
        "name": "Configuración",
        "description": (
            "Parámetros operativos de franjas horarias y umbral de confianza LPR."
        ),
    },
    {
        "name": "Consultas",
        "description": (
            "Historial paginado de eventos, cobros, recaudo diario y limpieza."
        ),
    },
    {
        "name": "Auditoría",
        "description": "Trazabilidad y resumen consolidado de eventos y cobros.",
    },
    {
        "name": "Sistema",
        "description": "Disponibilidad y estado de salud del servicio.",
    },
]

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    openapi_tags=OPENAPI_TAGS,
)

# Middleware CORS antes de los routers; autenticación por Bearer JWT (sin cookies)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

# Rutas v1 documentadas en Swagger en orden de operación a administración
_V1_ROUTERS = (
    auth_router,
    accesos_router,
    carriles_router,
    pagos_router,
    tarifas_router,
    sedes_router,
    configuracion_router,
    consultas_router,
)

for _router in _V1_ROUTERS:
    app.include_router(_router, prefix=API_V1_PREFIX)

app.include_router(cobros_router)

# Compatibilidad con rutas sin prefijo /api/v1 ocultas en Swagger
for _router in _V1_ROUTERS:
    app.include_router(_router, include_in_schema=False)


@app.get(
    f"{API_V1_PREFIX}/health",
    tags=["Sistema"],
    summary="Verificar estado de la API",
)
def health_v1() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health", include_in_schema=False)
def health() -> dict[str, str]:
    return {"status": "ok"}
