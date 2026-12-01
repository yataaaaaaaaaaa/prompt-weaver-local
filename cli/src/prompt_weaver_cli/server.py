"""The headless server: the backend alone (no Electron, no Vite), started by `pwl server start` detached from pwl and
its caller, one per data dir.

- Start: `uv run python run_backend.py --host H --port P` in backend/ (what the launcher runs), with
  PROMPT_WEAVER_DATA_DIR = the data dir; the model folders are the backend's (settings.py DEFAULT_MODELS_ROOT, the same
  for every data dir). On Windows it gets its own hidden console (CREATE_NO_WINDOW: its children open no window
  either), its own process group and, when the caller's job object allows it, leaves that job, so closing the caller
  never stops it; elsewhere, its own session. Its output is appended to AppPaths.server_log_file.
- State: AppPaths.server_state_file (<data dir>/server/server.json, ServerState), written once the process runs.
  `server stop` only stops the process it names, recognized by its pid and creation time (a reused pid is never
  killed), with its children; it never stops a server it did not start (the launcher's, the app's).
- Idempotent: a live server of the data dir (the state's process, or any Prompt Weaver server answering at the URL
  with this data dir) is "already_running"; a server of another data dir at that URL is refused.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import psutil

from .client import BackendClient
from .errors import OperationFailed, OperationTimeout
from .files import write_atomic
from .shared import BACKEND_DIR, DATA_DIR_ENV, AppPaths, load_shared_config, resolve_data_root

STATE_VERSION = 1
DEFAULT_WAIT_S = 120.0
STOP_WAIT_S = 15.0
POLL_S = 0.25
# Two creation times of one process read at different moments differ by rounding only.
_CREATION_TOLERANCE_S = 1.0
_LOG_TAIL_LINES = 12

ClientFactory = Callable[[str], BackendClient]


@dataclass(frozen=True)
class Target:
    """The server pwl talks to: a data dir and the URL of its server."""

    data_dir: Path
    host: str
    port: int

    @property
    def paths(self) -> AppPaths:
        return AppPaths.for_root(self.data_dir)

    @property
    def url(self) -> str:
        return server_url(self.host, self.port)


def server_url(host: str, port: int) -> str:
    connect_host = {"0.0.0.0": "127.0.0.1", "::": "::1"}.get(host, host)
    return f"http://{f'[{connect_host}]' if ':' in connect_host else connect_host}:{port}"


def resolve_target(host: str | None, port: int | None, data_dir: str | None) -> Target:
    """--data-dir, else PROMPT_WEAVER_DATA_DIR, else the app's data dir; --host / --port, else those of the server pwl
    started for that data dir, else config/defaults.json."""
    root = Path(data_dir).expanduser() if data_dir else resolve_data_root()
    root = root.resolve()
    state = read_state(AppPaths.for_root(root).server_state_file)
    shared = load_shared_config()
    return Target(
        data_dir=root,
        host=host or (state.host if state else shared.host),
        port=port or (state.port if state else shared.backendPort),
    )


# ---------------------------------------------------------------------------
# State file
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ServerState:
    pid: int
    created: float
    """Creation time of the process (psutil), with pid its identity."""
    url: str
    host: str
    port: int
    data_dir: str
    log: str
    started_at: str


def read_state(path: Path) -> ServerState | None:
    """The state file, None when absent or unreadable."""
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload.pop("version", None) != STATE_VERSION:
            return None
        return ServerState(**payload)
    except (OSError, ValueError, TypeError):
        return None


def _write_state(path: Path, state: ServerState) -> None:
    write_atomic(path, (json.dumps({"version": STATE_VERSION, **asdict(state)}, indent=2) + "\n").encode("utf-8"))


def _remove_state(path: Path) -> None:
    path.unlink(missing_ok=True)


def _process(state: ServerState) -> psutil.Process | None:
    """The live process the state names (same pid and creation time), else None."""
    try:
        process = psutil.Process(state.pid)
        if abs(process.create_time() - state.created) <= _CREATION_TOLERANCE_S and process.is_running():
            return process
    except psutil.Error:
        pass
    return None


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------


def start(target: Target, clients: ClientFactory, *, wait_s: float = DEFAULT_WAIT_S) -> dict[str, Any]:
    paths = target.paths
    state = read_state(paths.server_state_file)
    if state is not None and _process(state) is not None:
        if state.url != target.url:
            raise OperationFailed(
                f"The server of {target.data_dir} already runs at {state.url} (pid {state.pid}): use that URL, or "
                "`pwl server stop` it first."
            )
        with clients(state.url) as client:
            _wait_until_up(client, None, wait_s, paths.server_log_file)
        return _answer("already_running", state.url, state.pid, target, paths)

    with clients(target.url) as client:
        if client.is_up():
            served = Path(client.data_dir()).resolve()
            if os.path.normcase(served) != os.path.normcase(target.data_dir):
                raise OperationFailed(
                    f"{target.url} is a Prompt Weaver server of another data dir ({served}): give another --port."
                )
            return _answer("already_running", target.url, None, target, paths)

        process = _spawn(target, paths.server_log_file)
        state = ServerState(
            pid=process.pid,
            created=psutil.Process(process.pid).create_time(),
            url=target.url,
            host=target.host,
            port=target.port,
            data_dir=str(target.data_dir),
            log=str(paths.server_log_file),
            started_at=datetime.now(timezone.utc).isoformat(),
        )
        _write_state(paths.server_state_file, state)
        try:
            _wait_until_up(client, process, wait_s, paths.server_log_file)
        except OperationFailed:
            _remove_state(paths.server_state_file)
            raise
    return _answer("started", target.url, process.pid, target, paths)


def status(target: Target, clients: ClientFactory) -> dict[str, Any]:
    state = read_state(target.paths.server_state_file)
    with clients(target.url) as client:
        running = client.is_up()
    pid = state.pid if state is not None and state.url == target.url and _process(state) is not None else None
    return {"running": running, "url": target.url, "pid": pid, "data_dir": str(target.data_dir)}


def stop(target: Target, clients: ClientFactory) -> dict[str, Any]:
    paths = target.paths
    state = read_state(paths.server_state_file)
    process = _process(state) if state is not None else None
    if state is None or process is None:
        _remove_state(paths.server_state_file)
        with clients(target.url) as client:
            if client.is_up():
                raise OperationFailed(
                    f"The server at {target.url} was not started by `pwl server start` for {target.data_dir}: stop it "
                    "where it was started."
                )
        return {"status": "not_running", "url": target.url}

    with clients(state.url) as client:
        client.cancel_generation()
        _kill_tree(process)
        deadline = time.monotonic() + STOP_WAIT_S
        while client.is_up() and time.monotonic() < deadline:
            time.sleep(POLL_S)
    _remove_state(paths.server_state_file)
    return {"status": "stopped", "url": state.url, "pid": state.pid}


def _answer(status_: str, url: str, pid: int | None, target: Target, paths: AppPaths) -> dict[str, Any]:
    return {"status": status_, "url": url, "pid": pid, "data_dir": str(target.data_dir), "log": str(paths.server_log_file)}


# ---------------------------------------------------------------------------
# Processes
# ---------------------------------------------------------------------------


def backend_command(target: Target) -> list[str]:
    uv = os.environ.get("UV") or shutil.which("uv")
    if not uv:
        raise OperationFailed("uv was not found (it runs the backend): install it, or put it on PATH.")
    return [uv, "run", "python", "run_backend.py", "--host", target.host, "--port", str(target.port)]


def _spawn(target: Target, log_file: Path) -> subprocess.Popen[bytes]:
    command = backend_command(target)
    env = {name: value for name, value in os.environ.items() if name != "VIRTUAL_ENV"}  # uv: backend/.venv
    env[DATA_DIR_ENV] = str(target.data_dir)
    env["PYTHONUNBUFFERED"] = "1"
    log_file.parent.mkdir(parents=True, exist_ok=True)
    with open(log_file, "ab") as log:
        stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
        log.write(f"\n--- {stamp} pwl server start: {target.url}, data dir {target.data_dir}\n".encode())
        log.flush()
        options: dict[str, Any] = {
            "cwd": BACKEND_DIR,
            "env": env,
            "stdin": subprocess.DEVNULL,
            "stdout": log,
            "stderr": subprocess.STDOUT,
        }
        if sys.platform != "win32":
            return subprocess.Popen(command, start_new_session=True, **options)
        flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            return subprocess.Popen(command, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **options)
        except PermissionError:  # the caller's job object refuses breakaway: start inside it
            return subprocess.Popen(command, creationflags=flags, **options)


def _wait_until_up(
    client: BackendClient, process: subprocess.Popen[bytes] | None, wait_s: float, log_file: Path
) -> None:
    """Until /api/health answers. Raises OperationFailed when `process` exits first, OperationTimeout after `wait_s`."""
    deadline = time.monotonic() + wait_s
    while True:
        if process is not None and process.poll() is not None:
            raise OperationFailed(f"The server exited (code {process.returncode}):\n{_log_tail(log_file)}")
        if client.is_up():
            return
        if time.monotonic() >= deadline:
            raise OperationTimeout(
                f"The server did not answer at {client.url} within {wait_s:g} s (see {log_file}); it may still be "
                "starting: `pwl server status`, or `pwl server stop`."
            )
        time.sleep(POLL_S)


def _log_tail(log_file: Path) -> str:
    try:
        lines = log_file.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return f"(no log at {log_file})"
    return "\n".join(lines[-_LOG_TAIL_LINES:])


def _kill_tree(process: psutil.Process) -> None:
    """Stops the process and its children (uv -> python): on Windows there is no signal a hidden console server gets."""
    try:
        members = [*process.children(recursive=True), process]
    except psutil.Error:
        members = [process]
    for member in members:
        try:
            member.kill()
        except psutil.Error:
            pass
    psutil.wait_procs(members, timeout=STOP_WAIT_S)
