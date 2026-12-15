"""The LoRA index: every LoRA file of the LoRA folders, kept current cheaply, for the LoRA picker (POST /api/loras/scan),
the model listing (GET /api/models/local, `pwl models list`) and the ranking of the proposals by use.

Folders (folders()): the app's own LoRA folder first (AppPaths.prompt_lora_dir: the model folder of LoRAs, where
downloads land and inline <lora:name> tags resolve), then the user's own (BackendSettingsStore.lora_folders, set with
set_folders: absolute paths of existing folders, the app's folder and duplicates dropped). A missing folder has no
files.

A scan (scan()) walks every folder recursively with os.scandir (on Windows the size and modification time of each
entry come with the directory listing: no system call per file) and lists the files with a LoRA suffix
(MODEL_FILE_SUFFIXES["lora"]; the '.part' files of running downloads have another one). A file found under two folders
(one inside the other) is listed once, under the first; a directory reached twice (a link) is walked once. A file's
signature is its size and modification time plus those of its companion files (same name, another extension:
`x.civitai.info`, `x.json`, `x.txt`, `x.preview.png`); only a new file or one whose signature changed since the last
scan is read (read_facts), several at a time, so a rescan of an unchanged folder of thousands of files only lists it.
Records of files no longer there are dropped: a library LoRA naming such a file is answered missing (check_paths), never
removed from anything.

Persisted in AppPaths.lora_index_file (derived data, safe to delete: the next scan reads every file again and the use
counts start again), written only when something changed:
    {"version": 1, "files": {"<path>": {"size", "mtime_ns", "companions": [[name, size, mtime_ns], ...], "architecture",
     "use_count", "last_used_at"}}}

Use (record_use): GenerationService names the LoRA files of every generation; their use_count and last_used_at rank the
picker's proposals.

Extension point (what the next fields read, e.g. a LoRA's tags or trigger words): add the field to LoraFacts, read it
in read_facts (from the file's header and its companion files, whose changes the signature already watches), add it to
LoraIndexEntry (schemas.py) and to _record_from_json / _record_json, and bump INDEX_FORMAT_VERSION so every file is
read once again.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time
from collections.abc import Iterable, Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, get_args

from ..schemas import LocalModelFile, LoraFolder, LoraIndex, LoraIndexEntry, LoraScanRequest, ModelArchitecture
from ..settings import MODEL_FILE_SUFFIXES, AppPaths
from .backend_settings import BackendSettingsStore
from .file_hashes import path_key
from .json_files import read_resilient_json, write_json_atomic
from .runtime_adapter import SafetensorsHeaderError, pipeline_architecture, read_safetensors_keys

logger = logging.getLogger(__name__)

INDEX_FORMAT_VERSION = 1
LORA_SUFFIXES = MODEL_FILE_SUFFIXES["lora"]
_SAFETENSORS_SUFFIX = ".safetensors"
# Files read at once by a scan (reading is IO-bound: a LoRA's header is read, never its tensors).
_READ_WORKERS = 8
_ARCHITECTURES: frozenset[str] = frozenset(get_args(ModelArchitecture))

# The family a LoRA was made for, from its tensor names (sd-scripts, LyCORIS, diffusers and PEFT layouts); the first
# rule that applies (lora_family):
# 1. another family's layout (Flux, SD 3: double / single / joint blocks, a transformer instead of a UNet): unknown;
_OTHER_FAMILY_KEYS = re.compile(r"double_blocks|single_blocks|single_transformer_blocks|joint_blocks|^(?:lora_)?transformer[._]")
# 2. SDXL: its second text encoder (or the first one under its SDXL name), sd-scripts' SDXL UNet names (the original
#    input / middle / output blocks), or several transformer blocks in one attention (SD 1.x has one);
_SDXL_KEYS = re.compile(
    r"^(?:lora_te[12]_|te2\.)|text_encoder_2\.|^lora_unet_(?:input_blocks|middle_block|output_blocks)_"
    r"|attentions[._]\d+[._]transformer_blocks[._][1-9]"
)
# 3. SD 1.x: its one text encoder under sd-scripts' name, or a UNet in the diffusers layout (down / mid / up blocks).
_SD15_KEYS = re.compile(r"^lora_te_|^lora_unet_(?:down_blocks|mid_block|up_blocks)_|(?:^|\.)(?:down_blocks|up_blocks)\.\d|(?:^|\.)mid_block\.")


def lora_family(path: Path) -> ModelArchitecture | None:
    """The family a LoRA file was made for, "sd15" or "sdxl", from the tensor names of its safetensors header (the rules
    above; nothing else is read). None when nothing tells: a pickle .pt / .bin (never opened), another family (SD 3,
    Flux), an unreadable file."""
    if path.suffix.casefold() != _SAFETENSORS_SUFFIX:
        return None
    try:
        keys = read_safetensors_keys(path)
    except (OSError, SafetensorsHeaderError):
        return None
    if any(_OTHER_FAMILY_KEYS.search(key) for key in keys):
        return None
    if any(_SDXL_KEYS.search(key) for key in keys):
        return "sdxl"
    if any(_SD15_KEYS.search(key) for key in keys):
        return "sd15"
    return None


@dataclass(frozen=True)
class LoraFacts:
    """What is read from a LoRA file (read_facts), only when it (or a companion file) changed: the extension point of
    the index (see the module docstring)."""

    architecture: ModelArchitecture | None


def read_facts(path: Path) -> LoraFacts:
    return LoraFacts(architecture=lora_family(path))


# (name, size, mtime_ns) of each companion file, sorted by name.
Companions = tuple[tuple[str, int, int], ...]


@dataclass(frozen=True)
class _Found:
    """A LoRA file a walk found."""

    path: str
    key: str  # path_key(path)
    folder: str  # the LoRA folder it was found in
    sub_folder: str  # '/'-separated, '' at the top
    size: int
    mtime_ns: int
    companions: Companions


@dataclass(frozen=True)
class _Record:
    """A file of the index: its signature when it was read, what was read, its use."""

    path: str
    size: int
    mtime_ns: int
    companions: Companions
    facts: LoraFacts
    use_count: int = 0
    last_used_at: str | None = None

    def matches(self, found: _Found) -> bool:
        return (self.size, self.mtime_ns, self.companions) == (found.size, found.mtime_ns, found.companions)


@dataclass(frozen=True)
class _ScanResult:
    folders: list[LoraFolder]
    files: list[tuple[_Found, _Record]]
    read_count: int
    duration_ms: int
    scanned_at: datetime


def _stem_prefixes(name: str) -> Iterator[str]:
    """Every part of `name` before one of its dots, case-folded ('a.b.c' -> 'a', 'a.b'): the stems it may be a
    companion file of."""
    folded = name.casefold()
    index = folded.find(".")
    while index > 0:
        yield folded[:index]
        index = folded.find(".", index + 1)


def _list_directory(directory: str) -> tuple[list[tuple[str, str]], dict[str, tuple[int, int]]]:
    """The sub-directories (name, path) and the regular files (name -> (size, mtime_ns)) of a directory (nothing when it
    cannot be listed; unreadable entries skipped)."""
    directories: list[tuple[str, str]] = []
    files: dict[str, tuple[int, int]] = {}
    try:
        with os.scandir(directory) as entries:
            for entry in entries:
                try:
                    if entry.is_dir():
                        directories.append((entry.name, entry.path))
                    elif entry.is_file():
                        stat = entry.stat()
                        files[entry.name] = (stat.st_size, stat.st_mtime_ns)
                except OSError:
                    continue
    except OSError:
        pass
    return directories, files


def _walk(folder: str, visited: set[str]) -> Iterator[_Found]:
    """The LoRA files of `folder` and its sub-folders, each with its companion files. `visited`: the real paths of the
    directories walked so far (shared by the folders of a scan), so none is walked twice."""
    pending = [(folder, "")]
    while pending:
        directory, sub_folder = pending.pop()
        real = path_key(os.path.realpath(directory))
        if real in visited:
            continue
        visited.add(real)
        directories, files = _list_directory(directory)
        pending.extend((path, f"{sub_folder}/{name}" if sub_folder else name) for name, path in directories)
        by_stem: dict[str, list[str]] = {}
        for name in files:
            for stem in _stem_prefixes(name):
                by_stem.setdefault(stem, []).append(name)
        for name, (size, mtime_ns) in files.items():
            stem, suffix = os.path.splitext(name)
            if suffix.casefold() not in LORA_SUFFIXES or not stem:
                continue
            companions = tuple(
                sorted((other, *files[other]) for other in by_stem.get(stem.casefold(), ()) if other != name)
            )
            path = os.path.join(directory, name)
            yield _Found(
                path=path,
                key=path_key(path),
                folder=folder,
                sub_folder=sub_folder,
                size=size,
                mtime_ns=mtime_ns,
                companions=companions,
            )


def _datetime(mtime_ns: int) -> datetime:
    return datetime.fromtimestamp(mtime_ns / 1e9, tz=timezone.utc)


def _parse_datetime(value: str | None) -> datetime | None:
    if value is None:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def _companions_from_json(value: Any) -> Companions | None:
    if not isinstance(value, list):
        return None
    companions: list[tuple[str, int, int]] = []
    for item in value:
        if not (isinstance(item, list) and len(item) == 3 and isinstance(item[0], str) and _is_int(item[1]) and _is_int(item[2])):
            return None
        companions.append((item[0], item[1], item[2]))
    return tuple(companions)


def _record_from_json(path: Any, value: Any) -> _Record | None:
    """A record of the index file; None when anything is off (the file is then read again)."""
    if not isinstance(path, str) or not isinstance(value, dict):
        return None
    companions = _companions_from_json(value.get("companions"))
    architecture = value.get("architecture")
    last_used_at = value.get("last_used_at")
    if (
        not _is_int(value.get("size"))
        or not _is_int(value.get("mtime_ns"))
        or companions is None
        or (architecture is not None and architecture not in _ARCHITECTURES)
        or not _is_int(value.get("use_count", 0))
        or (last_used_at is not None and _parse_datetime(last_used_at) is None)
    ):
        return None
    return _Record(
        path=path,
        size=value["size"],
        mtime_ns=value["mtime_ns"],
        companions=companions,
        facts=LoraFacts(architecture=architecture),
        use_count=value.get("use_count", 0),
        last_used_at=last_used_at,
    )


def _record_json(record: _Record) -> dict[str, Any]:
    return {
        "size": record.size,
        "mtime_ns": record.mtime_ns,
        "companions": [list(companion) for companion in record.companions],
        "architecture": record.facts.architecture,
        "use_count": record.use_count,
        "last_used_at": record.last_used_at,
    }


def _is_current(record: _Record | None, found: _Found) -> bool:
    return record is not None and record.matches(found)


def _read_all(paths: list[Path]) -> list[LoraFacts]:
    """read_facts of each path, in order, several at a time."""
    if len(paths) <= 1:
        return [read_facts(path) for path in paths]
    with ThreadPoolExecutor(max_workers=_READ_WORKERS, thread_name_prefix="lora-index") as pool:
        return list(pool.map(read_facts, paths))


class LoraFoldersError(ValueError):
    """A LoRA folder that cannot be used (HTTP 422)."""


class LoraIndexService:
    def __init__(self, *, paths: AppPaths, settings: BackendSettingsStore) -> None:
        """Performs no IO: the index file is read on the first scan."""
        self._paths = paths
        self._settings = settings
        self._lock = threading.Lock()
        # path_key -> record; None until read from the index file.
        self._records: dict[str, _Record] | None = None

    # -- folders ---------------------------------------------------------------------------------------------------

    def folder_paths(self) -> list[str]:
        """The folders a scan walks, in order: the app's LoRA folder, then the user's (duplicates dropped)."""
        seen: set[str] = set()
        folders: list[str] = []
        for folder in (str(self._paths.prompt_lora_dir), *self._settings.lora_folders()):
            key = path_key(folder)
            if key not in seen:
                seen.add(key)
                folders.append(folder)
        return folders

    def set_folders(self, folders: Sequence[str]) -> list[str]:
        """Sets the user's own LoRA folders (each an absolute path of an existing folder; the app's folder and duplicates
        are dropped). Raises LoraFoldersError naming the first folder that cannot be used. Answers folder_paths()."""
        kept: list[str] = []
        seen = {path_key(self._paths.prompt_lora_dir)}
        for raw in folders:
            folder = raw.strip()
            if not folder:
                continue
            if not os.path.isabs(folder):
                raise LoraFoldersError(f"'{folder}' is not a full path (start it with a drive, like D:\\LoRAs).")
            if not os.path.isdir(folder):
                raise LoraFoldersError(f"No folder '{folder}' was found.")
            key = path_key(folder)
            if key not in seen:
                seen.add(key)
                kept.append(os.path.normpath(folder))
        self._settings.set_lora_folders(kept)
        return self.folder_paths()

    # -- scanning --------------------------------------------------------------------------------------------------

    def index(self, request: LoraScanRequest) -> LoraIndex:
        """Scans the folders (scan rules: the module docstring) and answers the index, the request's paths that are not
        on disk and the family of its model."""
        result = self._scan()
        return LoraIndex(
            folders=result.folders,
            entries=[self._entry(found, record) for found, record in result.files],
            missing_paths=[path for path in request.check_paths if not os.path.exists(path)],
            model_architecture=pipeline_architecture(request.model_path) if request.model_path else None,
            scanned_at=result.scanned_at,
            read_count=result.read_count,
            duration_ms=result.duration_ms,
        )

    def local_files(self) -> list[LocalModelFile]:
        """The indexed LoRAs as model files (GET /api/models/local): named by their path inside their folder, by name
        (case-insensitive)."""
        files = [
            LocalModelFile(
                kind="lora",
                name=f"{found.sub_folder}/{Path(found.path).name}" if found.sub_folder else Path(found.path).name,
                path=found.path,
                architecture=record.facts.architecture,
            )
            for found, record in self._scan().files
        ]
        return sorted(files, key=lambda model: model.name.casefold())

    def record_use(self, paths: Iterable[str]) -> None:
        """One more use of each indexed file of `paths` (a generation's LoRAs), now. Files not indexed are ignored."""
        now = datetime.now(timezone.utc).isoformat()
        with self._lock:
            records = self._loaded()
            changed = False
            for path in paths:
                key = path_key(path)
                record = records.get(key)
                if record is not None:
                    records[key] = replace(record, use_count=record.use_count + 1, last_used_at=now)
                    changed = True
            if changed:
                self._save(records)

    def _scan(self) -> _ScanResult:
        started = time.perf_counter()
        with self._lock:
            records = self._loaded()
            visited: set[str] = set()
            seen: set[str] = set()
            found_files: list[_Found] = []
            folders: list[LoraFolder] = []
            for index, folder in enumerate(self.folder_paths()):
                in_folder = [found for found in _walk(folder, visited) if found.key not in seen]
                in_folder.sort(key=lambda found: (found.sub_folder.casefold(), Path(found.path).name.casefold()))
                seen.update(found.key for found in in_folder)
                found_files.extend(in_folder)
                folders.append(
                    LoraFolder(path=folder, builtin=index == 0, exists=os.path.isdir(folder), file_count=len(in_folder))
                )

            stale = [found for found in found_files if not _is_current(records.get(found.key), found)]
            for found, facts in zip(stale, _read_all([Path(found.path) for found in stale])):
                previous = records.get(found.key)
                records[found.key] = _Record(
                    path=found.path,
                    size=found.size,
                    mtime_ns=found.mtime_ns,
                    companions=found.companions,
                    facts=facts,
                    use_count=previous.use_count if previous else 0,
                    last_used_at=previous.last_used_at if previous else None,
                )
            gone = set(records) - seen
            for key in gone:
                del records[key]
            if stale or gone:
                self._save(records)
            files = [(found, records[found.key]) for found in found_files]
        return _ScanResult(
            folders=folders,
            files=files,
            read_count=len(stale),
            duration_ms=round((time.perf_counter() - started) * 1000),
            scanned_at=datetime.now(timezone.utc),
        )

    @staticmethod
    def _entry(found: _Found, record: _Record) -> LoraIndexEntry:
        file_name = Path(found.path).name
        return LoraIndexEntry(
            path=found.path,
            name=os.path.splitext(file_name)[0],
            file_name=file_name,
            folder=found.folder,
            sub_folder=found.sub_folder,
            size_bytes=found.size,
            modified_at=_datetime(found.mtime_ns),
            architecture=record.facts.architecture,
            use_count=record.use_count,
            last_used_at=_parse_datetime(record.last_used_at),
        )

    # -- the index file ----------------------------------------------------------------------------------------------

    def _loaded(self) -> dict[str, _Record]:
        """The records, read from the index file on first use. Call with the lock held."""
        if self._records is None:
            self._records = self._read()
        return self._records

    def _read(self) -> dict[str, _Record]:
        try:
            payload = read_resilient_json(self._paths.lora_index_file)
        except OSError:
            logger.warning("Unreadable LoRA index %s; reading every LoRA again", self._paths.lora_index_file, exc_info=True)
            return {}
        if not isinstance(payload, dict) or payload.get("version") != INDEX_FORMAT_VERSION:
            return {}
        raw_files = payload.get("files")
        if not isinstance(raw_files, dict):
            return {}
        records: dict[str, _Record] = {}
        for raw_path, raw_record in raw_files.items():
            record = _record_from_json(raw_path, raw_record)
            if record is not None:
                records[path_key(record.path)] = record
        return records

    def _save(self, records: dict[str, _Record]) -> None:
        payload = {
            "version": INDEX_FORMAT_VERSION,
            "files": {record.path: _record_json(record) for record in records.values()},
        }
        try:
            write_json_atomic(self._paths.lora_index_file, payload)
        except OSError:
            logger.warning("Could not write the LoRA index %s", self._paths.lora_index_file, exc_info=True)
