from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.modules.cobros.domain.entities import Cobro
from app.modules.cobros.infrastructure import constraints
from app.modules.cobros.infrastructure.models import Cobro as CobroModel
from app.modules.cobros.infrastructure.referencia import generar_codigo_referencia_unico


class SqlAlchemyCobroRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, cobro: Cobro) -> bool:
        """Insert a charge unless this plate already has one for that day."""
        codigo_referencia = (
            cobro.codigo_referencia
            or generar_codigo_referencia_unico(self._session)
        )
        result = self._session.execute(
            insert(CobroModel)
            .values(
                id=cobro.id,
                placa=cobro.placa,
                sede_id=cobro.sede_id,
                dia_operativo=cobro.dia_operativo,
                tarifa_id=cobro.tarifa_id,
                valor=cobro.valor,
                estado=cobro.estado,
                codigo_referencia=codigo_referencia,
                entrada_en=cobro.entrada_en,
            )
            .on_conflict_do_nothing(
                constraint=constraints.COBRO_PLACA_SEDE_DIA_UNIQUE,
            )
            .returning(CobroModel.id)
        )
        return result.scalar_one_or_none() is not None

    def crear_o_recuperar_pendiente(
        self,
        *,
        placa: str,
        sede_id: UUID,
        dia_operativo: date,
        tarifa_id: UUID,
        valor: Decimal,
        entrada_en: datetime | None,
    ) -> tuple[CobroModel, bool]:
        """Crea un cobro PENDIENTE con savepoint respetando uq_cobro_placa_sede_dia."""
        cobro_id = uuid4()
        codigo_generado = generar_codigo_referencia_unico(self._session)
        with self._session.begin_nested():
            creado = self.add(
                Cobro(
                    id=cobro_id,
                    placa=placa,
                    sede_id=sede_id,
                    dia_operativo=dia_operativo,
                    tarifa_id=tarifa_id,
                    valor=valor,
                    estado="PENDIENTE",
                    codigo_referencia=codigo_generado,
                    entrada_en=entrada_en,
                )
            )
        cobro = (
            self._session.query(CobroModel)
            .filter(
                CobroModel.placa == placa,
                CobroModel.sede_id == sede_id,
                CobroModel.dia_operativo == dia_operativo,
            )
            .one()
        )
        return cobro, creado
