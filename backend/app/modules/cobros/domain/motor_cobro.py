import math
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Protocol
from uuid import UUID


@dataclass(frozen=True)
class ContextoEstadia:
    """Datos requeridos para liquidar el valor de una estadía en parqueadero."""

    tarifa_valor: Decimal
    tiempo_transcurrido_min: int
    tiempo_gracia_min: int = 0

    def __post_init__(self) -> None:
        if self.tarifa_valor < Decimal("0"):
            raise ValueError("El valor de la tarifa no puede ser negativo.")
        if self.tiempo_gracia_min < 0:
            raise ValueError("El tiempo de gracia no puede ser negativo.")


class EstrategiaCalculoEstadia(ABC):
    """Abstracción extensible (OCP/LSP) para reglas de cobro por estadía."""

    @abstractmethod
    def calcular_monto(self, contexto: ContextoEstadia) -> Decimal:
        ...


class TarifaHoraConGraciaEstrategia(EstrategiaCalculoEstadia):
    """Cobra por horas/fracciones descontando un tiempo de gracia inicial."""

    def calcular_monto(self, contexto: ContextoEstadia) -> Decimal:
        minutos = max(0, contexto.tiempo_transcurrido_min)
        gracia = max(0, contexto.tiempo_gracia_min)
        if gracia > 0 and minutos <= gracia:
            return Decimal("0.00")

        minutos_cobrables = max(1, minutos - gracia)
        fracciones = max(1, math.ceil(minutos_cobrables / 60))
        monto = (contexto.tarifa_valor * fracciones).quantize(Decimal("0.01"))
        return max(Decimal("0.00"), monto)


class TarifaPlenaEstrategia(EstrategiaCalculoEstadia):
    """Cobra una tarifa fija plena una vez superado el tiempo de gracia."""

    def calcular_monto(self, contexto: ContextoEstadia) -> Decimal:
        minutos = max(0, contexto.tiempo_transcurrido_min)
        gracia = max(0, contexto.tiempo_gracia_min)
        if gracia > 0 and minutos <= gracia:
            return Decimal("0.00")
        return max(Decimal("0.00"), contexto.tarifa_valor.quantize(Decimal("0.01")))


class CalculadoraEstadia:
    """Ejecuta una estrategia de cálculo de estadía garantizando montos >= 0."""

    def __init__(
        self,
        estrategia: EstrategiaCalculoEstadia | None = None,
    ) -> None:
        self._estrategia = estrategia or TarifaHoraConGraciaEstrategia()

    def calcular(self, contexto: ContextoEstadia) -> Decimal:
        monto = self._estrategia.calcular_monto(contexto)
        return max(Decimal("0.00"), monto.quantize(Decimal("0.01")))


def formatear_duracion_minutos(minutos: int) -> str:
    """Formatea una duración en minutos como texto legible para operador."""
    minutos_seguros = max(0, minutos)
    horas = minutos_seguros // 60
    mins = minutos_seguros % 60
    if horas == 0:
        return f"{mins} min"
    return f"{horas}h {mins:02d}m"


@dataclass(frozen=True)
class TarifaAplicable:
    id: UUID
    valor: Decimal


@dataclass(frozen=True)
class Liquidacion:
    tarifa: TarifaAplicable
    dia_operativo: date
    franja: str


class TarifaNoConfiguradaError(ValueError):
    def __init__(self, tipo_vehiculo: str, franja: str) -> None:
        self.tipo_vehiculo = tipo_vehiculo
        self.franja = franja
        super().__init__(
            f"No hay tarifa vigente configurada para {tipo_vehiculo} "
            f"en la franja {franja}."
        )


class TarifaRepository(Protocol):
    def obtener_tarifa_activa(
        self,
        sede_id: UUID,
        tipo_vehiculo: str,
        franja: str,
        dia_operativo: date,
    ) -> TarifaAplicable | None: ...


class Reloj(Protocol):
    def dia_operativo(self, instante: datetime | None = None) -> date: ...

    def franja(self, instante: datetime | None = None) -> str: ...


class EstrategiaCobro(ABC):
    @abstractmethod
    def liquidar(
        self,
        sede_id: UUID,
        tipo_vehiculo: str,
        primer_ingreso: datetime,
    ) -> Liquidacion:
        ...


class EstrategiaCobroConfigurada(EstrategiaCobro):
    def __init__(self, tarifa_repo: TarifaRepository, reloj: Reloj) -> None:
        self._tarifa_repo = tarifa_repo
        self._reloj = reloj

    def liquidar(
        self,
        sede_id: UUID,
        tipo_vehiculo: str,
        primer_ingreso: datetime,
    ) -> Liquidacion:
        dia_operativo = self._reloj.dia_operativo(primer_ingreso)
        franja = self._reloj.franja(primer_ingreso)
        tarifa = self._tarifa_repo.obtener_tarifa_activa(
            sede_id=sede_id,
            tipo_vehiculo=tipo_vehiculo,
            franja=franja,
            dia_operativo=dia_operativo,
        )
        if tarifa is None:
            raise TarifaNoConfiguradaError(tipo_vehiculo, franja)
        return Liquidacion(
            tarifa=tarifa,
            dia_operativo=dia_operativo,
            franja=franja,
        )


class MotorCobro:
    def __init__(self, estrategia: EstrategiaCobro) -> None:
        self._estrategia = estrategia

    def liquidar(
        self,
        sede_id: UUID,
        tipo_vehiculo: str,
        primer_ingreso: datetime,
    ) -> Liquidacion:
        return self._estrategia.liquidar(sede_id, tipo_vehiculo, primer_ingreso)
