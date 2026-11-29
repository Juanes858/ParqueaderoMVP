import secrets

_ALFABETO_EXTENDIDO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generar_codigo_referencia_candidato(*, largo_extendido: bool = False) -> str:
    """Genera un código corto legible tipo PAY-8492 sin dependencias externas."""
    if not largo_extendido:
        return f"PAY-{secrets.randbelow(9000) + 1000}"
    sufijo = "".join(secrets.choice(_ALFABETO_EXTENDIDO) for _ in range(6))
    return f"PAY-{sufijo}"
