"""Daily log files (DailyFileHandler) and the 30-day log-janitor in compose."""

from __future__ import annotations

import json
import logging
from pathlib import Path

import yaml

from api.core import logging_config
from api.core.logging_config import configure_logging


def test_daily_file_handler_writes_json_and_switches_file_at_midnight(tmp_path, monkeypatch):
    day = ["2026-12-06"]
    monkeypatch.setattr(logging_config.DailyFileHandler, "_today", staticmethod(lambda: day[0]))
    root = logging.getLogger()
    saved = (list(root.handlers), root.level)
    try:
        configure_logging("INFO", str(tmp_path / "api"))
        log = logging.getLogger("test.logfiles")
        log.info("first")
        day[0] = "2026-12-07"
        log.info("second")
    finally:
        for h in list(root.handlers):
            if h not in saved[0]:
                h.close()
                root.removeHandler(h)
        root.setLevel(saved[1])

    first = (tmp_path / "api" / "2026-12-06.log").read_text().splitlines()
    second = (tmp_path / "api" / "2026-12-07.log").read_text().splitlines()
    assert [json.loads(line)["msg"] for line in first] == ["first"]
    assert [json.loads(line)["msg"] for line in second] == ["second"]


def test_configure_logging_without_log_dir_adds_no_file_handler():
    root = logging.getLogger()
    saved = (list(root.handlers), root.level)
    try:
        configure_logging("INFO")
        assert not any(isinstance(h, logging.FileHandler) for h in root.handlers if h not in saved[0])
    finally:
        for h in list(root.handlers):
            if h not in saved[0]:
                root.removeHandler(h)
        root.setLevel(saved[1])


def test_compose_writes_logs_to_shared_volume_and_janitor_deletes_after_30_days():
    compose = yaml.safe_load((Path(__file__).resolve().parents[2] / "docker-compose.yml").read_text())
    services = compose["services"]
    for name in ("api", "worker", "worker-cpu"):
        assert services[name]["environment"]["LOG_DIR"] == f"/var/log/slm/{name}"
        assert "slm-logs:/var/log/slm" in services[name]["volumes"]
    janitor = services["log-janitor"]
    assert "slm-logs:/var/log/slm" in janitor["volumes"]
    script = janitor["command"][-1]
    assert "-mtime +30 -delete" in script and "crond -f" in script
    assert "slm-logs" in compose["volumes"]


def test_every_compose_service_caps_its_docker_log_size():
    compose = yaml.safe_load((Path(__file__).resolve().parents[2] / "docker-compose.yml").read_text())
    for name, service in compose["services"].items():
        logging_cfg = service.get("logging", {})
        assert logging_cfg.get("driver") == "json-file", name
        assert logging_cfg.get("options") == {"max-size": "10m", "max-file": "3"}, name
