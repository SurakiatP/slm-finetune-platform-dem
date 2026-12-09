"""unique training name per owner (DEF-030)

Revision ID: 0018_training_name_unique
Revises: 0017_notifications
Create Date: 2026-12-08

gx10 already holds duplicate names (`uat3-ticket-classifier-20261207-2031`
x2), so the index alone would fail. Keep the oldest row of each
(owner, name) and suffix the rest with `-dup-<first 8 of id>`. Downgrade only
drops the index; renamed rows keep their new names.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0018_training_name_unique"
down_revision: str | None = "0017_notifications"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE training_jobs AS t
        SET training_name = left(t.training_name, 187) || '-dup-' || left(t.id::text, 8)
        FROM (
            SELECT id, row_number() OVER (
                PARTITION BY coalesce(owner_id, ''), training_name
                ORDER BY created_at, id
            ) AS rn
            FROM training_jobs
            WHERE training_name IS NOT NULL
        ) AS d
        WHERE t.id = d.id AND d.rn > 1
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX uq_training_jobs_owner_name
        ON training_jobs (coalesce(owner_id, ''), training_name)
        WHERE training_name IS NOT NULL
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_training_jobs_owner_name")
