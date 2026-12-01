"""Shared fixtures. Every test runs with PROMPT_WEAVER_DATA_DIR in a temp dir (never the user's data dir) and with the
real network closed: a real HTTP request may only reach a loopback port a test opened (`open_ports`), so nothing can
talk to the user's own server. Commands run in process (`pwl`) against the fake backend (tests/fake_backend.py)."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest

from fake_backend import FakeBackend
from prompt_weaver_cli import main as main_module
from prompt_weaver_cli.shared import DATA_DIR_ENV


@pytest.fixture(autouse=True)
def data_dir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    path = tmp_path / "data"
    monkeypatch.setenv(DATA_DIR_ENV, str(path))
    return path.resolve()


@pytest.fixture(autouse=True)
def open_ports(monkeypatch: pytest.MonkeyPatch) -> set[int]:
    """The loopback ports real requests may reach (a test adds the port of the server it starts)."""
    allowed: set[int] = set()
    real = httpx.HTTPTransport.handle_request

    def guarded(self: httpx.HTTPTransport, request: httpx.Request) -> httpx.Response:
        if request.url.host not in {"127.0.0.1", "localhost", "::1"} or request.url.port not in allowed:
            raise AssertionError(f"Tests must not reach {request.url}")
        return real(self, request)

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", guarded)
    return allowed


@pytest.fixture()
def fake(data_dir: Path, tmp_path: Path) -> FakeBackend:
    return FakeBackend(data_dir, tmp_path / "models")


@dataclass(frozen=True)
class Outcome:
    code: int
    stdout: str
    stderr: str

    @property
    def answer(self) -> dict[str, Any]:
        """The JSON object of the last stdout line."""
        return json.loads(self.stdout.splitlines()[-1])


Pwl = Callable[..., Outcome]


@pytest.fixture()
def pwl(fake: FakeBackend, capsys: pytest.CaptureFixture[str]) -> Pwl:
    """Runs `pwl <args> --json` in process against the fake backend."""

    def run(*args: str, json_output: bool = True) -> Outcome:
        argv = [*args, "--json"] if json_output else list(args)
        code = main_module.run(argv, clients=fake.clients)
        captured = capsys.readouterr()
        return Outcome(code=code, stdout=captured.out, stderr=captured.err)

    return run
