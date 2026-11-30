import secrets
from decimal import Decimal
from uuid import UUID

from app.modules.pagos.domain.pasarela import ResultadoConfirmacionPasarela


class SimuladorPasarela:
    """Adaptador simulado para probar el flujo de pasarela sin red externa."""

    def __init__(self, *, aprobar: bool = True) -> None:
        self._aprobar = aprobar

    def crear_intencion(
        self,
        cobro_id: UUID,
        medio: str,
        valor: Decimal,
    ) -> str:
        _ = (cobro_id, medio, valor)
        return f"PAS-{secrets.token_hex(6).upper()}"

    def confirmar(self, referencia: str) -> ResultadoConfirmacionPasarela:
        _ = referencia
        if self._aprobar:
            return ResultadoConfirmacionPasarela(
                aprobado=True,
                motivo="Pago aprobado por la pasarela simulada.",
            )
        return ResultadoConfirmacionPasarela(
            aprobado=False,
            motivo="Pago rechazado por la pasarela simulada.",
        )
