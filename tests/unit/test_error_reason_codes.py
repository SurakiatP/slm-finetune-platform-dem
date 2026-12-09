"""DEF-001 (UAT-NAV-002): the errors users hit most in UAT round 3 carry a
stable `extra.reason` code, so the frontend can show Thai text instead of the
English `detail`. `detail` itself is unchanged."""

from __future__ import annotations

import inspect
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.testclient import TestClient

from api.core.exceptions import ReasonHTTPException, install_handlers
from api.services import datasets_service, training_service


def _client() -> TestClient:
    app = FastAPI()
    install_handlers(app)

    @app.get("/reasoned")
    async def _reasoned():
        raise ReasonHTTPException(409, "Dataset x is not ready", reason="dataset_not_ready")

    @app.get("/plain")
    async def _plain():
        raise HTTPException(404, "nope")

    return TestClient(app)


def test_reason_lands_in_extra_and_detail_is_unchanged() -> None:
    body = _client().get("/reasoned").json()
    assert body == {
        "detail": "Dataset x is not ready",
        "code": "conflict",
        "extra": {"reason": "dataset_not_ready"},
    }


def test_plain_http_exception_has_no_extra() -> None:
    assert _client().get("/plain").json()["extra"] is None


def test_reason_exception_is_still_a_fastapi_http_exception() -> None:
    """Existing `pytest.raises(HTTPException)` call sites keep working."""
    assert issubclass(ReasonHTTPException, HTTPException)


async def test_seed_with_no_parseable_line_has_reason() -> None:
    with pytest.raises(ReasonHTTPException) as exc:
        await datasets_service._read_and_parse_jsonl_upload(
            UploadFile(file=BytesIO(b"nope\n"), filename="s.jsonl")
        )
    assert exc.value.reason == "seed_unparseable"
    assert exc.value.detail == "no parseable rows in seed file"


@pytest.mark.parametrize("fn", ["submit_manual_training_job", "submit_hpo_training_job"])
def test_training_submit_tags_mismatch_and_not_ready(fn: str) -> None:
    src = inspect.getsource(getattr(training_service, fn))
    assert 'reason="task_type_mismatch"' in src
    assert 'reason="dataset_not_ready"' in src


def test_invalid_tool_definitions_get_a_reason() -> None:
    from api.core.auth import require_user
    from api.core.database import get_db
    from api.main import app

    async def _fake_db():
        yield None

    app.dependency_overrides[get_db] = _fake_db
    app.dependency_overrides[require_user] = lambda: None
    try:
        with TestClient(app) as client:
            resp = client.post(
                "/api/v1/datasets/generate",
                json={
                    "sdg_mode": "description_only",
                    "project_id": str(uuid4()),
                    "task_type": "tool_calling",
                    "task_description": "Look up order status for customers",
                    "num_samples": 20,
                    "tool_calling_config": {
                        "tool_definitions": [{"name": "get_order_status", "description": ""}]
                    },
                },
            )
    finally:
        app.dependency_overrides.clear()
    assert resp.status_code == 422
    assert resp.json()["extra"]["reason"] == "tool_definitions_invalid"
    assert resp.json()["extra"]["errors"]
