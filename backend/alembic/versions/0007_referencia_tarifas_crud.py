"""Add payment reference codes on cobro and CRUD metadata on tarifa.

Revision ID: 0007_referencia_tarifas_crud
Revises: 0006_configuracion_operativa
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0007_referencia_tarifas_crud"
down_revision: Union[str, None] = "0006_configuracion_operativa"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "tarifa",
        sa.Column(
            "nombre",
            sa.String(),
            nullable=False,
            server_default=sa.text("'Tarifa estándar'"),
        ),
    )
    op.add_column(
        "tarifa",
        sa.Column(
            "tiempo_gracia_min",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.add_column(
        "tarifa",
        sa.Column(
            "activa",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.create_check_constraint(
        "ck_tarifa_gracia_nonnegative",
        "tarifa",
        "tiempo_gracia_min >= 0",
    )

    op.add_column(
        "cobro",
        sa.Column("codigo_referencia", sa.String(length=24), nullable=True),
    )
    op.add_column(
        "cobro",
        sa.Column("entrada_en", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_unique_constraint(
        "uq_cobro_codigo_referencia",
        "cobro",
        ["codigo_referencia"],
    )


def downgrade() -> None:
    op.drop_constraint("uq_cobro_codigo_referencia", "cobro", type_="unique")
    op.drop_column("cobro", "entrada_en")
    op.drop_column("cobro", "codigo_referencia")

    op.drop_constraint("ck_tarifa_gracia_nonnegative", "tarifa", type_="check")
    op.drop_column("tarifa", "activa")
    op.drop_column("tarifa", "tiempo_gracia_min")
    op.drop_column("tarifa", "nombre")
