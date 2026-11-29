from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _nombre_tarifa_por_defecto(tipo_vehiculo: str, franja: str) -> str:
    tipo_label = "Carro" if tipo_vehiculo.upper() == "CARRO" else "Moto"
    franja_label = "Diurna" if franja.upper() == "DIURNA" else "Nocturna"
    return f"{tipo_label} {franja_label}"


class TarifaBase(BaseModel):
    sede_id: UUID
    nombre: str = Field(
        default="",
        max_length=120,
        description="Nombre descriptivo o categoría de la tarifa",
    )
    tipo_vehiculo: Literal["CARRO", "MOTO"] = Field(
        ...,
        description="CARRO o MOTO",
    )
    franja: Literal["DIURNA", "NOCTURNA"] = Field(
        ...,
        description="DIURNA o NOCTURNA",
    )
    valor: Decimal = Field(
        ...,
        ge=0,
        description="Valor no negativo de la tarifa (0 permitido para motos)",
    )
    tiempo_gracia_min: int = Field(
        default=0,
        ge=0,
        le=1440,
        description="Minutos de gracia antes de empezar el cobro",
    )
    activa: bool = Field(
        default=True,
        description="Indica si la tarifa está activa",
    )
    vigente_desde: date
    vigente_hasta: date | None = None

    @field_validator("tipo_vehiculo", "franja", mode="before")
    @classmethod
    def normalizar_codigo(cls, value: object) -> object:
        return value.upper() if isinstance(value, str) else value

    @field_validator("nombre", mode="before")
    @classmethod
    def normalizar_nombre(cls, value: object) -> object:
        if value is None:
            return ""
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def validar_campos(self) -> "TarifaBase":
        if self.vigente_hasta is not None and self.vigente_hasta < self.vigente_desde:
            raise ValueError("vigente_hasta no puede ser anterior a vigente_desde.")
        if not self.nombre:
            self.nombre = _nombre_tarifa_por_defecto(self.tipo_vehiculo, self.franja)
        return self


class TarifaCreate(TarifaBase):
    pass


class TarifaUpdate(TarifaBase):
    pass


class TarifaResponse(TarifaBase):
    id: UUID

    model_config = ConfigDict(from_attributes=True)
