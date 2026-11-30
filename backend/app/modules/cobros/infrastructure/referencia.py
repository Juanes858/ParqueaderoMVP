from sqlalchemy.orm import Session

from app.modules.cobros.domain.referencia import generar_codigo_referencia_candidato
from app.modules.cobros.infrastructure.models import Cobro


def generar_codigo_referencia_unico(db: Session) -> str:
    """Genera un código de referencia único REF-XXXXXXXX verificando colisiones."""
    while True:
        codigo = generar_codigo_referencia_candidato()
        existe = (
            db.query(Cobro.id)
            .filter(Cobro.codigo_referencia == codigo)
            .first()
        )
        if existe is None:
            return codigo
