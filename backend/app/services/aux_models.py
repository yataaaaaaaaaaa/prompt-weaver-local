"""Auxiliary model files: the weights features need besides the checkpoint (IP-Adapters and their image encoder, the
ControlNets, the pose estimator and the face detector of the Edit section), pinned on Hugging Face.

Single owner of, for every such file:
- its description (HubFileSpec): Hugging Face repo, pinned revision, path, local file name (ComfyUI conventions), exact
  size and SHA-256, the role that gives its folder, and the other files a ComfyUI install may already hold that serve
  the same purpose (``accepted``: e.g. thibaud's OpenPoseXL2 for the SDXL OpenPose ControlNet);
- its folder: AppPaths' ComfyUI model folders by role (models/ipadapter, models/clip_vision, models/controlnet,
  models/onnx);
- "is it on disk": found through services/local_models.py, the pinned file first, then the accepted ones, in the
  role's folder and its sub-folders: same name and size, or a cached hash match. A file of the right size under
  another name (thibaud's OpenPoseXL2 renamed models/controlnet/xl/pose.safetensors) is "found, verifying": its
  SHA-256 is computed once in the background with progress (services/file_verification.py FileVerifier, a task
  on /ws/tasks), cached, and the next status shows it on disk (or, when it is another file, never offers it again).
  The status never hashes (one stat-only walk per folder and call); installing waits for a running verification;
- installs: missing files are downloaded through services/downloads.py DownloadManager (expected size and SHA-256,
  on_complete records the hash), a running download of the same file is joined, across models too (one download of
  the image encoder serves every IP-Adapter). Hugging Face is public: no header nor token is sent.

AuxModelFiles is that machinery for any list of files; services/ip_adapters.py (the IP-Adapter variants and their
support rule) and AuxModelService (the whole auxiliary catalog, GET /api/aux-models) both use one instance of it.
An auxiliary model (AuxModelSpec) is a set of files with a purpose and, when it is tied to one, a model family.
"""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path

from diffusion_lora_runtime.checkpoint_inspection import pipeline_architecture

from ..schemas import (
    AuxFileRole,
    AuxModel,
    AuxModelFile,
    AuxModelInstallResponse,
    AuxModelPurpose,
    AuxModelStatus,
    ModelArchitecture,
    ReferenceFocus,
)
from ..settings import AppPaths
from .downloads import DownloadManager, DownloadSpec
from .file_verification import FileVerifier
from .local_models import FolderScan, LocalModelFiles


@dataclass(frozen=True)
class AcceptedFile:
    """Another file serving the same purpose as a pinned one, used when a ComfyUI install already holds it (found by
    name and size, or by hash). Never downloaded. (A LocalFileSpec for services/local_models.py.)"""

    id: str
    name: str
    size_bytes: int
    sha256: str


@dataclass(frozen=True)
class HubFileSpec:
    """One downloadable auxiliary file pinned on Hugging Face (also a LocalFileSpec: id, name, size_bytes, sha256).
    ``kind_label`` names it in the download title ("IP-Adapter <name>")."""

    id: str
    role: AuxFileRole
    name: str
    repo: str
    revision: str
    repo_path: str
    size_bytes: int
    sha256: str
    kind_label: str
    accepted: tuple[AcceptedFile, ...] = ()

    @property
    def url(self) -> str:
        return f"https://huggingface.co/{self.repo}/resolve/{self.revision}/{self.repo_path}"

    @property
    def version_id(self) -> str:
        """Version part of the fallback download names (local_models.py: "<stem>-<version id><suffix>")."""
        return self.revision[:12]


@dataclass(frozen=True)
class AuxModelSpec:
    """An auxiliary model: its files, what it is for and the model family it works with (None: any)."""

    id: str
    label: str
    purpose: AuxModelPurpose
    architecture: ModelArchitecture | None
    files: tuple[HubFileSpec, ...]
    focus: ReferenceFocus | None = None


@dataclass(frozen=True)
class AuxModelCatalog:
    models: tuple[AuxModelSpec, ...]

    def model(self, model_id: str) -> AuxModelSpec | None:
        return next((model for model in self.models if model.id == model_id), None)

    def find(
        self, purpose: AuxModelPurpose, architecture: ModelArchitecture | None, focus: ReferenceFocus | None = None
    ) -> AuxModelSpec | None:
        """The model of ``purpose`` for a family (models tied to no family match any)."""
        return next(
            (
                model
                for model in self.models
                if model.purpose == purpose
                and model.architecture in (None, architecture)
                and (focus is None or model.focus == focus)
            ),
            None,
        )


class UnknownAuxModel(LookupError):
    """No auxiliary model with this id (HTTP 404)."""


@dataclass(frozen=True)
class FileState:
    local_path: Path | None  # cheap on-disk check (LocalModelFiles.known_path_in, the pinned file then the accepted)
    task_id: str | None  # running download, or the verification of verifying_path
    verifying_path: Path | None = None  # a same-size candidate being hashed in the background


@dataclass(frozen=True)
class _RunningDownload:
    task_id: str
    dest: Path


ROLE_FOLDERS: dict[AuxFileRole, str] = {
    "adapter": "ip_adapter_dir",
    "image_encoder": "image_encoder_dir",
    "controlnet": "controlnet_dir",
    "annotator": "annotator_dir",
}


class AuxModelFiles:
    """On-disk state and installs of auxiliary files (module docstring). Thread-safe; performs no IO when built."""

    def __init__(
        self,
        *,
        paths: AppPaths,
        local_files: LocalModelFiles,
        downloads: DownloadManager,
        verifier: FileVerifier | None = None,
    ) -> None:
        """`verifier`: verifies same-size candidates in the background (services/container.py shares one); without
        it (narrow unit tests) such candidates are only found by install()."""
        self._paths = paths
        self._local_files = local_files
        self._downloads = downloads
        self._verifier = verifier
        self._lock = threading.Lock()
        # Downloads started by install(), by HubFileSpec.id; ended ones are dropped by _prune_locked().
        self._running: dict[str, _RunningDownload] = {}

    def folder(self, role: AuxFileRole) -> Path:
        return getattr(self._paths, ROLE_FOLDERS[role])

    def folders(self) -> dict[AuxFileRole, Path]:
        return {role: self.folder(role) for role in ROLE_FOLDERS}

    def states(self, files: Iterable[HubFileSpec]) -> dict[str, FileState]:
        """On-disk path (cheap check, never hashes: one stat-only walk per folder), running download, or the running
        verification of a same-size candidate (started here when there is one to check), of every file, by file id."""
        with self._lock:
            task_ids = {file_id: running.task_id for file_id, running in self._prune_locked().items()}
        scans: dict[AuxFileRole, FolderScan] = {}
        states: dict[str, FileState] = {}
        for file in files:
            if file.id in states:
                continue
            scan = scans.get(file.role)
            if scan is None:
                scan = scans[file.role] = self._local_files.scan_in(self.folder(file.role))
            local_path = self._known_path(file, scan)
            task_id = task_ids.get(file.id)
            if local_path is not None or task_id is not None:
                states[file.id] = FileState(local_path=local_path, task_id=task_id)
            else:
                states[file.id] = self._verification(file, scan)
        return states

    def install(self, files: Iterable[HubFileSpec]) -> AuxModelInstallResponse:
        """Downloads the files that are not on disk (full check first: hashes same-size candidates once, the pinned
        file then the accepted ones; a running download of the same file is joined): 'installed' with no task when
        every file is local, else 'downloading' with the task ids, in file order."""
        unique = list({file.id: file for file in files}.values())
        if self._verifier is not None:
            # A running verification hashes the same candidates: wait for it rather than hash them twice.
            for file in unique:
                running = self._verifier.running(file.id)
                if running is not None:
                    self._verifier.wait(running.task_id)
        # Slow (may hash multi-GB same-size candidates, cached by the file hash cache): outside the lock.
        missing = [file for file in unique if self._located_path(file) is None]
        if not missing:
            return AuxModelInstallResponse(state="installed", task_ids=[])
        with self._lock:
            running = self._prune_locked()
            task_ids = [self._start_locked(file, running) for file in missing]
        return AuxModelInstallResponse(state="downloading", task_ids=task_ids)

    # -- internals --------------------------------------------------------------------------------------

    def _known_path(self, file: HubFileSpec, scan: FolderScan | None = None) -> Path | None:
        folder = self.folder(file.role)
        for candidate in (file, *file.accepted):
            path = self._local_files.known_path_in(folder, candidate, scan=scan)
            if path is not None:
                return path
        return None

    def _verification(self, file: HubFileSpec, scan: FolderScan) -> FileState:
        """Not on disk by the cheap check: the running verification of a same-size candidate (the pinned file's,
        then the accepted ones'), else a new one when there is a candidate to check, else nothing."""
        if self._verifier is None:
            return FileState(local_path=None, task_id=None)
        running = self._verifier.running(file.id)
        if running is None:
            candidates = [
                (path, spec.sha256)
                for spec in (file, *file.accepted)
                for path in self._local_files.unverified_in(scan, spec)
                if not self._verifier.is_unreadable(path)
            ]
            if not candidates:
                return FileState(local_path=None, task_id=None)
            task_id = self._verifier.verify(file.id, candidates, f"{file.kind_label} {candidates[0][0].name}")
            running = self._verifier.running(file.id)
            if running is None:  # already ended (a tiny file): the next status reads the cached hash
                return FileState(local_path=self._known_path(file, scan), task_id=None)
            assert running.task_id == task_id
        return FileState(local_path=None, task_id=running.task_id, verifying_path=running.path)

    def _located_path(self, file: HubFileSpec) -> Path | None:
        folder = self.folder(file.role)
        located = self._local_files.locate_in(folder, file, version_id=file.version_id)
        if located is not None:
            return located
        for accepted in file.accepted:
            located = self._local_files.locate_in(folder, accepted)
            if located is not None:
                return located
        return None

    def _start_locked(self, file: HubFileSpec, running: dict[str, _RunningDownload]) -> str:
        """Task id of the download of `file`: the running one, else a new one. Call with the lock held."""
        download = running.get(file.id)
        if download is None:
            # Another running download keeps its destination name: this one takes the next free name.
            dest = self._local_files.target_path_in(
                self.folder(file.role),
                file,
                version_id=file.version_id,
                reserved=[other.dest for other in running.values()],
            )
            spec = DownloadSpec(
                url=file.url,
                dest=dest,
                title=f"{file.kind_label} {file.name}",
                expected_sha256=file.sha256,
                expected_size=file.size_bytes,
            )
            task_id = self._downloads.start(spec, on_complete=self._local_files.remember)
            download = running[file.id] = _RunningDownload(task_id=task_id, dest=dest)
        return download.task_id

    def _prune_locked(self) -> dict[str, _RunningDownload]:
        """The running downloads, after dropping those that ended. Call with the lock held."""
        for file_id, running in list(self._running.items()):
            if not self._downloads.is_active(running.task_id):
                del self._running[file_id]
        return self._running


def file_status(file: HubFileSpec, state: FileState) -> AuxModelFile:
    return AuxModelFile(
        id=file.id,
        role=file.role,
        name=file.name,
        size_bytes=file.size_bytes,
        local_path=str(state.local_path) if state.local_path is not None else None,
        task_id=state.task_id,
        verifying_path=str(state.verifying_path) if state.verifying_path is not None else None,
    )


@dataclass(frozen=True)
class AuxModelResolution:
    """One auxiliary model for a request: ready with the local path of each file (by file id), or why not."""

    model: AuxModelSpec
    ready: bool
    downloading: bool
    paths: dict[str, Path] = field(default_factory=dict)
    missing_bytes: int = 0
    verifying: bool = False  # every missing file has a candidate on disk being checked

    def path(self, file_id: str) -> Path:
        return self.paths[file_id]


ArchitectureDetector = Callable[[str], ModelArchitecture | None]


class AuxModelService:
    """The whole auxiliary catalog: status (GET /api/aux-models), installs (POST /api/aux-models/{id}/install) and the
    local files of a model when every one is on disk (resolve)."""

    def __init__(
        self,
        *,
        files: AuxModelFiles,
        catalog: AuxModelCatalog,
        architecture_of: ArchitectureDetector = pipeline_architecture,
    ) -> None:
        self._files = files
        self._catalog = catalog
        self._architecture_of = architecture_of

    @property
    def catalog(self) -> AuxModelCatalog:
        return self._catalog

    def architecture_of(self, model_path: str) -> ModelArchitecture | None:
        return self._architecture_of(model_path)

    def status(self) -> AuxModelStatus:
        """Every auxiliary model with its files (on disk, downloading) and the folders. Never hashes."""
        states = self._files.states(file for model in self._catalog.models for file in model.files)
        return AuxModelStatus(
            models=[self._model_status(model, states) for model in self._catalog.models],
            folders={role: str(path) for role, path in self._files.folders().items()},
        )

    def install(self, model_id: str) -> AuxModelInstallResponse:
        """Downloads the model's missing files (AuxModelFiles.install). Raises UnknownAuxModel."""
        return self._files.install(self._require(model_id).files)

    def resolve(self, model: AuxModelSpec) -> AuxModelResolution:
        """The model's local files when every one is on disk (cheap check, never hashes); else not ready, downloading
        when every missing file has a running download, with the bytes still to download."""
        states = self._files.states(model.files)
        missing = [file for file in model.files if states[file.id].local_path is None]
        if missing:
            verifying = all(states[file.id].verifying_path is not None for file in missing)
            return AuxModelResolution(
                model=model,
                ready=False,
                downloading=not verifying and all(states[file.id].task_id is not None for file in missing),
                verifying=verifying,
                missing_bytes=sum(
                    file.size_bytes for file in missing if states[file.id].verifying_path is None
                ),
            )
        return AuxModelResolution(
            model=model,
            ready=True,
            downloading=False,
            paths={file.id: states[file.id].local_path for file in model.files},  # type: ignore[misc]
        )

    def _require(self, model_id: str) -> AuxModelSpec:
        model = self._catalog.model(model_id)
        if model is None:
            raise UnknownAuxModel(f"Unknown auxiliary model '{model_id}'.")
        return model

    @staticmethod
    def _model_status(model: AuxModelSpec, states: dict[str, FileState]) -> AuxModel:
        files = [file_status(file, states[file.id]) for file in model.files]
        return AuxModel(
            id=model.id,
            label=model.label,
            purpose=model.purpose,
            architecture=model.architecture,
            focus=model.focus,
            files=files,
            ready=all(file.local_path is not None for file in files),
        )
