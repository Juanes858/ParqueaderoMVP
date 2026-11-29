from sqlalchemy.orm import Session

from app.modules.cobros.domain.referencia import generar_codigo_referencia_candidato
from app.modules.cobros.infrastructure.models import Cobro


def generar_codigo_referencia_unico(db: Session) -> str:
    """Genera un código de referencia único verificando colisiones en Cobro."""
    for _ in range(16):
        codigo = generar_codigo_referencia_candidato(largo_extendido=False)
        existe = (
            db.query(Cobro.id)
            .filter(Cobro.codigo_referencia == codigo)
            .first()
        )
        if existe is None:
            return codigo

    while True:
        codigo = generar_codigo_referencia_candidato(largo_extendido=True)
        existe = (
            db.query(Cobro.id)
            .filter(Cobro.codigo_referencia == codigo)
            .first()
        )
        if existe is None:
            return codigo
