"""Background verification of files already on disk (app/services/file_verification.py) and its use by the auxiliary
catalog: a renamed copy of a pinned file (ComfyUI's models/controlnet/xl/pose.safetensors, thibaud's OpenPoseXL2) is
"found, verifying" at once, hashed once off the request thread with progress, cached, then on disk; the status never
hashes on the request thread; another file of the same size is checked once and never offered again."""

from __future__ import annotations

import threading
from pathlib import Path

import pytest

from app.schemas import DownloadTaskEvent
from app.services.aux_models import AuxModelFiles, AuxModelService
from app.services.container import FILE_HASH_CACHE_NAME
from app.services.file_hashes import FileHashCache, sha256_file
from app.services.file_verification import NOT_MATCHING_MESSAGE, VERIFIED_MESSAGE, FileVerifier
from app.services.local_models import LocalModelFiles
from app.services.task_hub import TaskHub
from app.settings import AppPaths
from support import (
    ACCEPTED_CONTROLNET_CONTENT,
    TINY_AUX_CATALOG,
    TINY_CONTROLNET_FILE,
    FakeDownloadManager,
    put_file,
)


def download_events(hub: TaskHub, task_id: str) -> DownloadTaskEvent:
    event = next(event for event in hub.snapshot().events if event.task_id == task_id)
    assert isinstance(event, DownloadTaskEvent)
    return event


def wait_ended(verifier: FileVerifier, task_id: str) -> None:
    assert verifier.wait(task_id, timeout=10)


# -- the verifier ------------------------------------------------------------------------------------------------


@pytest.fixture()
def hub() -> TaskHub:
    return TaskHub()


@pytest.fixture()
def hashes(app_paths: AppPaths) -> FileHashCache:
    return FileHashCache(app_paths.cache_dir / FILE_HASH_CACHE_NAME)


def test_a_matching_candidate_is_hashed_once_and_cached(tmp_path: Path, hub: TaskHub, hashes: FileHashCache) -> None:
    other = put_file(tmp_path / "other.bin", b"x" * 64)
    wanted = put_file(tmp_path / "wanted.bin", b"y" * 64)
    verifier = FileVerifier(hashes=hashes, tasks=hub, progress_interval_s=0)
    try:
        task_id = verifier.verify("file-1", [(other, sha256_file(wanted)), (wanted, sha256_file(wanted))], "ControlNet x")
        assert task_id.startswith("verify-")
        wait_ended(verifier, task_id)
        event = download_events(hub, task_id)
        assert (event.stage, event.message, event.title) == ("complete", VERIFIED_MESSAGE, "ControlNet x")
        assert hashes.cached_sha256(wanted) == sha256_file(wanted)
        assert hashes.cached_sha256(other) is not None  # a mismatch is remembered too: never hashed again
        assert verifier.running("file-1") is None
    finally:
        verifier.shutdown()


def test_no_match_completes_with_why(tmp_path: Path, hub: TaskHub, hashes: FileHashCache) -> None:
    other = put_file(tmp_path / "other.bin", b"x" * 64)
    verifier = FileVerifier(hashes=hashes, tasks=hub)
    try:
        task_id = verifier.verify("file-1", [(other, "0" * 64)], "t")
        wait_ended(verifier, task_id)
        assert (download_events(hub, task_id).stage, download_events(hub, task_id).message) == ("complete", NOT_MATCHING_MESSAGE)
    finally:
        verifier.shutdown()


def test_a_running_job_is_joined_and_reports_progress(tmp_path: Path, hub: TaskHub, hashes: FileHashCache) -> None:
    big = put_file(tmp_path / "big.bin", b"z" * (3 * 1024 * 1024))
    gate = threading.Event()
    seen: list[DownloadTaskEvent] = []
    real_publish = hub.publish

    def publish(event):  # records the verification's events, holds the worker at its first progress
        if isinstance(event, DownloadTaskEvent):
            seen.append(event)
        real_publish(event)

    hub.publish = publish  # type: ignore[method-assign]
    verifier = FileVerifier(hashes=hashes, tasks=hub, progress_interval_s=0)
    original = hashes.sha256

    def slow_sha256(path: Path, *, on_progress=None) -> str:
        gate.wait(5)
        return original(path, on_progress=on_progress)

    hashes.sha256 = slow_sha256  # type: ignore[method-assign]
    try:
        first = verifier.verify("file-1", [(big, sha256_file(big))], "Big big.bin")
        assert verifier.verify("file-1", [(big, sha256_file(big))], "Big big.bin") == first
        running = verifier.running("file-1")
        assert running is not None and (running.task_id, running.path) == (first, big)
        gate.set()
        wait_ended(verifier, first)
    finally:
        verifier.shutdown()
    stages = [event.stage for event in seen]
    assert stages[0] == "verifying" and stages[-1] == "complete"
    assert any(event.stage == "verifying" and event.current > 0 for event in seen)
    assert all(event.total == big.stat().st_size for event in seen if event.stage == "verifying")


def test_an_unreadable_candidate_is_not_offered_again(tmp_path: Path, hub: TaskHub, hashes: FileHashCache) -> None:
    locked = put_file(tmp_path / "locked.bin", b"q" * 32)
    verifier = FileVerifier(hashes=hashes, tasks=hub)

    def fail(path: Path, *, on_progress=None) -> str:
        raise PermissionError("in use")

    hashes.sha256 = fail  # type: ignore[method-assign]
    try:
        task_id = verifier.verify("file-1", [(locked, "0" * 64)], "t")
        wait_ended(verifier, task_id)
        assert download_events(hub, task_id).stage == "error"
        assert verifier.is_unreadable(locked)
        put_file(locked, b"r" * 33)  # changed: worth another look
        assert not verifier.is_unreadable(locked)
    finally:
        verifier.shutdown()


def test_shutdown_cancels_a_running_check(tmp_path: Path, hub: TaskHub, hashes: FileHashCache) -> None:
    big = put_file(tmp_path / "big.bin", b"z" * (9 * 1024 * 1024))
    started = threading.Event()
    verifier = FileVerifier(hashes=hashes, tasks=hub, progress_interval_s=0)
    original = hashes.sha256

    def slow(path: Path, *, on_progress=None) -> str:
        def progress(done: int) -> None:
            started.set()
            threading.Event().wait(0.05)
            on_progress(done)

        return original(path, on_progress=progress)

    hashes.sha256 = slow  # type: ignore[method-assign]
    task_id = verifier.verify("file-1", [(big, "0" * 64)], "t")
    assert started.wait(5)
    verifier.shutdown(timeout=10)
    assert download_events(hub, task_id).stage == "cancelled"
    assert hashes.cached_sha256(big) is None


# -- the auxiliary catalog ------------------------------------------------------------------------------------------


@pytest.fixture()
def verifier(hub: TaskHub, hashes: FileHashCache):
    verifier = FileVerifier(hashes=hashes, tasks=hub)
    yield verifier
    verifier.shutdown()


@pytest.fixture()
def downloads() -> FakeDownloadManager:
    return FakeDownloadManager()


@pytest.fixture()
def service(app_paths: AppPaths, hashes: FileHashCache, downloads: FakeDownloadManager, verifier: FileVerifier) -> AuxModelService:
    local_files = LocalModelFiles(paths=app_paths, hashes=hashes)
    files = AuxModelFiles(paths=app_paths, local_files=local_files, downloads=downloads, verifier=verifier)  # type: ignore[arg-type]
    return AuxModelService(files=files, catalog=TINY_AUX_CATALOG, architecture_of=lambda path: "sdxl")


def controlnet_file(service: AuxModelService):
    return next(model for model in service.status().models if model.id == "controlnet-openpose-sdxl").files[0]


def hold(verifier: FileVerifier) -> threading.Event:
    """Holds the worker before it hashes, so a status call sees the check running; set the event to go on."""
    gate = threading.Event()
    real = verifier._hash_matches  # noqa: SLF001

    def held(*args, **kwargs):
        gate.wait(5)
        return real(*args, **kwargs)

    verifier._hash_matches = held  # type: ignore[method-assign]  # noqa: SLF001
    return gate


def test_a_renamed_accepted_file_in_a_sub_folder_is_verified_in_the_background(
    service: AuxModelService,
    app_paths: AppPaths,
    verifier: FileVerifier,
    downloads: FakeDownloadManager,
    hash_calls: list[Path],
    hub: TaskHub,
) -> None:
    # thibaud's OpenPoseXL2, renamed, in a sub-folder: ComfyUI's models/controlnet/xl/pose.safetensors.
    gate = hold(verifier)
    pose = put_file(app_paths.controlnet_dir / "xl" / "pose.safetensors", ACCEPTED_CONTROLNET_CONTENT)
    controlnet = TINY_AUX_CATALOG.model("controlnet-openpose-sdxl")

    file = controlnet_file(service)
    assert (file.local_path, file.verifying_path) == (None, str(pose))
    assert file.task_id is not None and file.task_id.startswith("verify-")
    event = download_events(hub, file.task_id)
    assert (event.stage, event.title, event.total) == ("verifying", "ControlNet pose.safetensors", pose.stat().st_size)
    resolution = service.resolve(controlnet)
    assert (resolution.ready, resolution.verifying, resolution.downloading, resolution.missing_bytes) == (False, True, False, 0)
    assert controlnet_file(service).task_id == file.task_id  # joined, not started twice
    assert hash_calls == []  # nothing hashed by the status calls

    gate.set()
    wait_ended(verifier, file.task_id)
    assert hash_calls == [pose]  # once, on the worker
    file = controlnet_file(service)
    assert (file.local_path, file.verifying_path, file.task_id) == (str(pose), None, None)
    assert service.resolve(controlnet).paths == {TINY_CONTROLNET_FILE.id: pose}
    assert service.install("controlnet-openpose-sdxl").state == "installed" and downloads.started == []
    assert hash_calls == [pose]


def test_a_same_size_other_file_is_checked_once_then_install_is_offered(
    service: AuxModelService, app_paths: AppPaths, verifier: FileVerifier, hash_calls: list[Path]
) -> None:
    # Another ControlNet of the same size (ComfyUI's canny vs openpose fp16 files share theirs).
    gate = hold(verifier)
    other = put_file(app_paths.controlnet_dir / "xl" / "canny.safetensors", b"#" * len(ACCEPTED_CONTROLNET_CONTENT))
    file = controlnet_file(service)
    assert file.verifying_path == str(other)
    gate.set()
    wait_ended(verifier, file.task_id)

    file = controlnet_file(service)
    assert (file.local_path, file.verifying_path, file.task_id) == (None, None, None)
    resolution = service.resolve(TINY_AUX_CATALOG.model("controlnet-openpose-sdxl"))
    assert (resolution.verifying, resolution.missing_bytes) == (False, TINY_CONTROLNET_FILE.size_bytes)
    assert hash_calls == [other]


def test_a_same_named_file_in_a_sub_folder_needs_no_check(
    service: AuxModelService, app_paths: AppPaths, hash_calls: list[Path]
) -> None:
    # webui's ControlNet under its own name in models/controlnet/1.5 (an accepted file), found at once.
    named = put_file(app_paths.controlnet_dir / "1.5" / "OpenPoseXL2.safetensors", ACCEPTED_CONTROLNET_CONTENT)
    file = controlnet_file(service)
    assert (file.local_path, file.verifying_path, file.task_id) == (str(named), None, None)
    assert hash_calls == []


def test_install_waits_for_a_running_verification(
    service: AuxModelService, app_paths: AppPaths, verifier: FileVerifier, downloads: FakeDownloadManager, hash_calls: list[Path]
) -> None:
    gate = hold(verifier)
    pose = put_file(app_paths.controlnet_dir / "xl" / "pose.safetensors", ACCEPTED_CONTROLNET_CONTENT)
    assert controlnet_file(service).verifying_path == str(pose)
    threading.Timer(0.2, gate.set).start()
    assert service.install("controlnet-openpose-sdxl").state == "installed"
    assert downloads.started == [] and hash_calls == [pose]
