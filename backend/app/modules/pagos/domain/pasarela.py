from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol
from uuid import UUID


@dataclass(frozen=True)
class ResultadoConfirmacionPasarela:
    aprobado: bool
    motivo: str = "Pago aprobado por la pasarela."


class PasarelaPago(Protocol):
    def crear_intencion(
        self,
        cobro_id: UUID,
        medio: str,
        valor: Decimal,
    ) -> str:
        """Crea una intención de pago y devuelve su referencia única."""

    def confirmar(self, referencia: str) -> ResultadoConfirmacionPasarela:
        """Confirma la transacción para la referencia dada."""
