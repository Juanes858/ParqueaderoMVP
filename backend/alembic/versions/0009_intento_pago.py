"""Add intento_pago table for simulated payment gateway.

Revision ID: 0009_intento_pago
Revises: 0008_cobro_referencia_not_null
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op
from app.modules.pagos.infrastructure import constraints as pagos_constraints

revision: str = "0009_intento_pago"
down_revision: Union[str, None] = "0008_cobro_referencia_not_null"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "intento_pago",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("cobro_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("medio", sa.String(), nullable=False),
        sa.Column("valor", sa.Numeric(12, 2), nullable=False),
        sa.Column("referencia_pasarela", sa.String(), nullable=False),
        sa.Column("estado", sa.String(), nullable=False),
        sa.Column("creado_en", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "medio IN ('TARJETA', 'PSE', 'NEQUI')",
            name=op.f(f"ck_intento_pago_{pagos_constraints.INTENTO_PAGO_MEDIO_VALID}"),
        ),
        sa.CheckConstraint(
            "valor > 0",
            name=op.f(
                f"ck_intento_pago_{pagos_constraints.INTENTO_PAGO_VALOR_POSITIVE}"
            ),
        ),
        sa.CheckConstraint(
            "estado IN ('PENDIENTE', 'CONFIRMADO', 'RECHAZADO')",
            name=op.f(f"ck_intento_pago_{pagos_constraints.INTENTO_PAGO_ESTADO_VALID}"),
        ),
        sa.ForeignKeyConstraint(
            ["cobro_id"],
            ["cobro.id"],
            name="fk_intento_pago_cobro_id_cobro",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_intento_pago"),
        sa.UniqueConstraint(
            "referencia_pasarela",
            name=pagos_constraints.INTENTO_PAGO_REFERENCIA_UNIQUE,
        ),
    )


def downgrade() -> None:
    op.drop_table("intento_pago")
