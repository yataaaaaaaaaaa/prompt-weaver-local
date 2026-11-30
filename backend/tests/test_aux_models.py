"""The auxiliary model catalog (app/services/aux_models.py, edit_models.py): the real pinned entries, the on-disk state
with accepted equivalent files, installs through the download manager, resolution, and GET / POST /api/aux-models.

Service tests run on the tiny catalog of support.py (files of a few bytes) with FakeDownloadManager and the real
LocalModelFiles on the temp model folders."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.factory import create_app
from app.schemas import AuxModelInstallResponse, AuxModelStatus
from app.services.aux_models import AuxModelFiles, AuxModelService, UnknownAuxModel
from app.services.container import FILE_HASH_CACHE_NAME
from app.services.edit_models import (
    AUX_MODEL_CATALOG,
    CONTROLNET_OPENPOSE_SD15,
    CONTROLNET_OPENPOSE_SDXL,
    EDIT_AUX_MODELS,
    FACE_DETECTOR,
    POSE_ESTIMATOR,
)
from app.services.file_hashes import FileHashCache
from app.services.ip_adapters import IP_ADAPTER_CATALOG
from app.services.local_models import LocalModelFiles
from app.settings import AppPaths
from support import (
    ACCEPTED_CONTROLNET_CONTENT,
    TINY_AUX_CATALOG,
    TINY_CONTROLNET_FILE,
    TINY_DETECTOR_FILE,
    TINY_ESTIMATOR_FILE,
    TINY_FACE,
    TINY_HUB_REVISION,
    CountingFactory,
    FakeAnnotators,
    FakeDownloadManager,
    FakeGenerator,
    FakeHttp,
    put_edit_model,
    put_file,
    put_tiny,
)
from codex_support import no_codex_runtime

SHA256 = re.compile(r"^[0-9a-f]{64}$")
REVISION = re.compile(r"^[0-9a-f]{40}$")


# -- the real catalog ------------------------------------------------------------------------------------------


def test_the_catalog_lists_the_ip_adapters_then_the_edit_models() -> None:
    ids = [model.id for model in AUX_MODEL_CATALOG.models]
    assert ids == [*(variant.id for variant in IP_ADAPTER_CATALOG.variants), *(model.id for model in EDIT_AUX_MODELS)]
    assert len(set(ids)) == len(ids)
    for variant in IP_ADAPTER_CATALOG.variants:
        model = AUX_MODEL_CATALOG.model(variant.id)
        assert model is not None and model.purpose == "reference" and model.files == variant.files
        assert (model.architecture, model.focus) == (variant.architecture, variant.focus)


def test_every_edit_file_is_pinned_with_its_size_and_hash() -> None:
    files = [file for model in EDIT_AUX_MODELS for file in model.files]
    assert len({file.id for file in files}) == len(files)
    for file in files:
        assert REVISION.fullmatch(file.revision), file.id
        assert SHA256.fullmatch(file.sha256), file.id
        assert file.size_bytes > 1_000_000, file.id
        assert file.url == f"https://huggingface.co/{file.repo}/resolve/{file.revision}/{file.repo_path}"
        assert file.version_id == file.revision[:12]
        for accepted in file.accepted:
            assert SHA256.fullmatch(accepted.sha256) and accepted.name != file.name
    assert {file.role for file in CONTROLNET_OPENPOSE_SDXL.files} == {"controlnet"}
    assert {file.role for model in (POSE_ESTIMATOR, FACE_DETECTOR) for file in model.files} == {"annotator"}
    # The sizes the README promises: a 2.5 GB SDXL ControlNet (or thibaud's 5 GB one, already on disk), 723 MB for
    # SD 1.5, 351 MB for DWPose and 45 MB for the face detector.
    assert CONTROLNET_OPENPOSE_SDXL.files[0].size_bytes == 2502139104
    assert CONTROLNET_OPENPOSE_SDXL.files[0].accepted[0].size_bytes == 5004167829
    assert CONTROLNET_OPENPOSE_SD15.files[0].size_bytes == 722601100
    assert sum(file.size_bytes for file in POSE_ESTIMATOR.files) == 351145849
    assert FACE_DETECTOR.files[0].size_bytes == 44583229


def test_find_picks_by_purpose_and_family() -> None:
    assert AUX_MODEL_CATALOG.find("pose_control", "sdxl") is CONTROLNET_OPENPOSE_SDXL
    assert AUX_MODEL_CATALOG.find("pose_control", "sd15") is CONTROLNET_OPENPOSE_SD15
    assert AUX_MODEL_CATALOG.find("pose_control", None) is None
    assert AUX_MODEL_CATALOG.find("pose_estimator", "sd15") is POSE_ESTIMATOR
    assert AUX_MODEL_CATALOG.find("face_detector", None) is FACE_DETECTOR
    assert AUX_MODEL_CATALOG.find("reference", "sdxl", "face").id == "sdxl-face"


# -- files and the service ---------------------------------------------------------------------------------------


@pytest.fixture()
def downloads() -> FakeDownloadManager:
    return FakeDownloadManager()


@pytest.fixture()
def service(app_paths: AppPaths, downloads: FakeDownloadManager) -> AuxModelService:
    local_files = LocalModelFiles(paths=app_paths, hashes=FileHashCache(app_paths.cache_dir / FILE_HASH_CACHE_NAME))
    files = AuxModelFiles(paths=app_paths, local_files=local_files, downloads=downloads)  # type: ignore[arg-type]
    return AuxModelService(files=files, catalog=TINY_AUX_CATALOG, architecture_of=lambda path: None)


def model_status(status: AuxModelStatus, model_id: str):
    return next(model for model in status.models if model.id == model_id)


def test_status_lists_every_model_and_the_folders(service: AuxModelService, app_paths: AppPaths) -> None:
    status = service.status()
    assert [model.id for model in status.models] == [model.id for model in TINY_AUX_CATALOG.models]
    assert status.folders == {
        "adapter": str(app_paths.ip_adapter_dir),
        "image_encoder": str(app_paths.image_encoder_dir),
        "controlnet": str(app_paths.controlnet_dir),
        "annotator": str(app_paths.annotator_dir),
    }
    assert app_paths.controlnet_dir == app_paths.models_root / "controlnet"
    assert app_paths.annotator_dir == app_paths.models_root / "onnx"
    pose = model_status(status, "pose-estimator-dwpose")
    assert pose.ready is False and [file.local_path for file in pose.files] == [None, None]
    assert (pose.purpose, pose.architecture, pose.focus) == ("pose_estimator", None, None)


def test_a_file_on_disk_is_found_by_name_and_size(service: AuxModelService, app_paths: AppPaths) -> None:
    detector = put_edit_model(app_paths, TINY_DETECTOR_FILE)
    status = service.status()
    pose = model_status(status, "pose-estimator-dwpose")
    assert [file.local_path for file in pose.files] == [str(detector), None]
    assert service.resolve(TINY_AUX_CATALOG.model("pose-estimator-dwpose")).ready is False

    estimator = put_edit_model(app_paths, TINY_ESTIMATOR_FILE)
    resolution = service.resolve(TINY_AUX_CATALOG.model("pose-estimator-dwpose"))
    assert resolution.ready and resolution.paths == {TINY_DETECTOR_FILE.id: detector, TINY_ESTIMATOR_FILE.id: estimator}


def test_an_accepted_equivalent_file_is_found_by_hash_on_install(
    service: AuxModelService, app_paths: AppPaths, downloads: FakeDownloadManager, hash_calls: list[Path]
) -> None:
    # thibaud's ControlNet, renamed, in a sub-folder (like ComfyUI's models/controlnet/xl/pose.safetensors).
    renamed = put_file(app_paths.controlnet_dir / "xl" / "pose.safetensors", ACCEPTED_CONTROLNET_CONTENT)
    controlnet = TINY_AUX_CATALOG.model("controlnet-openpose-sdxl")
    assert service.resolve(controlnet).ready is False  # the cheap check never hashes

    assert service.install("controlnet-openpose-sdxl") == AuxModelInstallResponse(state="installed", task_ids=[])
    assert downloads.started == []
    assert hash_calls == [renamed]
    resolution = service.resolve(controlnet)
    assert resolution.ready and resolution.paths == {TINY_CONTROLNET_FILE.id: renamed}
    # Hashed once: the status finds it from the hash cache now.
    assert model_status(service.status(), "controlnet-openpose-sdxl").files[0].local_path == str(renamed)
    assert hash_calls == [renamed]


def test_an_accepted_file_under_its_own_name_needs_no_hashing(
    service: AuxModelService, app_paths: AppPaths, hash_calls: list[Path]
) -> None:
    named = put_file(app_paths.controlnet_dir / "OpenPoseXL2.safetensors", ACCEPTED_CONTROLNET_CONTENT)
    assert service.resolve(TINY_AUX_CATALOG.model("controlnet-openpose-sdxl")).paths == {TINY_CONTROLNET_FILE.id: named}
    assert hash_calls == []


def test_install_downloads_the_missing_files_into_their_folders(
    service: AuxModelService, app_paths: AppPaths, downloads: FakeDownloadManager
) -> None:
    put_edit_model(app_paths, TINY_DETECTOR_FILE)

    answer = service.install("pose-estimator-dwpose")

    assert answer == AuxModelInstallResponse(state="downloading", task_ids=["download-1"])
    ((spec, _),) = downloads.started
    assert spec.dest == app_paths.annotator_dir / "dw-ll_ucoco_384.onnx"
    assert spec.url == TINY_ESTIMATOR_FILE.url and TINY_HUB_REVISION in spec.url
    assert spec.title == "Pose estimator dw-ll_ucoco_384.onnx"
    assert (spec.expected_sha256, spec.expected_size) == (TINY_ESTIMATOR_FILE.sha256, TINY_ESTIMATOR_FILE.size_bytes)
    assert spec.headers == {}
    # A second install joins the running download; the status shows it.
    assert service.install("pose-estimator-dwpose").task_ids == ["download-1"]
    resolution = service.resolve(TINY_AUX_CATALOG.model("pose-estimator-dwpose"))
    assert (resolution.ready, resolution.downloading, resolution.missing_bytes) == (False, True, TINY_ESTIMATOR_FILE.size_bytes)
    assert len(downloads.started) == 1


def test_install_an_unknown_model(service: AuxModelService) -> None:
    with pytest.raises(UnknownAuxModel):
        service.install("sdxl-depth")


def test_ip_adapters_and_aux_models_share_their_downloads(app_paths: AppPaths, downloads: FakeDownloadManager) -> None:
    from app.services.ip_adapters import IpAdapterService
    from support import TINY_CATALOG, fake_architecture_of

    local_files = LocalModelFiles(paths=app_paths, hashes=FileHashCache(app_paths.cache_dir / FILE_HASH_CACHE_NAME))
    files = AuxModelFiles(paths=app_paths, local_files=local_files, downloads=downloads)  # type: ignore[arg-type]
    ip_adapters = IpAdapterService(
        paths=app_paths,
        local_files=local_files,
        downloads=downloads,  # type: ignore[arg-type]
        catalog=TINY_CATALOG,
        architecture_of=fake_architecture_of,
        files=files,
    )
    aux = AuxModelService(files=files, catalog=TINY_AUX_CATALOG)
    first = ip_adapters.install("sdxl-face")
    second = aux.install("sdxl-face")
    assert first.task_ids == second.task_ids and len(downloads.started) == 2  # adapter + encoder, once
    put_tiny(app_paths, TINY_FACE)


# -- API ---------------------------------------------------------------------------------------------------------


@pytest.fixture()
def aux_client(app_paths: AppPaths, fake_http: FakeHttp) -> TestClient:
    app: FastAPI = create_app(
        paths=app_paths,
        generator_factory=CountingFactory(FakeGenerator()),
        http_client_factory=fake_http.client_factory,
        codex_runtime=no_codex_runtime(),
        annotator_factory=FakeAnnotators,
        aux_catalog=TINY_AUX_CATALOG,
        install_signal_handlers=False,
    )
    with TestClient(app) as client:
        yield client


def test_the_api_lists_and_installs(aux_client: TestClient, app_paths: AppPaths) -> None:
    put_edit_model(app_paths, TINY_DETECTOR_FILE)
    put_edit_model(app_paths, TINY_ESTIMATOR_FILE)

    status = aux_client.get("/api/aux-models").json()
    assert [model["id"] for model in status["models"]] == [model.id for model in TINY_AUX_CATALOG.models]
    pose = next(model for model in status["models"] if model["id"] == "pose-estimator-dwpose")
    assert pose["ready"] is True and pose["label"] == "DWPose pose estimator"
    assert set(status["folders"]) == {"adapter", "image_encoder", "controlnet", "annotator"}

    assert aux_client.post("/api/aux-models/pose-estimator-dwpose/install").json() == {"state": "installed", "task_ids": []}
    assert aux_client.post("/api/aux-models/unknown/install").status_code == 404


def test_the_default_app_lists_the_real_catalog(client: TestClient) -> None:
    ids = [model["id"] for model in client.get("/api/aux-models").json()["models"]]
    assert ids == [model.id for model in AUX_MODEL_CATALOG.models]
