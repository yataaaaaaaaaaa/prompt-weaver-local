"""The LoRA index (services/lora_index.py): the family rule, the recursive scan of every LoRA folder (sub-folders as
the grouping hint, companion files, suffixes), stat-based rescans (only new or changed files are read), deleted files
(gone from the index, answered missing when checked), the user's own folders, the index file (persisted, rebuilt when
unreadable), the use counts (also from a real generation), the API, the model listing, and a large folder staying
fast."""

from __future__ import annotations

import json
import os
import struct
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.schemas import LoraScanRequest
from app.services.backend_settings import BackendSettingsStore
from app.services.lora_index import INDEX_FORMAT_VERSION, LoraFoldersError, LoraIndexService, lora_family
from app.settings import AppPaths

from support import checkpoint_header, put_file

SD15_KEY = "lora_unet_down_blocks_0_attentions_0_transformer_blocks_0_attn2_to_k.lora_down.weight"
SDXL_KEY = "lora_unet_input_blocks_4_1_transformer_blocks_0_attn2_to_k.lora_down.weight"


def lora_file(path: Path, *keys: str) -> Path:
    """A LoRA-like safetensors file holding only a header with `keys` (what lora_family reads)."""
    return checkpoint_header(path, *keys) if keys else put_file(path)


def service(app_paths: AppPaths) -> LoraIndexService:
    return LoraIndexService(paths=app_paths, settings=BackendSettingsStore(app_paths.settings_file))


def scan(index: LoraIndexService, **request: Any) -> Any:
    return index.index(LoraScanRequest(**request))


def touch(path: Path, seconds: int) -> None:
    """Moves the file's modification time `seconds` later (a changed file, whatever the clock's resolution)."""
    stat = path.stat()
    os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + seconds * 1_000_000_000))


# ---------------------------------------------------------------------------
# The family rule
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("keys", "expected"),
    [
        ([SD15_KEY, "lora_te_text_model_encoder_layers_0_mlp_fc1.lora_down.weight"], "sd15"),
        (["lora_te_text_model_encoder_layers_0_mlp_fc1.lora_down.weight"], "sd15"),
        (["unet.down_blocks.0.attentions.0.transformer_blocks.0.attn2.to_k.lora_A.weight"], "sd15"),
        (["lora_unet_mid_block_attentions_0_proj_in.lora_down.weight"], "sd15"),
        ([SDXL_KEY], "sdxl"),
        (["lora_te1_text_model_encoder_layers_0_mlp_fc1.lora_down.weight"], "sdxl"),
        (["lora_te2_text_model_encoder_layers_0_mlp_fc1.lora_down.weight"], "sdxl"),
        (["text_encoder_2.text_model.encoder.layers.0.self_attn.q_proj.lora_A.weight"], "sdxl"),
        # several transformer blocks in one attention: SDXL, also in the diffusers layout
        (["unet.down_blocks.2.attentions.1.transformer_blocks.9.attn2.to_k.lora_A.weight"], "sdxl"),
        # other families: Flux, SD 3
        (["lora_unet_double_blocks_0_img_attn_proj.lora_down.weight", "lora_te1_x.lora_down.weight"], None),
        (["transformer.transformer_blocks.3.attn.to_k.lora_A.weight"], None),
        (["transformer.single_transformer_blocks.1.attn.to_k.lora_A.weight"], None),
        (["something_else.weight"], None),
        ([], None),
    ],
)
def test_lora_family_reads_the_tensor_names(tmp_path: Path, keys: list[str], expected: str | None) -> None:
    path = checkpoint_header(tmp_path / "lora.safetensors", *keys)

    assert lora_family(path) == expected


def test_lora_family_never_opens_other_files(tmp_path: Path) -> None:
    assert lora_family(put_file(tmp_path / "old.pt", b"\x80\x02 pickle")) is None
    assert lora_family(put_file(tmp_path / "broken.safetensors", b"\x01")) is None
    assert lora_family(tmp_path / "missing.safetensors") is None
    assert lora_family(checkpoint_header(tmp_path / "UPPER.SAFETENSORS", SDXL_KEY)) == "sdxl"


# ---------------------------------------------------------------------------
# Scanning
# ---------------------------------------------------------------------------


def test_a_scan_lists_every_lora_file_with_its_sub_folder(app_paths: AppPaths) -> None:
    loras = app_paths.prompt_lora_dir
    lora_file(loras / "Detail.safetensors", SD15_KEY)
    lora_file(loras / "characters" / "anime" / "lina_portrait.safetensors", SDXL_KEY)
    lora_file(loras / "characters" / "Bob.pt")
    lora_file(loras / "styles" / "flat.bin")
    put_file(loras / "styles" / "flat.civitai.info", b"{}")  # a companion file, not a LoRA
    put_file(loras / "styles" / "notes.txt", b"hello")
    put_file(loras / "big.safetensors.part")  # a running download

    index = scan(service(app_paths))

    assert [(entry.sub_folder, entry.file_name) for entry in index.entries] == [
        ("", "Detail.safetensors"),
        ("characters", "Bob.pt"),
        ("characters/anime", "lina_portrait.safetensors"),
        ("styles", "flat.bin"),
    ]
    lina = index.entries[2]
    assert lina.model_dump(exclude={"modified_at", "size_bytes"}) == {
        "path": str(loras / "characters" / "anime" / "lina_portrait.safetensors"),
        "name": "lina_portrait",
        "file_name": "lina_portrait.safetensors",
        "folder": str(loras),
        "sub_folder": "characters/anime",
        "architecture": "sdxl",
        "use_count": 0,
        "last_used_at": None,
    }
    assert lina.size_bytes == (loras / "characters" / "anime" / "lina_portrait.safetensors").stat().st_size
    assert [entry.architecture for entry in index.entries] == ["sd15", None, "sdxl", None]
    assert [folder.model_dump() for folder in index.folders] == [
        {"path": str(loras), "builtin": True, "exists": True, "file_count": 4}
    ]
    assert index.read_count == 4
    assert index.missing_paths == []
    assert index.model_architecture is None


def test_without_a_lora_folder_the_index_is_empty(app_paths: AppPaths) -> None:
    index = scan(service(app_paths))

    assert index.entries == []
    assert [(folder.exists, folder.file_count) for folder in index.folders] == [(False, 0)]


def test_a_rescan_reads_only_new_and_changed_files(app_paths: AppPaths, monkeypatch: pytest.MonkeyPatch) -> None:
    loras = app_paths.prompt_lora_dir
    first = lora_file(loras / "a.safetensors", SD15_KEY)
    second = lora_file(loras / "sub" / "b.safetensors", SDXL_KEY)
    index = service(app_paths)
    assert scan(index).read_count == 2

    read: list[str] = []
    real = lora_family
    monkeypatch.setattr("app.services.lora_index.lora_family", lambda path: read.append(path.name) or real(path))

    assert scan(index).read_count == 0
    assert read == []

    touch(first, 5)  # changed
    lora_file(loras / "sub" / "c.safetensors", SDXL_KEY)  # new
    put_file(loras / "sub" / "b.civitai.info", b'{"trainedWords": []}')  # a companion of b appears
    result = scan(index)

    assert result.read_count == 3
    assert sorted(read) == ["a.safetensors", "b.safetensors", "c.safetensors"]
    assert [entry.name for entry in result.entries] == ["a", "b", "c"]

    read.clear()
    put_file(loras / "sub" / "b.civitai.info", b'{"trainedWords": ["lina"]}')  # the companion changes
    touch(loras / "sub" / "b.civitai.info", 9)
    assert scan(index).read_count == 1
    assert read == ["b.safetensors"]
    assert second.exists()


def test_a_deleted_file_leaves_the_index_and_is_answered_missing(app_paths: AppPaths) -> None:
    loras = app_paths.prompt_lora_dir
    kept = lora_file(loras / "kept.safetensors", SD15_KEY)
    gone = lora_file(loras / "moved" / "gone.safetensors", SD15_KEY)
    index = service(app_paths)
    scan(index)

    gone.unlink()
    result = scan(index, check_paths=[str(kept), str(gone), str(loras / "moved")])

    assert [entry.name for entry in result.entries] == ["kept"]
    # A library entry naming the file is not dropped by anything: the scan only says the file is missing (a folder
    # entry, a LoRA directory, exists).
    assert result.missing_paths == [str(gone)]
    assert result.read_count == 0


def test_the_family_of_the_selected_model(app_paths: AppPaths) -> None:
    model = checkpoint_header(app_paths.checkpoint_dir / "pony.safetensors", "conditioner.embedders.1.model.ln_final.weight")
    index = service(app_paths)

    assert scan(index, model_path=str(model)).model_architecture == "sdxl"
    assert scan(index, model_path=str(app_paths.checkpoint_dir / "missing.safetensors")).model_architecture is None


# ---------------------------------------------------------------------------
# The user's own LoRA folders
# ---------------------------------------------------------------------------


def test_the_users_folders_are_scanned_after_the_apps_own(app_paths: AppPaths, tmp_path: Path) -> None:
    mine = tmp_path / "my-loras"
    lora_file(mine / "favorites" / "Mine.safetensors", SDXL_KEY)
    lora_file(app_paths.prompt_lora_dir / "zeta.safetensors", SD15_KEY)
    index = service(app_paths)

    assert index.set_folders([str(mine), str(mine), f"  {app_paths.prompt_lora_dir}  ", ""]) == [
        str(app_paths.prompt_lora_dir),
        str(mine),
    ]
    result = scan(index)

    assert [(entry.folder, entry.sub_folder, entry.name) for entry in result.entries] == [
        (str(app_paths.prompt_lora_dir), "", "zeta"),
        (str(mine), "favorites", "Mine"),
    ]
    assert [(folder.builtin, folder.file_count) for folder in result.folders] == [(True, 1), (False, 1)]
    # Saved in the backend settings: a new service (the next start) scans them too.
    assert service(app_paths).folder_paths() == [str(app_paths.prompt_lora_dir), str(mine)]
    assert json.loads(app_paths.settings_file.read_text(encoding="utf-8"))["lora_folders"] == [str(mine)]


@pytest.mark.parametrize(("folder", "message"), [("relative/loras", "not a full path"), ("{tmp}/nothing", "No folder")])
def test_a_folder_must_exist_and_be_a_full_path(app_paths: AppPaths, tmp_path: Path, folder: str, message: str) -> None:
    with pytest.raises(LoraFoldersError, match=message):
        service(app_paths).set_folders([folder.format(tmp=tmp_path)])


def test_a_file_under_two_folders_is_listed_once(app_paths: AppPaths) -> None:
    inner = app_paths.prompt_lora_dir / "inner"
    lora_file(inner / "twice.safetensors", SD15_KEY)
    index = service(app_paths)
    index.set_folders([str(inner)])

    result = scan(index)

    assert [(entry.folder, entry.sub_folder) for entry in result.entries] == [(str(app_paths.prompt_lora_dir), "inner")]
    assert [folder.file_count for folder in result.folders] == [1, 0]


# ---------------------------------------------------------------------------
# The index file and the use counts
# ---------------------------------------------------------------------------


def test_the_index_file_spares_the_reads_of_the_next_start(app_paths: AppPaths) -> None:
    lora_file(app_paths.prompt_lora_dir / "a.safetensors", SD15_KEY)
    scan(service(app_paths))

    payload = json.loads(app_paths.lora_index_file.read_text(encoding="utf-8"))
    assert payload["version"] == INDEX_FORMAT_VERSION
    assert [record["architecture"] for record in payload["files"].values()] == ["sd15"]
    result = scan(service(app_paths))
    assert (result.read_count, result.entries[0].architecture) == (0, "sd15")


@pytest.mark.parametrize(
    "content",
    ["not json", json.dumps({"version": 99, "files": {}}), json.dumps({"version": 1, "files": {"x": {"size": "big"}}})],
)
def test_an_unreadable_index_file_is_rebuilt(app_paths: AppPaths, content: str) -> None:
    lora_file(app_paths.prompt_lora_dir / "a.safetensors", SD15_KEY)
    app_paths.lora_index_file.parent.mkdir(parents=True, exist_ok=True)
    app_paths.lora_index_file.write_text(content, encoding="utf-8")

    result = scan(service(app_paths))

    assert (result.read_count, [entry.architecture for entry in result.entries]) == (1, ["sd15"])
    assert json.loads(app_paths.lora_index_file.read_text(encoding="utf-8"))["version"] == INDEX_FORMAT_VERSION


def test_uses_are_counted_kept_and_survive_a_change_of_the_file(app_paths: AppPaths) -> None:
    used = lora_file(app_paths.prompt_lora_dir / "used.safetensors", SD15_KEY)
    lora_file(app_paths.prompt_lora_dir / "other.safetensors", SD15_KEY)
    index = service(app_paths)
    scan(index)

    index.record_use([str(used), str(used).upper(), "C:/not/indexed.safetensors"])
    touch(used, 3)
    result = scan(service(app_paths))

    by_name = {entry.name: entry for entry in result.entries}
    assert by_name["used"].use_count == 2
    assert by_name["used"].last_used_at is not None
    assert (by_name["other"].use_count, by_name["other"].last_used_at) == (0, None)
    assert result.read_count == 1


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------


def test_scan_api(client: TestClient, app_paths: AppPaths) -> None:
    lora = lora_file(app_paths.prompt_lora_dir / "styles" / "Flat.safetensors", SDXL_KEY)

    response = client.post("/api/loras/scan", json={"check_paths": [str(lora), "D:/gone.safetensors"]})

    assert response.status_code == 200
    body = response.json()
    assert [(entry["sub_folder"], entry["name"], entry["architecture"]) for entry in body["entries"]] == [
        ("styles", "Flat", "sdxl")
    ]
    assert body["missing_paths"] == ["D:/gone.safetensors"]
    assert body["read_count"] == 1
    assert client.post("/api/loras/scan", json={}).json()["read_count"] == 0


def test_folders_api(client: TestClient, app_paths: AppPaths, tmp_path: Path) -> None:
    mine = tmp_path / "mine"
    lora_file(mine / "x.safetensors", SD15_KEY)

    response = client.put("/api/loras/folders", json={"folders": [str(mine)]})

    assert response.status_code == 200
    assert response.json() == [str(app_paths.prompt_lora_dir), str(mine)]
    assert [entry["name"] for entry in client.post("/api/loras/scan", json={}).json()["entries"]] == ["x"]
    refused = client.put("/api/loras/folders", json={"folders": [str(tmp_path / "missing")]})
    assert refused.status_code == 422
    assert "No folder" in refused.json()["detail"]


def test_the_model_listing_takes_the_loras_of_the_index(client: TestClient, app_paths: AppPaths, tmp_path: Path) -> None:
    mine = tmp_path / "mine"
    own = lora_file(app_paths.prompt_lora_dir / "styles" / "Flat.safetensors", SDXL_KEY)
    extra = lora_file(mine / "Zed.safetensors", SD15_KEY)
    client.put("/api/loras/folders", json={"folders": [str(mine)]}).raise_for_status()

    models = client.get("/api/models/local", params={"kind": "lora"}).json()["models"]

    assert models == [
        {"kind": "lora", "name": "styles/Flat.safetensors", "path": str(own), "architecture": "sdxl"},
        {"kind": "lora", "name": "Zed.safetensors", "path": str(extra), "architecture": "sd15"},
    ]


def test_a_generation_counts_its_lora_files(client: TestClient, app_paths: AppPaths) -> None:
    lora = lora_file(app_paths.prompt_lora_dir / "detail.safetensors", SD15_KEY)
    client.post("/api/loras/scan", json={}).raise_for_status()
    model = {"id": "m", "name": "m.safetensors", "path": "C:/models/m.safetensors"}
    request = {
        "model": model,
        "loras": [{"id": "detail", "name": "detail.safetensors", "path": str(lora), "weight": 0.5}],
        "prompt": "1girl",
        "width": 64,
        "height": 64,
        "steps": 2,
        "seed": 1,
    }

    client.post("/api/generate", json=request).raise_for_status()

    entry = client.post("/api/loras/scan", json={}).json()["entries"][0]
    assert entry["use_count"] == 1
    assert entry["last_used_at"] is not None


# ---------------------------------------------------------------------------
# A large folder
# ---------------------------------------------------------------------------

LARGE_FOLDERS = 40
LARGE_FILES_PER_FOLDER = 60  # 2400 LoRAs, each with a companion file
# Measured on the development machine (Windows 11, NVMe): about 0.4 s for the first scan (every header read) and 0.1 s
# for a rescan or the first scan of the next start (the index file read); the bounds leave room for a slow machine.
FIRST_SCAN_BOUND_S = 15.0
RESCAN_BOUND_S = 1.5


def test_a_large_folder_stays_fast(app_paths: AppPaths) -> None:
    header = json.dumps({SDXL_KEY: {"dtype": "F16", "shape": [1], "data_offsets": [0, 2]}}).encode()
    content = struct.pack("<Q", len(header)) + header + b"\x00\x00"
    for folder in range(LARGE_FOLDERS):
        directory = app_paths.prompt_lora_dir / f"pack-{folder:02d}"
        directory.mkdir(parents=True)
        for file in range(LARGE_FILES_PER_FOLDER):
            (directory / f"lora-{file:03d}.safetensors").write_bytes(content)
            (directory / f"lora-{file:03d}.civitai.info").write_bytes(b"{}")
    count = LARGE_FOLDERS * LARGE_FILES_PER_FOLDER
    index = service(app_paths)

    started = time.perf_counter()
    first = scan(index)
    first_s = time.perf_counter() - started
    started = time.perf_counter()
    again = scan(index)
    rescan_s = time.perf_counter() - started

    assert (len(first.entries), first.read_count) == (count, count)
    assert {entry.architecture for entry in first.entries} == {"sdxl"}
    assert (len(again.entries), again.read_count) == (count, 0)
    assert first_s < FIRST_SCAN_BOUND_S, f"first scan of {count} files: {first_s:.2f} s"
    assert rescan_s < RESCAN_BOUND_S, f"rescan of {count} files: {rescan_s:.2f} s"
    # A fresh service (the next start) reads the index file instead of the files.
    started = time.perf_counter()
    assert scan(service(app_paths)).read_count == 0
    assert time.perf_counter() - started < RESCAN_BOUND_S
