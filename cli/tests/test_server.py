"""The headless server for real: `pwl server start` runs the backend (`uv run python run_backend.py`) on a temp data dir
and a free port, from a pwl process that exits at once (the server outlives it), then status, idempotent start, the
shared model folders, a character saved in that data dir, the refusals (another data dir on the port, a stale state
whose pid is not the server's) and stop. No model is loaded (a few seconds)."""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any

import httpx
import psutil
import pytest

from prompt_weaver_cli import main as main_module
from prompt_weaver_cli.shared import AppPaths
from app.settings import DEFAULT_MODELS_ROOT, MODEL_KIND_SUBDIRS  # tests only: the backend's model folders

pytestmark = [
    pytest.mark.server,
    pytest.mark.skipif(shutil.which("uv") is None, reason="uv runs the backend"),
]


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def pwl_process(*args: str) -> dict[str, Any]:
    """`python -m prompt_weaver_cli <args> --json` in its own process (it exits before the assertions)."""
    completed = subprocess.run(
        [sys.executable, "-m", "prompt_weaver_cli", *args, "--json"], capture_output=True, text=True, timeout=240
    )
    assert completed.returncode == 0, completed.stderr
    return json.loads(completed.stdout.splitlines()[-1])


def pwl_here(capsys: pytest.CaptureFixture[str], *args: str) -> tuple[int, dict[str, Any]]:
    code = main_module.run([*args, "--json"])
    return code, json.loads(capsys.readouterr().out.splitlines()[-1])


def is_up(url: str) -> bool:
    try:
        return httpx.get(f"{url}/api/health", timeout=2).is_success
    except httpx.HTTPError:
        return False


def test_the_server_lifecycle(
    capsys: pytest.CaptureFixture[str], open_ports: set[int], data_dir: Path, tmp_path: Path
) -> None:
    port = free_port()
    open_ports.add(port)
    server = ["--port", str(port), "--data-dir", str(data_dir)]
    paths = AppPaths.for_root(data_dir)

    started = pwl_process("server", "start", *server)
    url = f"http://127.0.0.1:{port}"
    try:
        assert started == {
            "status": "started",
            "url": url,
            "pid": started["pid"],
            "data_dir": str(data_dir),
            "log": str(paths.server_log_file),
        }
        # The pwl process that started it is gone: the server outlives its caller.
        assert pwl_here(capsys, "server", "status", "--data-dir", str(data_dir)) == (
            0,
            {"running": True, "url": url, "pid": started["pid"], "data_dir": str(data_dir)},
        )
        state = json.loads(paths.server_state_file.read_text(encoding="utf-8"))
        assert (state["pid"], state["url"], state["data_dir"]) == (started["pid"], url, str(data_dir))
        assert "Uvicorn running" in paths.server_log_file.read_text(encoding="utf-8")

        code, again = pwl_here(capsys, "server", "start", *server)
        assert (code, again["status"], again["pid"]) == (0, "already_running", started["pid"])

        # The model folders are the backend's (settings.py DEFAULT_MODELS_ROOT), the same for every data dir (read from
        # the server's info: the folders themselves are never listed by the tests).
        folders = httpx.get(f"{url}/api/models/info", timeout=10).json()["model_dirs"]
        assert folders == {kind: str(DEFAULT_MODELS_ROOT / folder) for kind, folder in MODEL_KIND_SUBDIRS.items()}

        code, rosa = pwl_here(capsys, "characters", "upsert", "--key", "il:look:test", "--name", "Test", "--data-dir", str(data_dir))
        assert (code, rosa["created"]) == (0, True)
        saved = json.loads(paths.characters_file.read_text(encoding="utf-8"))
        assert [(item["id"], item["key"]) for item in saved["items"]] == [(rosa["id"], "il:look:test")]

        other = tmp_path / "other-data"
        code, refused = pwl_here(capsys, "server", "start", "--port", str(port), "--data-dir", str(other))
        assert (code, refused["error"]) == (4, "failed")
        assert "another data dir" in refused["message"]

        # A state file naming the server's pid with another creation time is not this process: never stopped.
        other_paths = AppPaths.for_root(other.resolve())
        other_paths.server_state_file.parent.mkdir(parents=True)
        other_paths.server_state_file.write_text(json.dumps({**state, "created": 1.0}), encoding="utf-8")
        code, kept = pwl_here(capsys, "server", "stop", "--port", str(port), "--data-dir", str(other))
        assert (code, kept["error"]) == (4, "failed")
        assert is_up(url)
    finally:
        code, stopped = pwl_here(capsys, "server", "stop", *server)

    assert (code, stopped) == (0, {"status": "stopped", "url": url, "pid": started["pid"]})
    assert not is_up(url)
    assert not paths.server_state_file.exists()
    assert not psutil.pid_exists(started["pid"]) or psutil.Process(started["pid"]).status() == psutil.STATUS_ZOMBIE
    assert pwl_here(capsys, "server", "stop", *server) == (0, {"status": "not_running", "url": url})


def test_a_server_that_cannot_start_fails_with_its_log(
    capsys: pytest.CaptureFixture[str], open_ports: set[int], data_dir: Path
) -> None:
    with socket.socket() as taken:  # the port is held by something that is not a Prompt Weaver server
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        port = taken.getsockname()[1]
        open_ports.add(port)

        code, answer = pwl_here(capsys, "server", "start", "--port", str(port), "--wait", "120")

    assert (code, answer["error"]) == (4, "failed")
    assert "The server exited" in answer["message"]
    assert not AppPaths.for_root(data_dir).server_state_file.exists()
    assert os.path.isfile(AppPaths.for_root(data_dir).server_log_file)
