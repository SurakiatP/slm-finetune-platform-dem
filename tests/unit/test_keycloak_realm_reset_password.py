"""DEF-002 (UAT-AUTH-009): the realm import offers "forgot password" and
reads SMTP settings from the environment — never a password in the file."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "frontend"
REALM = json.loads((ROOT / "docker/keycloak/tunelab-realm.json").read_text(encoding="utf-8"))


def test_reset_password_is_allowed() -> None:
    assert REALM["resetPasswordAllowed"] is True


def test_smtp_comes_from_env_placeholders() -> None:
    smtp = REALM["smtpServer"]
    for field in ("host", "port", "from", "user", "password"):
        assert smtp[field].startswith("${TUNELAB_SMTP_"), field


def test_compose_files_pass_the_smtp_env_through() -> None:
    for name in ("docker-compose.yml", "docker-compose.production.yml"):
        src = (ROOT / name).read_text(encoding="utf-8")
        for var in ("HOST", "PORT", "FROM", "USER", "PASSWORD"):
            assert f"TUNELAB_SMTP_{var}:" in src, (name, var)


def test_thai_login_has_forgot_password_text() -> None:
    raw = (ROOT / "docker/keycloak/themes/tunelab/login/messages/messages_th.properties").read_text(
        encoding="utf-8"
    )
    line = next(x for x in raw.splitlines() if x.startswith("doForgotPassword="))
    assert line.split("=", 1)[1].encode().decode("unicode_escape") == "ลืมรหัสผ่าน?"
