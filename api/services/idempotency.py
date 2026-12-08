"""Redis-backed 60-second dedupe window for job-submit endpoints.

A double-click (or an impatient retry) on a submit button must not enqueue
two Celery tasks for the same logical request — each one is a real OpenRouter
bill (SDG) or a real GPU job (training/export). This module gives the submit
routers a small, reusable pair of primitives to prevent that:

  * `replay()` — call first. If an identical request (same actor, same body,
    within the last `TTL_SECONDS`) already went through, return the *same*
    response body that was returned the first time, instead of enqueueing
    again.
  * `remember()` — call after a submission succeeds, to record the response
    so a subsequent duplicate within the window replays it.

Callers may also pass an explicit `Idempotency-Key` header to key the dedupe
on something other than the request body (e.g. a client-generated UUID),
which takes priority over the body hash.

This module is pure "is this a duplicate?" plumbing — no Celery, no
ai_engine, no knowledge of what a job even is. Wiring it into the actual
submit routers (SDG generate, training start, export start) is a separate
change; this file only owns the primitive.

Failure mode: Redis is a nice-to-have here, not a source of truth. Any Redis
error on either path is logged and swallowed — a broken Redis must degrade
to "no dedupe enforced", never turn a legitimate job submission into a 500.
"""

from __future__ import annotations

import hashlib
import json
import logging
from typing import Any

from fastapi.responses import JSONResponse
from starlette.requests import Request

from api.core.auth import CurrentUser
from api.core.redis_client import get_redis_client

log = logging.getLogger("api.idempotency")

TTL_SECONDS = 60
# Value `claim()` parks under the key while the first request is still being
# served; `remember()` overwrites it with the real response.
INFLIGHT = "__inflight__"
INFLIGHT_DETAIL = "คำขอเดียวกันกำลังดำเนินการอยู่"
REPLAY_HEADER = "X-Idempotent-Replay"
IDEMPOTENCY_KEY_HEADER = "Idempotency-Key"


def canonical_json(body: Any) -> str:
    """Serialize `body` so that key order in the request never affects the hash."""
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def client_host(request: Request) -> str:
    """Best-effort caller address for anonymous dedupe bucketing.

    The agreed deployment topology is the `edge` nginx service
    (`docker/edge.nginx.conf`) serving the frontend same-origin, so
    `request.client.host` alone is always `edge`'s own container address —
    using it directly would collapse every anonymous caller into one shared
    dedupe bucket. `edge` deliberately *overwrites* rather than appends
    `X-Forwarded-For` (`proxy_set_header X-Forwarded-For $remote_addr;`, not
    `$proxy_add_x_forwarded_for`) for every location it proxies, so there is
    never more than the one hop `edge` itself set — which is precisely why
    reading the first (only) hop here is trustworthy and not spoofable by a
    client-supplied XFF header riding in front of it. The raw socket address
    (or "unknown") is only a fallback for the case where something ends up
    talking to the app directly (e.g. tests, local dev, or a misconfigured
    `real_ip`/edge deployment — see `_request_context_middleware` in
    `api/main.py` for the on-box symptom of that failure mode).
    """
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        first_hop = forwarded.split(",")[0].strip()
        if first_hop:
            return first_hop
    if request.client is not None:
        return request.client.host
    return "unknown"


def actor_for(request: Request, user: CurrentUser | None) -> str:
    """Identify the caller for dedupe purposes.

    Must produce a real bucket for `user is None` — the only real client
    today (`smart-model-tune`) sends no `Authorization` header yet, so
    skipping dedupe for anonymous callers would make this feature dead code
    for the exact caller it exists to protect.
    """
    if user is not None:
        return user.id
    return "anon:" + client_host(request)


def build_key(*, actor: str, path: str, body: Any, header_key: str | None) -> str:
    """Build the Redis key identifying one logical submission.

    An explicit `Idempotency-Key` header replaces the *body hash* — that is
    the point of supporting it: the client, not the payload, decides what
    counts as the same submission.

    `path` stays in the key either way. Dropping it when the header is
    present would let one client-generated key match across endpoints, so a
    client that reuses `Idempotency-Key: <uuid>` for its training submit and
    then its evaluation submit would be handed the *training's* 202 back and
    the evaluation would never be enqueued — a silently swallowed job, which
    is far worse than the duplicate this feature exists to prevent.
    """
    discriminator = header_key or hashlib.sha256(
        canonical_json(body).encode("utf-8")
    ).hexdigest()
    return f"idem:{actor}:{path}:{discriminator}"


async def replay(
    request: Request, user: CurrentUser | None, body: Any
) -> JSONResponse | None:
    """Return the previously-stored response if this exact request was already made.

    Returns `None` on a miss, or if Redis itself is unavailable (dedupe is
    best-effort — never block a submission because Redis is down).
    """
    key = build_key(
        actor=actor_for(request, user),
        path=request.url.path,
        body=body,
        header_key=request.headers.get(IDEMPOTENCY_KEY_HEADER),
    )

    redis = get_redis_client()
    try:
        stored = await redis.get(key)
    except Exception:  # noqa: BLE001
        # Deliberately broad. Dedupe is an optimisation; a submit that would
        # have succeeded must never 500 because the cache misbehaved. Losing
        # dedupe costs one duplicate job at worst — raising here costs the
        # user their submission. `RedisError` alone would not cover a socket
        # or DNS failure that escapes redis-py's wrapping.
        log.warning("idempotency: replay lookup failed, degrading to no dedupe", exc_info=True)
        return None
    finally:
        await redis.aclose()

    if stored is None:
        return None
    if stored == INFLIGHT:
        return JSONResponse(
            status_code=409,
            content={"detail": INFLIGHT_DETAIL, "code": "conflict", "extra": None},
        )

    return JSONResponse(
        status_code=202,
        content=json.loads(stored),
        headers={REPLAY_HEADER: "true"},
    )


def _key_for(request: Request, user: CurrentUser | None, body: Any) -> str:
    return build_key(
        actor=actor_for(request, user),
        path=request.url.path,
        body=body,
        header_key=request.headers.get(IDEMPOTENCY_KEY_HEADER),
    )


async def claim(request: Request, user: CurrentUser | None, body: Any) -> bool:
    """Atomically take the key for this request (DEF-030).

    `replay()` alone leaves a gap the length of the submit: two identical
    requests arriving together both miss it. `SET NX` lets exactly one of
    them through; the other gets `False` and should answer 409. Returns
    `True` when Redis is unavailable, as everywhere else in this module.
    """
    redis = get_redis_client()
    try:
        return bool(await redis.set(_key_for(request, user, body), INFLIGHT, nx=True, ex=TTL_SECONDS))
    except Exception:  # noqa: BLE001 — see the matching note in `replay`
        log.warning("idempotency: claim failed, degrading to no dedupe", exc_info=True)
        return True
    finally:
        await redis.aclose()


async def release(request: Request, user: CurrentUser | None, body: Any) -> None:
    """Drop our in-flight marker after a failed submit so a retry is not
    bounced for the rest of the window. Leaves a stored response alone."""
    key = _key_for(request, user, body)
    redis = get_redis_client()
    try:
        if await redis.get(key) == INFLIGHT:
            await redis.delete(key)
    except Exception:  # noqa: BLE001 — see the matching note in `replay`
        log.warning("idempotency: release failed; marker expires with the window", exc_info=True)
    finally:
        await redis.aclose()


async def remember(
    request: Request, user: CurrentUser | None, body: Any, payload: dict
) -> None:
    """Record `payload` as the response for this request, for `TTL_SECONDS`."""
    key = build_key(
        actor=actor_for(request, user),
        path=request.url.path,
        body=body,
        header_key=request.headers.get(IDEMPOTENCY_KEY_HEADER),
    )

    redis = get_redis_client()
    try:
        await redis.set(key, json.dumps(payload), ex=TTL_SECONDS)
    except Exception:  # noqa: BLE001 — see the matching note in `replay`
        log.warning("idempotency: remember write failed, degrading to no dedupe", exc_info=True)
    finally:
        await redis.aclose()


__all__ = [
    "IDEMPOTENCY_KEY_HEADER",
    "INFLIGHT",
    "INFLIGHT_DETAIL",
    "REPLAY_HEADER",
    "TTL_SECONDS",
    "actor_for",
    "build_key",
    "canonical_json",
    "claim",
    "client_host",
    "release",
    "remember",
    "replay",
]
