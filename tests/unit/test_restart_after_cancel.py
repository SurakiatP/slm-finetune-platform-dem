"""DEF-027 / DEF-029 (UAT-TRN-010): a cancelled job never blocks a new one.

Plan F3 makes the web app offer "start training again" and "generate data
again" after a cancel, and states that the backend needs no change for it.
These tests hold the backend to that: cancel through the real cancel
service, then submit again through the real submit service, with the real
per-actor quota gate (GPU cap 1, SDG cap 2) in the path. A control submit
before the cancel proves the quota is live, so a pass is not vacuous.

In-memory aiosqlite, Celery `apply_async` and `revoke` patched, the same
pattern as `test_dataset_reuse_training.py` and `test_sdg_submit_guards.py`.
"""

from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.ext.compiler import compiles

from api.core import request_context
from api.core.auth import CurrentUser
from api.models.base import Base
from api.models.dataset import Dataset
from api.models.project import Project
from api.schemas.enums import DatasetSource, JobStatus, TaskType
from api.schemas.sdg import SDGRequestDescriptionOnly
from api.schemas.training import ManualTrainingRequest
from api.services import (
    datasets_service,
    sdg_service,
    training_service,
    trainings_service,
)

ACTOR = CurrentUser(id="actor-def027", email="actor@example.com")


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(element, compiler, **kw):
    return "JSON"


@pytest.fixture
async def db():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)() as s:
        yield s
    await engine.dispose()


@pytest.fixture(autouse=True)
def _celery(monkeypatch):
    """No broker: count enqueues, swallow revokes."""
    import workers.tasks.data_generation as dg_task
    import workers.tasks.training as training_task

    enqueued: list[str] = []

    def _apply_async(**kwargs):
        enqueued.append("job")
        return type("R", (), {"id": f"job-{len(enqueued)}"})()

    monkeypatch.setattr(training_task.train_manual, "apply_async", _apply_async)
    monkeypatch.setattr(dg_task.generate_synthetic_data, "apply_async", _apply_async)
    monkeypatch.setattr(trainings_service, "revoke_celery_task", lambda *a, **k: None)
    monkeypatch.setattr(datasets_service, "revoke_celery_task", lambda *a, **k: None)
    request_context.set_user_id(ACTOR.id)
    yield enqueued
    request_context.clear()


async def _project(db: AsyncSession) -> Project:
    project = Project(id=uuid4(), name="def027", task_type=TaskType.QA, owner_id=ACTOR.id)
    db.add(project)
    await db.flush()
    return project


async def test_training_can_start_again_after_cancel(db: AsyncSession) -> None:
    project = await _project(db)
    dataset = Dataset(
        id=uuid4(),
        project_id=project.id,
        owner_id=ACTOR.id,
        name="ds",
        task_type=TaskType.QA,
        source=DatasetSource.SDG,
        status=JobStatus.COMPLETED,
        num_samples=40,
        storage_uri="s3://datasets/ds.jsonl",
    )
    db.add(dataset)
    await db.flush()

    def _req(name: str) -> ManualTrainingRequest:
        return ManualTrainingRequest(project_id=project.id, dataset_id=dataset.id, training_name=name)

    first = await training_service.submit_manual_training_job(db, _req("run-1"), user=ACTOR)

    # Control: while run-1 is in flight the per-actor GPU cap (1) is full.
    with pytest.raises(HTTPException) as exc:
        await training_service.submit_manual_training_job(db, _req("run-2"), user=ACTOR)
    assert exc.value.status_code == 429

    cancelled = await trainings_service.cancel_training(db, first.training_id, ACTOR)
    assert cancelled["status"] == JobStatus.CANCELLED.value

    again = await training_service.submit_manual_training_job(db, _req("run-2"), user=ACTOR)
    assert again.status is JobStatus.PENDING
    assert again.training_id != first.training_id


async def test_sdg_can_generate_again_after_cancel(db: AsyncSession, monkeypatch) -> None:
    # Breaker (Redis) and budget (spend) are other gates with their own tests.
    async def _ok(*a, **k):
        return None

    monkeypatch.setattr(sdg_service.circuit_breaker, "assert_closed", _ok)
    monkeypatch.setattr(sdg_service.usage_service, "assert_within_budget", _ok)
    project = await _project(db)
    req = SDGRequestDescriptionOnly(
        project_id=project.id,
        task_type=TaskType.QA,
        task_description="Answer questions about our 30-day return policy",
        num_samples=10,
        holdout_size=0,
    )

    first = await sdg_service.submit_sdg_job(db, req)
    await sdg_service.submit_sdg_job(db, req)

    # Control: two SDG jobs in flight fill the per-actor cap (2).
    with pytest.raises(HTTPException) as exc:
        await sdg_service.submit_sdg_job(db, req)
    assert exc.value.status_code == 429

    cancelled = await datasets_service.cancel_dataset(db, first.dataset_id, ACTOR)
    assert cancelled["status"] == JobStatus.CANCELLED.value

    again = await sdg_service.submit_sdg_job(db, req)
    assert again.dataset_id != first.dataset_id
