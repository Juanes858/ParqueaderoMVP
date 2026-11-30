import secrets

_ALFABETO_SIN_AMBIGUOS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generar_codigo_referencia_candidato() -> str:
    """Genera un código corto legible REF-XXXXXXXX sin dependencias externas."""
    sufijo = "".join(secrets.choice(_ALFABETO_SIN_AMBIGUOS) for _ in range(8))
    return f"REF-{sufijo}"
