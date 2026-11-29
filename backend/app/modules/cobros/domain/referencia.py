import secrets

from sqlalchemy.orm import Session

from app.modules.cobros.infrastructure.models import Cobro


def generar_codigo_referencia_unico(db: Session) -> str:
    """Genera un código corto legible único tipo PAY-8492 para asociar un cobro."""
    for _ in range(16):
        codigo = f"PAY-{secrets.randbelow(9000) + 1000}"
        existe = (
            db.query(Cobro.id)
            .filter(Cobro.codigo_referencia == codigo)
            .first()
        )
        if existe is None:
            return codigo

    while True:
        alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        sufijo = "".join(secrets.choice(alfabeto) for _ in range(6))
        codigo = f"PAY-{sufijo}"
        existe = (
            db.query(Cobro.id)
            .filter(Cobro.codigo_referencia == codigo)
            .first()
        )
        if existe is None:
            return codigo
