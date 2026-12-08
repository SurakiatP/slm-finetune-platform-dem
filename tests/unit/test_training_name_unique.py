"""DEF-030 (UAT-NEW-014): the DB backs the training-name check.

`_assert_training_name_available` is check-then-insert, so two requests that
pass the check together both insert. Migration 0018 adds a unique index on
`(coalesce(owner_id, ''), training_name)` and the service turns the resulting
IntegrityError into the same 409 the check already returns.
"""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.ext.compiler import compiles

from api.models.base import Base
from api.models.training_job import TrainingJob
from api.schemas.enums import JobStatus, TrainingMode
from api.services import training_service

MIGRATION = (
    Path(__file__).resolve().parents[2]
    / "alembic/versions/20261208_0018_training_name_unique.py"
)


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(element, compiler, **kw):  # noqa: ANN001, ANN003
    return "JSON"


def _job(owner: str | None, name: str | None) -> TrainingJob:
    return TrainingJob(
        project_id=None,
        owner_id=owner,
        dataset_id=uuid4(),
        mode=TrainingMode.MANUAL,
        status=JobStatus.PENDING,
        base_model="unsloth/Llama-3.2-1B-Instruct-bnb-4bit",
        training_name=name,
        config_json={},
    )


@pytest.fixture
async def session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False)() as s:
        yield s
    await engine.dispose()


def test_model_declares_the_unique_index() -> None:
    idx = {i.name: i for i in TrainingJob.__table__.indexes}["uq_training_jobs_owner_name"]
    assert idx.unique is True


def test_migration_renames_duplicates_before_indexing() -> None:
    src = MIGRATION.read_text(encoding="utf-8")
    assert 'revision: str = "0018_training_name_unique"' in src
    assert 'down_revision: str | None = "0017_notifications"' in src
    # Existing duplicates on gx10 would make CREATE UNIQUE INDEX fail.
    assert src.index("-dup-") < src.index("CREATE UNIQUE INDEX")
    assert "DROP INDEX" in src


async def test_same_owner_same_name_is_rejected(session) -> None:
    session.add_all([_job("u1", "run-a"), _job("u1", "run-a")])
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_null_owner_duplicates_are_rejected_too(session) -> None:
    session.add_all([_job(None, "run-a"), _job(None, "run-a")])
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_other_owner_or_no_name_is_allowed(session) -> None:
    session.add_all([_job("u1", "run-a"), _job("u2", "run-a"), _job("u1", None), _job("u1", None)])
    await session.flush()


async def test_unique_index_race_returns_409() -> None:
    """The check passed for both requests; the second flush hits the index."""

    class _Db:
        rolled_back = False

        async def flush(self):
            raise IntegrityError(
                "INSERT", {}, Exception("UNIQUE constraint failed: index 'uq_training_jobs_owner_name'")
            )

        async def rollback(self):
            self.rolled_back = True

    db = _Db()
    with pytest.raises(HTTPException) as exc:
        await training_service._flush_new_job(db, "run-a")
    assert exc.value.status_code == 409
    assert exc.value.detail == "training_name 'run-a' already exists"
    assert db.rolled_back


async def test_other_integrity_errors_are_not_swallowed() -> None:
    class _Db:
        async def flush(self):
            raise IntegrityError("INSERT", {}, Exception("FOREIGN KEY constraint failed"))

        async def rollback(self):
            return None

    with pytest.raises(IntegrityError):
        await training_service._flush_new_job(_Db(), "run-a")
