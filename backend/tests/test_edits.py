"""Edits of generated images (app/services/edits.py, app/routers/edits.py): how every operation runs on the one
generation path (what the generator gets, what the output records), the requirements rule, pose and face detection,
the edit chain, and the API.

The service runs over the real GenerationService and OutputRepository with the FakeGenerator (which applies the
runtime's own canvas math, so edited outputs keep the source outside their mask), the tiny auxiliary catalog, a fake
IP-Adapter resolver and FakeAnnotators."""

from __future__ import annotations

import json
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.factory import create_app
from app.schemas import (
    EDIT_DEFAULTS,
    EditRequest,
    OutputRecord,
    ReferenceFocus,
    ReferenceSupport,
)
from app.services.aux_models import AuxModelFiles, AuxModelService
from app.services.container import FILE_HASH_CACHE_NAME
from app.services.edits import (
    NATIVE_BUDGET,
    UNSUPPORTED_FAMILY_REASON,
    EditFailed,
    EditNotReady,
    EditService,
    UnknownEditSource,
)
from app.services.file_hashes import FileHashCache
from app.services.generation import GenerationCancelledError, GenerationFailed, GenerationService
from app.services.ip_adapters import IpAdapterResolution
from app.services.local_models import LocalModelFiles
from app.services.outputs import OutputRepository
from app.settings import AppPaths
from codex_support import no_codex_runtime
from support import (
    EDITED_COLOR,
    FLUX_MODEL,
    SAMPLE_FACE,
    SDXL_MODEL,
    TINY_AUX_CATALOG,
    TINY_CONTROLNET_FILE,
    TINY_DETECTOR_FILE,
    TINY_ESTIMATOR_FILE,
    TINY_FACE_DETECTOR_FILE,
    CountingFactory,
    FakeAnnotators,
    FakeDownloadManager,
    FakeGenerator,
    FakeHttp,
    RecordingTaskHub,
    fake_architecture_of,
    put_edit_model,
)

SOURCE_COLOR = (120, 40, 160)
SOURCE_SIZE = (512, 768)
ADAPTER = Path("C:/models/ipadapter/ip-adapter-plus_sdxl_vit-h.safetensors")
ENCODER = Path("C:/models/clip_vision/CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors")
NOT_INSTALLED = "Download the IP-Adapter 'SDXL general' to use reference images."
MODEL = {"id": "sdxl", "name": "Example SDXL", "path": SDXL_MODEL}
LORA = {"id": "lora-1", "name": "style", "path": "C:/models/loras/style.safetensors", "weight": 0.7}


@dataclass
class FakeResolver:
    """IpAdapterResolver double: ready for every focus unless `not_ready`, recording the calls."""

    not_ready: str | None = None
    calls: list[tuple[str, ReferenceFocus]] = field(default_factory=list)

    def resolve(self, model_path: str, focus: ReferenceFocus) -> IpAdapterResolution:
        self.calls.append((model_path, focus))
        if self.not_ready is not None:
            return IpAdapterResolution(
                support=ReferenceSupport(focus=focus, variant_id=f"sdxl-{focus}", ready=False, reason=self.not_ready),
                architecture="sdxl",
                adapter_path=None,
                image_encoder_path=None,
            )
        return IpAdapterResolution(
            support=ReferenceSupport(focus=focus, variant_id=f"sdxl-{focus}", ready=True, reason=None),
            architecture="sdxl",
            adapter_path=ADAPTER,
            image_encoder_path=ENCODER,
        )


@pytest.fixture()
def env(app_paths: AppPaths) -> SimpleNamespace:
    hub = RecordingTaskHub()
    outputs = OutputRepository(app_paths)
    generator = FakeGenerator()
    generation = GenerationService(
        paths=app_paths, outputs=outputs, tasks=hub, generator_factory=CountingFactory(generator)
    )
    local_files = LocalModelFiles(paths=app_paths, hashes=FileHashCache(app_paths.cache_dir / FILE_HASH_CACHE_NAME))
    downloads = FakeDownloadManager()
    files = AuxModelFiles(paths=app_paths, local_files=local_files, downloads=downloads)  # type: ignore[arg-type]
    aux = AuxModelService(files=files, catalog=TINY_AUX_CATALOG, architecture_of=fake_architecture_of)
    resolver = FakeResolver()
    annotators = FakeAnnotators()
    service = EditService(
        paths=app_paths,
        outputs=outputs, generation=generation, aux_models=aux, ip_adapters=resolver, annotator_factory=lambda: annotators
    )
    return SimpleNamespace(
        paths=app_paths, hub=hub, outputs=outputs, generator=generator, aux=aux, resolver=resolver,
        annotators=annotators, service=service,
    )


def make_source(outputs: OutputRepository, *, output_id: str | None = None, size: tuple[int, int] = SOURCE_SIZE, **extra: Any) -> OutputRecord:
    metadata = {
        "output_id": output_id or outputs.next_id(),
        "generated_at": "2026-11-30T10:00:00+00:00",
        "prompt": "1girl, smile, standing, city",
        "negative_prompt": "lowres",
        "seed": 777,
        "prompt_seed": 12,
        "image_seed": 777,
        "width": size[0],
        "height": size[1],
        "steps": 30,
        "guidance_scale": 3.0,
        "model_id": "sdxl",
        "active_loras": [{"id": "lora-1", "weight": 0.7}],
        "selections": [{"category_name": "Subject", "prompt_text": "1girl", "locked": False, "induced_lora_ids": []}],
        "character": {
            "id": "chr-0123456789ab",
            "name": "Lina",
            "reference": {"applied": False, "variant_id": None, "strength": None, "image_ids": [], "reason": "No images."},
        },
        **extra,
    }
    return outputs.save(Image.new("RGB", size, SOURCE_COLOR), metadata)


def edit_request(source_id: str, params: dict[str, Any], **overrides: Any) -> EditRequest:
    body = {
        "source_output_id": source_id,
        "params": params,
        "model": MODEL,
        "loras": [LORA],
        "prompt": "1girl, laughing, standing, city",
        "negative_prompt": "lowres",
        "steps": 20,
        "guidance_scale": 3.0,
        "seed": 777,
        **overrides,
    }
    return EditRequest.model_validate(body)


def stroke(points: list[tuple[float, float]], radius: float = 20, erase: bool = False) -> dict[str, Any]:
    return {"points": [list(point) for point in points], "radius": radius, "erase": erase}


def metadata_on_disk(paths: AppPaths, output_id: str) -> dict[str, Any]:
    return json.loads((paths.output_dir / f"{output_id}.json").read_text(encoding="utf-8"))


def picture_of(paths: AppPaths, output_id: str) -> Image.Image:
    with Image.open(paths.output_dir / f"{output_id}.png") as image:
        return image.convert("RGB")


# -- operations -------------------------------------------------------------------------------------------------


def test_outpaint_extends_the_canvas_and_records_the_edit(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)

    record = env.service.create(edit_request(source.output_id, {"operation": "outpaint", "left": 128, "right": 128}))

    (call,) = env.generator.calls
    assert call.edit is not None and call.controlnet is None and call.reference is None
    assert (call.edit.padding.left, call.edit.padding.right, call.edit.padding.top) == (128, 128, 0)
    assert call.edit.strength == EDIT_DEFAULTS.outpaint_strength
    assert call.edit.padding_overlap == 2 * EDIT_DEFAULTS.mask_feather
    assert Path(call.edit.image) == env.outputs.image_path(source.output_id)
    # The request: the edit's model, LoRAs, prompt, seed; the budget is the source's area.
    assert (call.request.width, call.request.height) == SOURCE_SIZE
    assert call.request.prompt == "1girl, laughing, standing, city" and call.request.seed == 777
    assert [(lora.id, lora.weight) for lora in call.request.loras] == [("lora-1", 0.7)]

    assert (record.width, record.height) == (768, 768)
    assert record.edit is not None
    assert (record.edit.source_output_id, record.edit.root_output_id, record.edit.operation) == (
        source.output_id,
        source.output_id,
        "outpaint",
    )
    assert record.edit.params.operation == "outpaint" and record.edit.identity is None
    # The source's selections, character and prompt seed are kept.
    assert record.selections == source.selections and record.character == source.character
    assert record.prompt_seed == 12
    picture = picture_of(env.paths, record.output_id)
    assert picture.size == (768, 768)
    assert picture.getpixel((384, 384)) == SOURCE_COLOR  # the source, kept
    assert picture.getpixel((5, 384)) == EDITED_COLOR  # the new area
    assert env.hub.stages() == ["loading_model", *["sampling"] * 2, "saving", "complete"]
    assert env.hub.published[0].message == "Loading model and LoRAs for Example SDXL"
    on_disk = metadata_on_disk(env.paths, record.output_id)
    assert on_disk["edit"]["params"] == {
        "operation": "outpaint", "left": 128, "top": 0, "right": 128, "bottom": 0,
        "strength": EDIT_DEFAULTS.outpaint_strength, "feather": EDIT_DEFAULTS.mask_feather,
    }


def test_inpaint_repaints_the_brushed_area_in_the_whole_picture(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    params = {"operation": "inpaint", "strokes": [stroke([(100, 100), (160, 100)], radius=60)], "strength": 0.6}

    record = env.service.create(edit_request(source.output_id, params))

    (call,) = env.generator.calls
    # By default the whole picture is sampled at its own size: the prompt describes the whole scene.
    assert call.edit is not None and not call.edit.crop_to_mask and call.edit.strength == 0.6
    assert (call.request.width, call.request.height) == SOURCE_SIZE
    mask = call.edit.mask
    assert mask.size == SOURCE_SIZE and mask.getpixel((130, 100)) == 255 and mask.getpixel((300, 300)) == 0
    picture = picture_of(env.paths, record.output_id)
    assert picture.size == SOURCE_SIZE
    assert picture.getpixel((130, 100)) == EDITED_COLOR
    assert picture.getpixel((400, 600)) == SOURCE_COLOR

    # focus_region: only the box around the mask, at the native budget (a detailer).
    env.service.create(edit_request(source.output_id, {**params, "focus_region": True}))
    focused = env.generator.calls[1]
    assert focused.edit.crop_to_mask
    assert (focused.request.width, focused.request.height) == NATIVE_BUDGET["sdxl"]


def test_expression_repaints_the_face_with_the_source_as_the_face_reference(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    face = {"x0": 200, "y0": 100, "x1": 300, "y1": 220}

    record = env.service.create(edit_request(source.output_id, {"operation": "expression", "expression": "laughing", "face": face}))

    (call,) = env.generator.calls
    mask = call.edit.mask
    assert mask.getpixel((250, 160)) == 255 and mask.getpixel((5, 5)) == 0
    # The box grows by the face margin on every side (an ellipse): 30 px around a 100 px wide face.
    assert mask.getpixel((250, 100 - 30 + 3)) == 255 and mask.getpixel((250, 100 - 40)) == 0
    assert call.edit.crop_to_mask and call.edit.strength == EDIT_DEFAULTS.expression_strength
    # The face, grown by half its size on every side, is the reference (cropped once into the cache).
    (reference_path,) = call.reference.image_paths
    assert reference_path.parent == env.paths.cache_dir / "edit_references"
    with Image.open(reference_path) as reference:
        assert reference.size == (200, 240) and reference.getpixel((5, 5)) == SOURCE_COLOR
    assert (call.reference.strength, call.reference.adapter_path) == (EDIT_DEFAULTS.identity_strength, ADAPTER)
    assert env.resolver.calls == [(SDXL_MODEL, "face")]
    assert record.edit.identity is not None and record.edit.identity.applied
    assert (record.edit.identity.variant_id, record.edit.identity.image_ids) == ("sdxl-face", [source.output_id])
    assert env.hub.published[0].message == "Loading model, LoRAs and IP-Adapter for Example SDXL"


def test_expression_without_the_ip_adapter_runs_and_records_why(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    env.resolver.not_ready = NOT_INSTALLED
    strokes = [stroke([(250, 150)], radius=40), stroke([(250, 150)], radius=10, erase=True)]

    record = env.service.create(edit_request(source.output_id, {"operation": "expression", "strokes": strokes}))

    (call,) = env.generator.calls
    assert call.reference is None
    assert call.edit.mask.getpixel((250, 120)) == 255 and call.edit.mask.getpixel((250, 150)) == 0  # erased centre
    assert record.edit.identity is not None and not record.edit.identity.applied
    assert record.edit.identity.reason == NOT_INSTALLED

    env.service.create(edit_request(source.output_id, {"operation": "expression", "strokes": strokes, "identity": False}))
    assert env.generator.calls[1].reference is None
    assert env.resolver.calls == [(SDXL_MODEL, "face")]  # not asked the second time


def test_pose_needs_its_controlnet(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    figure = {"keypoints": [[256, 150]] * 17 + [None]}

    with pytest.raises(EditNotReady, match="Install the ControlNet OpenPose \\(SDXL\\) to use it"):
        env.service.create(edit_request(source.output_id, {"operation": "pose", "figures": [figure]}))
    assert env.generator.calls == []


def test_pose_regenerates_with_controlnet_openpose_and_the_identity(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    controlnet = put_edit_model(env.paths, TINY_CONTROLNET_FILE)
    keypoints: list[Any] = [[256, 150], [256, 220], [206, 222], [120, 150], [60, 90]] + [None] * 13

    record = env.service.create(
        edit_request(source.output_id, {"operation": "pose", "figures": [{"keypoints": keypoints}], "control_scale": 0.8})
    )

    (call,) = env.generator.calls
    assert call.edit is None  # strength 1: a new picture guided by the pose
    assert call.controlnet is not None
    assert (call.controlnet.model_path, call.controlnet.scale, call.controlnet.architecture) == (str(controlnet), 0.8, "sdxl")
    control = call.controlnet.image
    assert control.size == SOURCE_SIZE
    assert control.getpixel((60, 90)) == (170, 255, 0)  # the right wrist's color (OpenPose renderer)
    assert control.getpixel((400, 700)) == (0, 0, 0)
    assert (call.request.width, call.request.height) == SOURCE_SIZE
    assert call.reference is not None and env.resolver.calls == [(SDXL_MODEL, "general")]
    assert record.edit.control_model == controlnet.name
    assert env.hub.published[0].message == "Loading model, LoRAs, ControlNet and IP-Adapter for Example SDXL"
    # The keypoints are recorded (None kept).
    assert metadata_on_disk(env.paths, record.output_id)["edit"]["params"]["figures"][0]["keypoints"][5] is None

    env.service.create(
        edit_request(source.output_id, {"operation": "pose", "figures": [{"keypoints": keypoints}], "strength": 0.7})
    )
    assert env.generator.calls[1].edit is not None and env.generator.calls[1].edit.strength == 0.7


def test_angle_variation_and_upscale(env: SimpleNamespace) -> None:
    source = make_source(env.outputs, size=(500, 750))

    env.service.create(edit_request(source.output_id, {"operation": "angle", "view": "from_above"}))
    angle = env.generator.calls[0]
    assert angle.edit is None and angle.reference is not None
    assert (angle.request.width, angle.request.height) == (496, 744)  # multiples of 8

    variation = env.service.create(edit_request(source.output_id, {"operation": "variation"}, seed=None))
    call = env.generator.calls[1]
    assert call.edit.strength == EDIT_DEFAULTS.variation_strength and call.edit.mask is None
    assert call.request.seed is None and variation.seed == env.generator.seed  # a new seed
    assert (variation.width, variation.height) == (500, 750)

    upscaled = env.service.create(edit_request(source.output_id, {"operation": "upscale", "scale": 1.5}))
    call = env.generator.calls[2]
    assert (call.edit.scale, call.edit.strength) == (1.5, EDIT_DEFAULTS.upscale_strength)
    assert (call.request.width, call.request.height) == (750, 1125)
    assert (upscaled.width, upscaled.height) == (750, 1125)


def test_an_edit_of_an_edit_keeps_the_root(env: SimpleNamespace) -> None:
    root = make_source(env.outputs)
    first = env.service.create(edit_request(root.output_id, {"operation": "variation"}))
    second = env.service.create(edit_request(first.output_id, {"operation": "upscale"}))
    assert (second.edit.source_output_id, second.edit.root_output_id) == (first.output_id, root.output_id)
    assert second.character == root.character  # carried along the chain


def test_unknown_sources_and_generation_failures(env: SimpleNamespace) -> None:
    with pytest.raises(UnknownEditSource):
        env.service.create(edit_request("0000000099", {"operation": "variation"}))
    source = make_source(env.outputs)
    env.generator.error = GenerationFailed("CUDA out of memory")
    with pytest.raises(GenerationFailed):
        env.service.create(edit_request(source.output_id, {"operation": "variation"}))
    assert env.hub.stages()[-1] == "error"
    env.generator.error = GenerationCancelledError("Generation cancelled")
    with pytest.raises(GenerationCancelledError):
        env.service.create(edit_request(source.output_id, {"operation": "variation"}))
    assert env.hub.stages()[-1] == "cancelled"
    assert env.outputs.list_ids() == [source.output_id]


# -- requirements -----------------------------------------------------------------------------------------------


def support_of(requirements: Any, operation: str) -> Any:
    return next(item for item in requirements.operations if item.operation == operation)


def test_requirements_follow_the_files_on_disk(env: SimpleNamespace) -> None:
    requirements = env.service.requirements(SDXL_MODEL)
    assert requirements.architecture == "sdxl"
    assert [item.operation for item in requirements.operations] == [
        "outpaint", "inpaint", "expression", "pose", "angle", "variation", "upscale",
    ]
    assert support_of(requirements, "outpaint").ready and support_of(requirements, "outpaint").needs == []

    pose = support_of(requirements, "pose")
    assert pose.ready is False
    assert [(need.purpose, need.required, need.ready) for need in pose.needs] == [
        ("pose_estimator", False, False),
        ("pose_control", True, False),
        ("reference", False, True),
    ]
    control = pose.needs[1]
    assert (control.aux_model_id, control.label) == ("controlnet-openpose-sdxl", "ControlNet OpenPose (SDXL)")
    assert control.download_bytes == TINY_CONTROLNET_FILE.size_bytes
    assert control.reason == "Install the ControlNet OpenPose (SDXL) to use it."
    estimator = pose.needs[0]
    assert estimator.download_bytes == TINY_DETECTOR_FILE.size_bytes + TINY_ESTIMATOR_FILE.size_bytes

    put_edit_model(env.paths, TINY_CONTROLNET_FILE)
    put_edit_model(env.paths, TINY_FACE_DETECTOR_FILE)
    requirements = env.service.requirements(SDXL_MODEL)
    assert support_of(requirements, "pose").ready
    face = support_of(requirements, "expression").needs[0]
    assert (face.purpose, face.ready, face.reason, face.download_bytes) == ("face_detector", True, None, 0)


def test_requirements_report_the_ip_adapter_reason_and_unknown_families(env: SimpleNamespace) -> None:
    env.resolver.not_ready = NOT_INSTALLED
    reference = support_of(env.service.requirements(SDXL_MODEL), "angle").needs[0]
    assert (reference.ready, reference.reason, reference.aux_model_id) == (False, NOT_INSTALLED, "sdxl-general")
    assert support_of(env.service.requirements(SDXL_MODEL), "angle").ready  # optional

    flux = env.service.requirements(FLUX_MODEL)
    assert flux.architecture is None
    control = support_of(flux, "pose").needs[1]
    assert (control.aux_model_id, control.ready, control.reason) == (None, False, UNSUPPORTED_FAMILY_REASON)
    # Annotators work with any family.
    assert support_of(flux, "pose").needs[0].aux_model_id == "pose-estimator-dwpose"


# -- detections -------------------------------------------------------------------------------------------------


def test_pose_detection(env: SimpleNamespace) -> None:
    source = make_source(env.outputs, size=(1024, 1536))
    with pytest.raises(EditNotReady, match="DWPose pose estimator.*detect poses"):
        env.service.detect_pose(source.output_id)

    detector = put_edit_model(env.paths, TINY_DETECTOR_FILE)
    estimator = put_edit_model(env.paths, TINY_ESTIMATOR_FILE)
    detection = env.service.detect_pose(source.output_id)

    assert (detection.width, detection.height) == (1024, 1536)
    (figure,) = detection.figures
    assert figure.keypoints[0] == [512, 300]  # SAMPLE_FIGURE scaled from 512 x 768
    assert figure.keypoints[17] is None
    assert env.annotators.pose_calls == [((1024, 1536), detector, estimator)]
    with pytest.raises(UnknownEditSource):
        env.service.detect_pose("0000000099")


def test_face_detection(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    with pytest.raises(EditNotReady, match="Anime face detector"):
        env.service.detect_faces(source.output_id)
    model = put_edit_model(env.paths, TINY_FACE_DETECTOR_FILE)

    detection = env.service.detect_faces(source.output_id)

    (face,) = detection.faces
    assert (face.x0, face.y0, face.x1, face.y1) == SAMPLE_FACE.box and face.score == SAMPLE_FACE.score
    assert env.annotators.face_calls == [(SOURCE_SIZE, model)]


def test_annotator_failures(env: SimpleNamespace, monkeypatch: pytest.MonkeyPatch) -> None:
    from diffusion_lora_runtime.annotators import AnnotatorError

    source = make_source(env.outputs)
    put_edit_model(env.paths, TINY_FACE_DETECTOR_FILE)

    def broken(image: Image.Image, *, model_path: Path) -> list[Any]:
        raise AnnotatorError("bad model")

    monkeypatch.setattr(env.annotators, "detect_faces", broken)
    with pytest.raises(EditFailed, match="Face detection failed: bad model"):
        env.service.detect_faces(source.output_id)


# -- history ----------------------------------------------------------------------------------------------------


def test_history_lists_the_whole_chain_in_creation_order(env: SimpleNamespace) -> None:
    root = make_source(env.outputs)
    other = make_source(env.outputs)  # another chain
    first = env.service.create(edit_request(root.output_id, {"operation": "variation"}))
    branch = env.service.create(edit_request(root.output_id, {"operation": "upscale"}))
    second = env.service.create(edit_request(first.output_id, {"operation": "outpaint", "top": 64}))

    for member in (root, first, branch, second):
        history = env.service.history(member.output_id)
        assert history.root_output_id == root.output_id
        assert [(version.output_id, version.source_output_id, version.operation) for version in history.versions] == [
            (root.output_id, None, None),
            (first.output_id, root.output_id, "variation"),
            (branch.output_id, root.output_id, "upscale"),
            (second.output_id, first.output_id, "outpaint"),
        ]
    assert [version.output_id for version in env.service.history(other.output_id).versions] == [other.output_id]

    env.outputs.trash(branch.output_id)
    assert branch.output_id not in [version.output_id for version in env.service.history(root.output_id).versions]
    env.outputs.trash(root.output_id)
    assert [version.output_id for version in env.service.history(second.output_id).versions] == [
        first.output_id,
        second.output_id,
    ]
    with pytest.raises(UnknownEditSource):
        env.service.history(root.output_id)


def test_outputs_written_before_edits_load_without_an_edit(env: SimpleNamespace) -> None:
    source = make_source(env.outputs)
    assert "edit" not in metadata_on_disk(env.paths, source.output_id)
    assert env.outputs.load(source.output_id).edit is None
    assert env.service.history(source.output_id).root_output_id == source.output_id


# -- API --------------------------------------------------------------------------------------------------------


@pytest.fixture()
def api(app_paths: AppPaths, fake_http: FakeHttp, monkeypatch: pytest.MonkeyPatch) -> Any:
    generator = FakeGenerator()
    annotators = FakeAnnotators()
    app = create_app(
        paths=app_paths,
        generator_factory=CountingFactory(generator),
        http_client_factory=fake_http.client_factory,
        codex_runtime=no_codex_runtime(),
        annotator_factory=lambda: annotators,
        aux_catalog=TINY_AUX_CATALOG,
        install_signal_handlers=False,
    )
    services = app.state.services
    monkeypatch.setattr(services.edits, "_ip_adapters", FakeResolver())
    monkeypatch.setattr(services.aux_models, "_architecture_of", fake_architecture_of)
    with TestClient(app) as client:
        yield SimpleNamespace(client=client, generator=generator, outputs=services.outputs, paths=app_paths)


def test_the_edit_endpoint_saves_a_linked_output(api: Any) -> None:
    source = make_source(api.outputs)
    body = edit_request(source.output_id, {"operation": "outpaint", "bottom": 64}).model_dump(mode="json")

    response = api.client.post("/api/edits", json=body)

    assert response.status_code == 200, response.text
    record = response.json()
    assert record["edit"]["source_output_id"] == source.output_id and record["height"] == 768 + 64
    assert api.client.get(f"/api/outputs/{record['output_id']}").json() == record
    assert api.client.get("/api/outputs").json()["ids"] == [source.output_id, record["output_id"]]
    history = api.client.get(f"/api/edits/history/{record['output_id']}").json()
    assert history == {
        "root_output_id": source.output_id,
        "versions": [
            {"output_id": source.output_id, "source_output_id": None, "operation": None},
            {"output_id": record["output_id"], "source_output_id": source.output_id, "operation": "outpaint"},
        ],
    }


@pytest.mark.parametrize(
    ("params", "status"),
    [
        ({"operation": "outpaint"}, 422),  # no side
        ({"operation": "inpaint", "strokes": []}, 422),
        ({"operation": "expression"}, 422),  # no face
        ({"operation": "expression", "face": {"x0": 10, "y0": 10, "x1": 5, "y1": 20}}, 422),
        ({"operation": "pose", "figures": [{"keypoints": [[1, 2]] * 3}]}, 422),
        ({"operation": "upscale", "scale": 4}, 422),
        ({"operation": "variation", "strength": 0}, 422),
        ({"operation": "sharpen"}, 422),
        ({"operation": "pose", "figures": [{"keypoints": [[1, 2]] * 18}]}, 409),  # no ControlNet on disk
    ],
)
def test_the_edit_endpoint_refuses_bad_requests(api: Any, params: dict[str, Any], status: int) -> None:
    source = make_source(api.outputs)
    body = {**edit_request(source.output_id, {"operation": "variation"}).model_dump(mode="json"), "params": params}
    response = api.client.post("/api/edits", json=body)
    assert response.status_code == status, response.text
    assert api.generator.calls == []


def test_the_edit_endpoint_unknown_source_and_failures(api: Any) -> None:
    body = edit_request("0000000042", {"operation": "variation"}).model_dump(mode="json")
    assert api.client.post("/api/edits", json=body).status_code == 404
    source = make_source(api.outputs)
    api.generator.error = GenerationFailed("broken")
    body["source_output_id"] = source.output_id
    response = api.client.post("/api/edits", json=body)
    assert (response.status_code, response.json()["detail"]) == (409, "broken")


def test_requirements_and_detection_endpoints(api: Any) -> None:
    source = make_source(api.outputs)
    requirements = api.client.get("/api/edits/requirements", params={"model_path": SDXL_MODEL}).json()
    assert requirements["architecture"] == "sdxl"
    assert [item["operation"] for item in requirements["operations"]][:3] == ["outpaint", "inpaint", "expression"]
    assert api.client.get("/api/edits/requirements").status_code == 422

    response = api.client.post("/api/edits/detect-faces", json={"output_id": source.output_id})
    assert response.status_code == 409 and "Anime face detector" in response.json()["detail"]
    put_edit_model(api.paths, TINY_FACE_DETECTOR_FILE)
    faces = api.client.post("/api/edits/detect-faces", json={"output_id": source.output_id}).json()
    assert faces["width"] == 512 and faces["faces"][0]["score"] == SAMPLE_FACE.score

    put_edit_model(api.paths, TINY_DETECTOR_FILE)
    put_edit_model(api.paths, TINY_ESTIMATOR_FILE)
    poses = api.client.post("/api/edits/detect-pose", json={"output_id": source.output_id}).json()
    assert len(poses["figures"]) == 1 and len(poses["figures"][0]["keypoints"]) == 18
    assert api.client.post("/api/edits/detect-pose", json={"output_id": "0000000042"}).status_code == 404
    assert api.client.post("/api/edits/detect-pose", json={"output_id": "nope"}).status_code == 422
    assert api.client.get("/api/edits/history/0000000042").status_code == 404


def test_the_edit_modules_import_without_torch_or_onnxruntime() -> None:
    code = (
        "import sys\n"
        "import app.services.edits, app.services.edit_models, app.routers.edits, app.schemas\n"
        "heavy = sorted(name for name in ('torch', 'diffusers', 'onnxruntime') if name in sys.modules)\n"
        "assert not heavy, heavy\n"
    )
    backend = Path(__file__).resolve().parents[1]
    result = subprocess.run([sys.executable, "-c", code], cwd=backend, capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stderr
