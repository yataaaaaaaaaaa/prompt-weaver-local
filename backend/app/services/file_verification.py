"""Background verification of files already on disk: the SHA-256 of a same-size candidate (a pinned file renamed or
moved by the user, e.g. ComfyUI's models/controlnet/xl/pose.safetensors) computed once, off the request threads, with
progress, and kept in the file hash cache (services/file_hashes.py) so every later on-disk check finds it for free.

Contract:
- verify(key, candidates, title) -> task id: hashes the candidates ((path, expected SHA-256) pairs) in order, on one
  worker thread (hashing is disk-bound: one file at a time), until one matches. A second verify() of a running key
  joins its job. Callers (services/aux_models.py) offer only candidates whose hash is not cached yet.
- Progress: DownloadTaskEvent(stage "verifying", title, current / total = bytes of the candidate being hashed)
  through TaskHub.publish (throttled to one event per progress_interval_s, plus the first), then exactly one
  terminal event: "complete" (the message says whether a candidate matched), "error" (no candidate matched and one
  could not be read) or "cancelled" (shutdown).
- running(key): the task id and the candidate being hashed of a running job, or None.
- A candidate that could not be read is not offered again (is_unreadable) until its size or mtime changes, so a
  status call never starts the same failing job again.
- wait(task_id, timeout): blocks until that job ended (an install waits for the verification instead of hashing the
  same file a second time).
- shutdown() (app lifespan): stops the running job between chunks and waits for the worker.

Task ids are "verify-<12 hex>". Messages never contain paths (only file names).
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from concurrent import futures
from dataclasses import dataclass, field
from pathlib import Path

from ..schemas import DownloadStage, DownloadTaskEvent
from .file_hashes import FileHashCache, FileSignature, file_signature, path_key
from .task_hub import TaskHub

logger = logging.getLogger(__name__)

VERIFYING_MESSAGE = "Checking the file already on disk"
VERIFIED_MESSAGE = "Found on disk"
NOT_MATCHING_MESSAGE = "The file on disk is another file"
UNREADABLE_MESSAGE = "The file on disk could not be read"
VERIFY_CANCELLED_MESSAGE = "Check cancelled"


class _Stopped(Exception):
    """Raised from the progress callback to stop hashing at shutdown."""


@dataclass
class _Job:
    task_id: str
    key: str
    title: str
    candidates: tuple[tuple[Path, str], ...]
    done: threading.Event = field(default_factory=threading.Event)
    current: Path | None = None
    future: futures.Future[None] | None = None


@dataclass(frozen=True)
class RunningVerification:
    task_id: str
    path: Path


class FileVerifier:
    def __init__(self, *, hashes: FileHashCache, tasks: TaskHub, progress_interval_s: float = 0.25) -> None:
        """Performs no IO and starts no thread (the worker starts with the first job)."""
        self._hashes = hashes
        self._tasks = tasks
        self._progress_interval_s = progress_interval_s
        self._lock = threading.Lock()
        self._jobs: dict[str, _Job] = {}  # by key, until the job ended
        self._by_task: dict[str, _Job] = {}
        self._unreadable: dict[str, FileSignature] = {}  # path_key -> signature when it could not be read
        self._stopping = threading.Event()
        self._executor: futures.ThreadPoolExecutor | None = None

    def verify(self, key: str, candidates: list[tuple[Path, str]], title: str) -> str:
        """Task id of the verification of `candidates` for `key` (module docstring): the running one, else a new
        one. `candidates` must not be empty."""
        if not candidates:
            raise ValueError("Nothing to verify.")
        with self._lock:
            job = self._jobs.get(key)
            if job is not None:
                return job.task_id
            job = _Job(task_id=f"verify-{uuid.uuid4().hex[:12]}", key=key, title=title, candidates=tuple(candidates))
            job.current = job.candidates[0][0]
            self._jobs[key] = job
            self._by_task[job.task_id] = job
            if self._executor is None:
                self._executor = futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="verify")
            executor = self._executor
        self._publish(job, "verifying", 0, _size_of(job.current))
        job.future = executor.submit(self._run, job)
        return job.task_id

    def running(self, key: str) -> RunningVerification | None:
        with self._lock:
            job = self._jobs.get(key)
            if job is None or job.current is None:
                return None
            return RunningVerification(task_id=job.task_id, path=job.current)

    def is_unreadable(self, path: Path) -> bool:
        """The file could not be read by an earlier verification and has not changed since."""
        with self._lock:
            signature = self._unreadable.get(path_key(path))
        return signature is not None and file_signature(path) == signature

    def wait(self, task_id: str, timeout: float | None = None) -> bool:
        """Blocks until the job of `task_id` ended (True), or `timeout` passed (False). True for an unknown task."""
        with self._lock:
            job = self._by_task.get(task_id)
        return True if job is None else job.done.wait(timeout)

    def shutdown(self, timeout: float | None = 10.0) -> None:
        self._stopping.set()
        with self._lock:
            executor, self._executor = self._executor, None
        if executor is None:
            return
        executor.shutdown(wait=False, cancel_futures=True)
        with self._lock:
            jobs = list(self._by_task.values())
        deadline = None if timeout is None else time.monotonic() + timeout
        for job in jobs:
            if job.future is not None and job.future.cancelled():
                self._end(job, "cancelled", VERIFY_CANCELLED_MESSAGE)  # never started
                continue
            remaining = None if deadline is None else max(0.0, deadline - time.monotonic())
            job.done.wait(remaining)

    # -- internals --------------------------------------------------------------------------------------------

    def _run(self, job: _Job) -> None:
        unreadable = False
        stage: DownloadStage = "complete"
        message = NOT_MATCHING_MESSAGE
        try:
            for path, expected in job.candidates:
                signature = file_signature(path)
                if signature is None:
                    continue
                with self._lock:
                    job.current = path
                if self._hash_matches(job, path, signature, expected):
                    message = VERIFIED_MESSAGE
                    break
                if self.is_unreadable(path):
                    unreadable = True
            else:
                if unreadable:
                    stage, message = "error", UNREADABLE_MESSAGE
        except _Stopped:
            stage, message = "cancelled", VERIFY_CANCELLED_MESSAGE
        except Exception:  # noqa: BLE001 - a worker must always end its task
            logger.exception("Verification %s failed", job.task_id)
            stage, message = "error", UNREADABLE_MESSAGE
        finally:
            self._end(job, stage, message)

    def _end(self, job: _Job, stage: DownloadStage, message: str) -> None:
        with self._lock:
            self._jobs.pop(job.key, None)
            self._by_task.pop(job.task_id, None)
        self._publish(job, stage, 0, 0, message)
        job.done.set()

    def _hash_matches(self, job: _Job, path: Path, signature: FileSignature, expected: str) -> bool:
        total = signature.size
        self._publish(job, "verifying", 0, total)
        last = time.monotonic()

        def progress(done: int) -> None:
            nonlocal last
            if self._stopping.is_set():
                raise _Stopped
            now = time.monotonic()
            if now - last >= self._progress_interval_s:
                last = now
                self._publish(job, "verifying", done, total)

        try:
            return self._hashes.sha256(path, on_progress=progress) == expected
        except OSError:
            logger.warning("Could not read %s to verify it", path.name, exc_info=True)
            with self._lock:
                self._unreadable[path_key(path)] = signature
            return False

    def _publish(self, job: _Job, stage: DownloadStage, current: int, total: int, message: str = VERIFYING_MESSAGE) -> None:
        self._tasks.publish(
            DownloadTaskEvent(
                task_id=job.task_id, title=job.title, stage=stage, message=message, current=current, total=total
            )
        )


def _size_of(path: Path | None) -> int:
    signature = file_signature(path) if path is not None else None
    return signature.size if signature is not None else 0
