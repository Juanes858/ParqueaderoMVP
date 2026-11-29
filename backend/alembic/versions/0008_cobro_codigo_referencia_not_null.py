"""Backfill and enforce NOT NULL on cobro.codigo_referencia.

Revision ID: 0008_cobro_codigo_referencia_not_null
Revises: 0007_referencia_tarifas_crud
"""

import secrets
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import context, op

revision: str = "0008_cobro_referencia_not_null"
down_revision: Union[str, None] = "0007_referencia_tarifas_crud"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ALFABETO_SIN_AMBIGUOS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _nuevo_codigo(existentes: set[str]) -> str:
    while True:
        sufijo = "".join(secrets.choice(_ALFABETO_SIN_AMBIGUOS) for _ in range(8))
        codigo = f"REF-{sufijo}"
        if codigo not in existentes:
            existentes.add(codigo)
            return codigo


def upgrade() -> None:
    if not context.is_offline_mode():
        bind = op.get_bind()
        existentes = {
            row[0]
            for row in bind.execute(
                sa.text(
                    "SELECT codigo_referencia FROM cobro "
                    "WHERE codigo_referencia IS NOT NULL"
                )
            ).fetchall()
        }
        pendientes = bind.execute(
            sa.text("SELECT id FROM cobro WHERE codigo_referencia IS NULL")
        ).fetchall()
        for (cobro_id,) in pendientes:
            bind.execute(
                sa.text(
                    "UPDATE cobro SET codigo_referencia = :codigo WHERE id = :id"
                ),
                {"codigo": _nuevo_codigo(existentes), "id": cobro_id},
            )

    op.alter_column(
        "cobro",
        "codigo_referencia",
        existing_type=sa.String(length=24),
        nullable=False,
    )


def downgrade() -> None:
    op.alter_column(
        "cobro",
        "codigo_referencia",
        existing_type=sa.String(length=24),
        nullable=True,
    )
