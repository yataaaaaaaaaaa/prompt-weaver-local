"""The backend's HTTP API as pwl uses it: every request body is a shared schema model (validated before it is sent)
and every answer is parsed with one. Failures become CliErrors: no answer -> ServerUnavailable, an HTTP error ->
OperationFailed with the backend's message, a read timeout -> OperationTimeout."""

from __future__ import annotations

from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from .errors import OperationFailed, OperationTimeout, ServerUnavailable
from .shared import (
    BootstrapResponse,
    Character,
    CharacterCollection,
    CharacterCreateRequest,
    CharacterDraft,
    FileImageSource,
    GenerateRequest,
    GenerationTaskEvent,
    LocalModelIndex,
    ModelKind,
    OutputRecord,
    TaskSnapshot,
)

# Requests other than a generation answer at once; a health probe must fail fast when nothing listens.
REQUEST_TIMEOUT_S = 60.0
HEALTH_TIMEOUT_S = 2.0

_ModelT = TypeVar("_ModelT", bound=BaseModel)


class BackendClient:
    def __init__(self, url: str, *, transport: httpx.BaseTransport | None = None) -> None:
        self.url = url.rstrip("/")
        self._http = httpx.Client(base_url=self.url, transport=transport, timeout=REQUEST_TIMEOUT_S, trust_env=False)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> BackendClient:
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    # -- server ---------------------------------------------------------------------------------------------------

    def is_up(self) -> bool:
        """Whether /api/health answers (never raises)."""
        try:
            return self._http.get("/api/health", timeout=HEALTH_TIMEOUT_S).is_success
        except httpx.HTTPError:
            return False

    def require_up(self) -> None:
        """Raises ServerUnavailable when /api/health does not answer."""
        if not self.is_up():
            raise ServerUnavailable(f"No Prompt Weaver server answers at {self.url}: start it with `pwl server start`.")

    def data_dir(self) -> str:
        """The data dir of the server (GET /api/bootstrap)."""
        return self._get("/api/bootstrap", BootstrapResponse).data_dir

    # -- models and characters ------------------------------------------------------------------------------------

    def local_models(self, kind: ModelKind | None = None) -> LocalModelIndex:
        return self._get("/api/models/local", LocalModelIndex, params={"kind": kind} if kind else None)

    def characters(self) -> CharacterCollection:
        return self._get("/api/characters", CharacterCollection)

    def create_character(self, request: CharacterCreateRequest) -> Character:
        return self._send("POST", "/api/characters", Character, body=request)

    def update_character(self, character_id: str, draft: CharacterDraft) -> Character:
        return self._send("PUT", f"/api/characters/{character_id}", Character, body=draft)

    def add_reference_image(self, character_id: str, path: str) -> Character:
        body = {"source": FileImageSource(kind="file", path=path).model_dump(mode="json")}
        return self._send("POST", f"/api/characters/{character_id}/reference-images", Character, json=body)

    # -- generation -----------------------------------------------------------------------------------------------

    def generate(self, request: GenerateRequest, *, timeout_s: float) -> OutputRecord:
        """POST /api/generate: blocks until the output is saved (at most `timeout_s`: OperationTimeout)."""
        return self._send("POST", "/api/generate", OutputRecord, body=request, timeout=timeout_s)

    def cancel_generation(self) -> None:
        """Best effort: the server cancels its running generation."""
        try:
            self._http.post("/api/generate/cancel", timeout=HEALTH_TIMEOUT_S)
        except httpx.HTTPError:
            pass

    def generation_progress(self) -> GenerationTaskEvent | None:
        """The latest generation event (GET /api/tasks), None when there is none."""
        events = self._get("/api/tasks", TaskSnapshot).events
        return next((event for event in events if isinstance(event, GenerationTaskEvent)), None)

    def output_image(self, output_id: str) -> bytes:
        """The PNG of an output (GET /api/outputs/{id}/image)."""
        return self._request("GET", f"/api/outputs/{output_id}/image").content

    # -- plumbing -------------------------------------------------------------------------------------------------

    def _get(self, path: str, answer: type[_ModelT], *, params: dict[str, Any] | None = None) -> _ModelT:
        return _parsed(answer, self._request("GET", path, params=params))

    def _send(
        self,
        method: str,
        path: str,
        answer: type[_ModelT],
        *,
        body: BaseModel | None = None,
        json: Any = None,
        timeout: float | None = None,
    ) -> _ModelT:
        payload = body.model_dump(mode="json") if body is not None else json
        return _parsed(answer, self._request(method, path, json=payload, timeout=timeout))

    def _request(self, method: str, path: str, *, timeout: float | None = None, **kwargs: Any) -> httpx.Response:
        try:
            response = self._http.request(method, path, timeout=timeout or REQUEST_TIMEOUT_S, **kwargs)
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise ServerUnavailable(f"No Prompt Weaver server answers at {self.url} ({exc}).") from exc
        except httpx.TimeoutException as exc:
            raise OperationTimeout(f"{method} {path} did not answer in time.") from exc
        except httpx.HTTPError as exc:
            raise OperationFailed(f"{method} {path} failed: {exc}.") from exc
        if not response.is_success:
            raise OperationFailed(f"{method} {path}: HTTP {response.status_code}: {_detail(response)}")
        return response


def _parsed(answer: type[_ModelT], response: httpx.Response) -> _ModelT:
    """The answer as its shared schema model. Raises OperationFailed for an answer of another shape (another version of
    the backend)."""
    try:
        return answer.model_validate(response.json())
    except (ValueError, ValidationError) as exc:
        raise OperationFailed(f"Unexpected answer from {response.request.url} (not a {answer.__name__}): {exc}") from exc


def _detail(response: httpx.Response) -> str:
    """The backend's error message (FastAPI `detail`; validation errors joined), else the body's start."""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        return response.text[:300]
    if isinstance(detail, list):
        return "; ".join(f"{'.'.join(str(part) for part in item.get('loc', []))}: {item.get('msg')}" for item in detail)
    return str(detail)
