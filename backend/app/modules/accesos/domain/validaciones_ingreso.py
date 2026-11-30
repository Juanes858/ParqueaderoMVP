from dataclasses import dataclass
from typing import Protocol

from app.modules.accesos.domain.exceptions import (
    ConfianzaLPRInsuficienteError,
    CupoLlenoError,
    PlacaYaDentroError,
    SinCuposConfiguradosError,
)


@dataclass(frozen=True)
class ContextoValidacionIngreso:
    confianza_lpr: float
    umbral_confianza: float
    lectura_manual: bool
    pase_vigente: bool
    tipo_vehiculo: str = ""
    ocupacion_actual: int = 0
    cupo_maximo: int = 1
    placa_ya_dentro: bool = False
    placa: str = ""


class ValidadorIngreso(Protocol):
    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        """Valida un aspecto del ingreso."""


class CadenaValidacionIngreso:
    def __init__(self, validadores: tuple[ValidadorIngreso, ...]) -> None:
        self._validadores = validadores

    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        for validador in self._validadores:
            validador.validar(contexto)


class ValidadorConfianza:
    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        if (
            contexto.confianza_lpr < contexto.umbral_confianza
            and not contexto.lectura_manual
        ):
            raise ConfianzaLPRInsuficienteError()


class ValidadorAntiPassback:
    """Impide registrar una segunda entrada si la placa ya está dentro de la sede."""

    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        if contexto.placa_ya_dentro:
            raise PlacaYaDentroError(contexto.placa or "VEHICULO")


class ValidadorCupo:
    """Valida si hay cupos configurados y disponibles para el tipo de vehículo."""

    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        tipo = contexto.tipo_vehiculo or "VEHICULO"
        if contexto.cupo_maximo <= 0:
            raise SinCuposConfiguradosError(tipo)
        if contexto.ocupacion_actual >= contexto.cupo_maximo:
            raise CupoLlenoError(tipo)


class ValidadorPaseVigente:
    """Recibe el estado del pase; HU-06 no rechaza el ingreso por este motivo."""

    def validar(self, contexto: ContextoValidacionIngreso) -> None:
        return None
