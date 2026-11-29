import re

PLACA_CARRO_REGEX = r"^[A-Z]{3}\d{3}$"
PLACA_MOTO_REGEX = r"^[A-Z]{3}\d{2}[A-Z]$"
PLACA_COLOMBIANA_PATTERN = r"^(?:[A-Z]{3}\d{3}|[A-Z]{3}\d{2}[A-Z])$"
_SEPARADORES_PLACA_RE = re.compile(r"[\s-]+")


class PlacaInvalidaError(ValueError):
    """Excepción de dominio para formatos de placa no reconocidos."""


class ClasificadorPlaca:
    @staticmethod
    def normalizar(placa: str) -> str:
        if not placa:
            raise PlacaInvalidaError("La placa no puede estar vacía")
        placa_limpia = _SEPARADORES_PLACA_RE.sub("", placa.strip().upper())
        if not placa_limpia:
            raise PlacaInvalidaError("La placa no puede estar vacía")
        return placa_limpia

    @staticmethod
    def normalizar_opcional(valor: object) -> object:
        """Normaliza placas en validadores delegando en `normalizar`."""
        if not isinstance(valor, str):
            return valor
        try:
            return ClasificadorPlaca.normalizar(valor)
        except PlacaInvalidaError:
            return ""

    @staticmethod
    def clasificar(placa_raw: str) -> str:
        placa = ClasificadorPlaca.normalizar(placa_raw)

        if re.match(PLACA_CARRO_REGEX, placa):
            return "CARRO"
        if re.match(PLACA_MOTO_REGEX, placa):
            return "MOTO"

        raise PlacaInvalidaError(f"Formato de placa inválido: {placa}")
