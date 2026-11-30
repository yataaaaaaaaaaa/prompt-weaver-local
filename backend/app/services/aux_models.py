"""Auxiliary model files: the weights features need besides the checkpoint (IP-Adapters and their image encoder, the
ControlNets, the pose estimator and the face detector of the Edit section), pinned on Hugging Face.

Single owner of, for every such file:
- its description (HubFileSpec): Hugging Face repo, pinned revision, path, local file name (ComfyUI conventions), exact
  size and SHA-256, the role that gives its folder, and the other files a ComfyUI install may already hold that serve
  the same purpose (``accepted``: e.g. thibaud's OpenPoseXL2 for the SDXL OpenPose ControlNet);
- its folder: AppPaths' ComfyUI model folders by role (models/ipadapter, models/clip_vision, models/controlnet,
  models/onnx);
- "is it on disk": found through services/local_models.py (same name and size, or a cached hash match; the full check
  before installing hashes same-size candidates once), the pinned file first, then the accepted ones;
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
from .local_models import LocalModelFiles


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
    task_id: str | None  # running download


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

    def __init__(self, *, paths: AppPaths, local_files: LocalModelFiles, downloads: DownloadManager) -> None:
        self._paths = paths
        self._local_files = local_files
        self._downloads = downloads
        self._lock = threading.Lock()
        # Downloads started by install(), by HubFileSpec.id; ended ones are dropped by _prune_locked().
        self._running: dict[str, _RunningDownload] = {}

    def folder(self, role: AuxFileRole) -> Path:
        return getattr(self._paths, ROLE_FOLDERS[role])

    def folders(self) -> dict[AuxFileRole, Path]:
        return {role: self.folder(role) for role in ROLE_FOLDERS}

    def states(self, files: Iterable[HubFileSpec]) -> dict[str, FileState]:
        """On-disk path (cheap check, never hashes) and running download of every file, by file id."""
        with self._lock:
            task_ids = {file_id: running.task_id for file_id, running in self._prune_locked().items()}
        states: dict[str, FileState] = {}
        for file in files:
            if file.id not in states:
                states[file.id] = FileState(local_path=self._known_path(file), task_id=task_ids.get(file.id))
        return states

    def install(self, files: Iterable[HubFileSpec]) -> AuxModelInstallResponse:
        """Downloads the files that are not on disk (full check first: hashes same-size candidates once, the pinned
        file then the accepted ones; a running download of the same file is joined): 'installed' with no task when
        every file is local, else 'downloading' with the task ids, in file order."""
        unique = list({file.id: file for file in files}.values())
        # Slow (may hash multi-GB same-size candidates, cached by the file hash cache): outside the lock.
        missing = [file for file in unique if self._located_path(file) is None]
        if not missing:
            return AuxModelInstallResponse(state="installed", task_ids=[])
        with self._lock:
            running = self._prune_locked()
            task_ids = [self._start_locked(file, running) for file in missing]
        return AuxModelInstallResponse(state="downloading", task_ids=task_ids)

    # -- internals --------------------------------------------------------------------------------------

    def _known_path(self, file: HubFileSpec) -> Path | None:
        folder = self.folder(file.role)
        for candidate in (file, *file.accepted):
            path = self._local_files.known_path_in(folder, candidate)
            if path is not None:
                return path
        return None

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
    )


@dataclass(frozen=True)
class AuxModelResolution:
    """One auxiliary model for a request: ready with the local path of each file (by file id), or why not."""

    model: AuxModelSpec
    ready: bool
    downloading: bool
    paths: dict[str, Path] = field(default_factory=dict)
    missing_bytes: int = 0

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
            return AuxModelResolution(
                model=model,
                ready=False,
                downloading=all(states[file.id].task_id is not None for file in missing),
                missing_bytes=sum(file.size_bytes for file in missing),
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
