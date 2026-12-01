"""Edits of generated images (the Edit section; POST /api/edits and the detection, requirements and history routes).

THE owner of:
- how each operation runs (EditService._plan): the runtime edit (diffusion_lora_runtime ImageEditSpec: img2img,
  inpainting, outpainting, upscale; its canvas math is the runtime's canvas.py), the ControlNet (OpenPose control image
  drawn by the runtime's openpose.py from the edited skeletons), the identity reference (the source picture itself as
  the IP-Adapter reference, through the IP-Adapter rule of services/ip_adapters.py) and the sampling budget;
- what each operation needs for a model and whether it is on disk (requirements, OPERATION_NEEDS): the same rule
  GET /api/edits/requirements shows and create() applies (an operation whose required model is missing is refused
  with the reason, 409);
- the edit chain (history): every edited output records its source and its chain's root (OutputRecord.edit).

The edit runs on the one generation path (services/generation.py GenerationService.generate_edit: the same generator,
progress events, cancel, output ids and saving). The model, LoRAs with their weights, prompt, steps, CFG and seed come
with the request (the frontend prefills them from the source output); the saved output keeps the source's selections
and character, and records OutputRecord.edit.

Operations (budget = the largest area sampled at once; "native" is 1024 x 1024 for SDXL, 768 x 768 for SD 1.5):
- outpaint: the canvas padded on the sides asked for, the new area (plus an overlap of the picture) repainted; budget:
  the source's area;
- inpaint: the brushed mask repainted; with focus_region only the box around it, at the native budget;
- expression: the face (box grown by EditDefaults.face_margin, as an ellipse, plus any brushed strokes) repainted at
  the native budget, the source's face as the IP-Adapter face reference (the face box grown by FACE_REFERENCE_MARGIN,
  cropped into <data dir>/cache/edit_references: derived data; the whole picture when the face was only brushed);
- pose: a new picture of the source's size guided by ControlNet OpenPose (the edited skeletons) and the source as the
  IP-Adapter general reference; a strength below 1 starts from the source (ControlNet img2img);
- angle: a new picture of the source's size with the view tags and the source as the IP-Adapter general reference;
  a strength below 1 starts from the source;
- variation: img2img of the whole picture; upscale: the picture enlarged by `scale` then a light img2img pass.
Pictures are detected with the annotators (AnnotatorPort; DWPose and the anime face detector of
services/edit_models.py), which run on the CPU.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from diffusion_lora_runtime.annotators import AnnotatorError, FaceBox, PoseFigure as RuntimePoseFigure
from diffusion_lora_runtime.canvas import mask_from_ellipse, mask_from_strokes
from diffusion_lora_runtime.openpose import render_openpose
from diffusion_lora_runtime.schemas import (
    CanvasPadding,
    ControlNetSpec,
    ImageEditSpec,
    MaskStroke as RuntimeMaskStroke,
)
from PIL import Image, ImageChops

from ..settings import AppPaths
from ..schemas import (
    EDIT_DEFAULTS,
    AngleParams,
    AuxModelPurpose,
    EditHistory,
    EditNeed,
    EditOperation,
    EditOperationSupport,
    EditRequest,
    EditRequirements,
    EditVersion,
    ExpressionParams,
    FaceDetection,
    FaceRegion,
    GenerateRequest,
    InpaintParams,
    MaskStroke,
    ModelArchitecture,
    OutpaintParams,
    OutputEdit,
    OutputRecord,
    OutputReference,
    PoseDetection,
    PoseFigure,
    PoseParams,
    ReferenceFocus,
    UpscaleParams,
    VariationParams,
)
from .aux_models import AuxModelResolution, AuxModelService, AuxModelSpec
from .generation import GenerationFailed, GenerationService, IpAdapterResolver, ReferenceInput
from .outputs import OutputNotFound, OutputRepository
from .pictures import save_picture_atomic

logger = logging.getLogger(__name__)

# The sampling budget of the operations that repaint a small area at full resolution (detailer).
NATIVE_BUDGET: dict[ModelArchitecture, tuple[int, int]] = {"sdxl": (1024, 1024), "sd15": (768, 768)}
# Margin of the detailer crop around the mask (canvas pixels).
CROP_MARGIN = 48
# The face reference of an expression change: the face box grown by this share on every side (hair and chin).
FACE_REFERENCE_MARGIN = 0.5
UNSUPPORTED_FAMILY_REASON = "This edit needs an SD 1.5 or SDXL model."


@dataclass(frozen=True)
class NeedRule:
    """An auxiliary model an operation uses: its purpose, the IP-Adapter focus for references, and whether the
    operation cannot run without it."""

    purpose: AuxModelPurpose
    required: bool
    focus: ReferenceFocus | None = None


# THE rule "what does an operation use" (requirements and create both read it).
OPERATION_NEEDS: dict[EditOperation, tuple[NeedRule, ...]] = {
    "outpaint": (),
    "inpaint": (),
    "expression": (NeedRule("face_detector", required=False), NeedRule("reference", required=False, focus="face")),
    "pose": (
        NeedRule("pose_estimator", required=False),
        NeedRule("pose_control", required=True),
        NeedRule("reference", required=False, focus="general"),
    ),
    "angle": (NeedRule("reference", required=False, focus="general"),),
    "variation": (),
    "upscale": (),
}

NEED_LABELS: dict[AuxModelPurpose, str] = {
    "reference": "IP-Adapter",
    "pose_control": "ControlNet OpenPose",
    "pose_estimator": "Pose estimator",
    "face_detector": "Face detector",
}


class UnknownEditSource(LookupError):
    """The output to edit (or to look at) does not exist (HTTP 404)."""


class EditNotReady(RuntimeError):
    """An auxiliary model the request needs is not on disk (HTTP 409, with what to install)."""


class EditFailed(RuntimeError):
    """A picture could not be read or annotated (HTTP 409)."""


class AnnotatorPort(Protocol):
    """The picture annotators (services/annotators.py has the real ones; tests inject fakes)."""

    def detect_pose(self, image: Image.Image, *, detector_path: Path, estimator_path: Path) -> list[RuntimePoseFigure]: ...

    def detect_faces(self, image: Image.Image, *, model_path: Path) -> list[FaceBox]: ...


AnnotatorFactory = Callable[[], AnnotatorPort]


@dataclass(frozen=True)
class _Source:
    record: OutputRecord
    image_path: Path
    size: tuple[int, int]


@dataclass(frozen=True)
class _Plan:
    """How one edit runs: the runtime inputs, the sampling budget (the generate request's size) and what is recorded."""

    budget: tuple[int, int]
    edit: ImageEditSpec | None = None
    controlnet: ControlNetSpec | None = None
    reference: ReferenceInput | None = None
    identity: OutputReference | None = None
    control_model: str | None = None


@dataclass(frozen=True)
class _Link:
    """What the edit chain needs of an output (cached: output metadata is never rewritten)."""

    root: str
    source: str | None
    operation: EditOperation | None


class EditService:
    def __init__(
        self,
        *,
        paths: AppPaths,
        outputs: OutputRepository,
        generation: GenerationService,
        aux_models: AuxModelService,
        ip_adapters: IpAdapterResolver,
        annotator_factory: AnnotatorFactory,
    ) -> None:
        """Performs no IO. The annotators are created on first use (the real ones import onnxruntime)."""
        self._paths = paths
        self._outputs = outputs
        self._generation = generation
        self._aux = aux_models
        self._ip_adapters = ip_adapters
        self._annotator_factory = annotator_factory
        self._annotators: AnnotatorPort | None = None
        self._annotators_lock = threading.Lock()
        self._links: dict[str, _Link] = {}
        self._links_lock = threading.Lock()

    # -- requirements ---------------------------------------------------------------------------------------------

    def requirements(self, model_path: str) -> EditRequirements:
        """What every operation uses with the model at `model_path`, and whether it is on disk. Never hashes."""
        architecture = self._aux.architecture_of(model_path)
        operations = []
        for operation, rules in OPERATION_NEEDS.items():
            needs = [self._need(rule, model_path, architecture) for rule in rules]
            operations.append(
                EditOperationSupport(
                    operation=operation, ready=all(need.ready for need in needs if need.required), needs=needs
                )
            )
        return EditRequirements(architecture=architecture, operations=operations)

    def _need(self, rule: NeedRule, model_path: str, architecture: ModelArchitecture | None) -> EditNeed:
        label = NEED_LABELS[rule.purpose]
        if rule.purpose == "reference":
            assert rule.focus is not None
            resolution = self._ip_adapters.resolve(model_path, rule.focus)
            support = resolution.support
            model = self._aux.catalog.model(support.variant_id) if support.variant_id else None
            state = self._aux.resolve(model) if model is not None else None
            return EditNeed(
                aux_model_id=support.variant_id,
                label=model.label if model is not None else label,
                purpose=rule.purpose,
                required=rule.required,
                ready=support.ready,
                downloading=state.downloading if state is not None else False,
                verifying=state.verifying if state is not None else False,
                download_bytes=state.missing_bytes if state is not None else 0,
                reason=support.reason,
            )
        model = self._aux.catalog.find(rule.purpose, architecture)
        if model is None:
            reason = UNSUPPORTED_FAMILY_REASON if architecture is None else f"No {label} for this model."
            return EditNeed(
                aux_model_id=None,
                label=label,
                purpose=rule.purpose,
                required=rule.required,
                ready=False,
                downloading=False,
                verifying=False,
                download_bytes=0,
                reason=reason,
            )
        state = self._aux.resolve(model)
        return EditNeed(
            aux_model_id=model.id,
            label=model.label,
            purpose=rule.purpose,
            required=rule.required,
            ready=state.ready,
            downloading=state.downloading,
            verifying=state.verifying,
            download_bytes=state.missing_bytes,
            reason=None if state.ready else _missing_reason(model, state),
        )

    # -- detections -----------------------------------------------------------------------------------------------

    def detect_pose(self, output_id: str) -> PoseDetection:
        """The poses of an output's picture (DWPose). Raises UnknownEditSource, EditNotReady, EditFailed."""
        source = self._source(output_id)
        # The pose estimator's files: the person detector, then the pose model (services/edit_models.py).
        model, paths = self._required_model("pose_estimator", None, "detect poses")
        detector, estimator = (paths[file.id] for file in model.files)
        picture = self._open(source.image_path)
        try:
            figures = self._require_annotators().detect_pose(picture, detector_path=detector, estimator_path=estimator)
        except AnnotatorError as exc:
            raise EditFailed(f"Pose detection failed: {exc}") from exc
        return PoseDetection(
            width=picture.width,
            height=picture.height,
            figures=[
                PoseFigure(keypoints=[list(point) if point is not None else None for point in figure.keypoints])
                for figure in figures
            ],
        )

    def detect_faces(self, output_id: str) -> FaceDetection:
        """The faces of an output's picture (the anime face detector). Raises UnknownEditSource, EditNotReady,
        EditFailed."""
        source = self._source(output_id)
        model, paths = self._required_model("face_detector", None, "detect faces")
        picture = self._open(source.image_path)
        try:
            faces = self._require_annotators().detect_faces(picture, model_path=paths[model.files[0].id])
        except AnnotatorError as exc:
            raise EditFailed(f"Face detection failed: {exc}") from exc
        return FaceDetection(
            width=picture.width,
            height=picture.height,
            faces=[FaceRegion(x0=face.box[0], y0=face.box[1], x1=face.box[2], y1=face.box[3], score=face.score) for face in faces],
        )

    # -- history --------------------------------------------------------------------------------------------------

    def history(self, output_id: str) -> EditHistory:
        """The edit chain of `output_id`: its root (when it still exists), then every existing output of the chain in
        creation order (edits are always newer than their root). Raises UnknownEditSource."""
        ids = self._outputs.list_ids()
        link = self._link(output_id) if output_id in ids else None
        if link is None:
            raise UnknownEditSource(f"Unknown output '{output_id}'.")
        root = link.root
        versions: list[EditVersion] = []
        for candidate in ids:
            if candidate < root:
                continue
            candidate_link = self._link(candidate)
            if candidate_link is not None and candidate_link.root == root:
                versions.append(
                    EditVersion(
                        output_id=candidate, source_output_id=candidate_link.source, operation=candidate_link.operation
                    )
                )
        return EditHistory(root_output_id=root, versions=versions)

    def _link(self, output_id: str) -> _Link | None:
        with self._links_lock:
            cached = self._links.get(output_id)
        if cached is not None:
            return cached
        try:
            record = self._outputs.load(output_id)
        except OutputNotFound:
            return None
        except Exception:
            logger.warning("Output %s cannot be read for the edit history", output_id, exc_info=True)
            return None
        edit = record.edit
        link = (
            _Link(root=edit.root_output_id, source=edit.source_output_id, operation=edit.operation)
            if edit is not None
            else _Link(root=output_id, source=None, operation=None)
        )
        with self._links_lock:
            self._links[output_id] = link
        return link

    # -- edits ----------------------------------------------------------------------------------------------------

    def create(self, request: EditRequest) -> OutputRecord:
        """Run the edit and save its result as a new output (OutputRecord.edit links it to its source). Raises
        UnknownEditSource, EditNotReady (a required auxiliary model is missing), GenerationFailed /
        GenerationCancelledError (the generation path's errors)."""
        source = self._source(request.source_output_id)
        architecture = self._aux.architecture_of(request.model.path)
        plan = self._plan(request, source, architecture)
        source_edit = source.record.edit
        record_edit = OutputEdit(
            source_output_id=source.record.output_id,
            root_output_id=source_edit.root_output_id if source_edit is not None else source.record.output_id,
            operation=request.params.operation,
            params=request.params,
            prompt=request.prompt,
            identity=plan.identity,
            control_model=plan.control_model,
        )
        generate_request = GenerateRequest(
            model=request.model,
            loras=request.loras,
            prompt=request.prompt,
            selections=source.record.selections,
            width=plan.budget[0],
            height=plan.budget[1],
            steps=request.steps,
            guidance_scale=request.guidance_scale,
            prompt_seed=source.record.prompt_seed,
            seed=request.seed,
            negative_prompt=request.negative_prompt,
        )
        extra: dict[str, Any] = {"edit": record_edit.model_dump(mode="json")}
        if source.record.character is not None:
            extra["character"] = source.record.character.model_dump(mode="json")
        record = self._generation.generate_edit(
            generate_request,
            edit=plan.edit,
            controlnet=plan.controlnet,
            reference=plan.reference,
            extra_metadata=extra,
        )
        with self._links_lock:
            self._links[record.output_id] = _Link(
                root=record_edit.root_output_id, source=record_edit.source_output_id, operation=record_edit.operation
            )
        return record

    def _plan(self, request: EditRequest, source: _Source, architecture: ModelArchitecture | None) -> _Plan:
        params = request.params
        width, height = source.size
        image = str(source.image_path)
        native = NATIVE_BUDGET.get(architecture, source.size) if architecture is not None else source.size
        if isinstance(params, OutpaintParams):
            return _Plan(
                budget=source.size,
                edit=ImageEditSpec(
                    image=image,
                    strength=params.strength,
                    padding=CanvasPadding(left=params.left, top=params.top, right=params.right, bottom=params.bottom),
                    mask_feather=params.feather,
                    padding_overlap=max(16, params.feather * 2),
                ),
            )
        if isinstance(params, InpaintParams):
            mask = mask_from_strokes(source.size, _runtime_strokes(params.strokes))
            return _Plan(
                budget=native if params.focus_region else source.size,
                edit=ImageEditSpec(
                    image=image,
                    strength=params.strength,
                    mask=mask,
                    mask_feather=params.feather,
                    crop_to_mask=params.focus_region,
                    crop_margin=CROP_MARGIN,
                ),
            )
        if isinstance(params, ExpressionParams):
            mask = _face_mask(source.size, params.face, params.strokes)
            reference, identity = self._identity(
                request, source, "face", params.identity, params.identity_strength, face=params.face
            )
            return _Plan(
                budget=native,
                edit=ImageEditSpec(
                    image=image,
                    strength=params.strength,
                    mask=mask,
                    mask_feather=params.feather,
                    crop_to_mask=True,
                    crop_margin=CROP_MARGIN,
                ),
                reference=reference,
                identity=identity,
            )
        if isinstance(params, PoseParams):
            model, paths = self._required_model("pose_control", architecture, "change the pose")
            control_path = next(iter(paths.values()))
            figures = [[tuple(point) if point is not None else None for point in figure.keypoints] for figure in params.figures]
            reference, identity = self._identity(request, source, "general", params.identity, params.identity_strength)
            return _Plan(
                budget=_rounded(source.size),
                edit=ImageEditSpec(image=image, strength=params.strength) if params.strength < 1.0 else None,
                controlnet=ControlNetSpec(
                    model_path=str(control_path),
                    image=render_openpose(figures, source.size),
                    scale=params.control_scale,
                    architecture=model.architecture,
                ),
                reference=reference,
                identity=identity,
                control_model=control_path.name,
            )
        if isinstance(params, AngleParams):
            reference, identity = self._identity(request, source, "general", params.identity, params.identity_strength)
            return _Plan(
                budget=_rounded(source.size),
                edit=ImageEditSpec(image=image, strength=params.strength) if params.strength < 1.0 else None,
                reference=reference,
                identity=identity,
            )
        if isinstance(params, VariationParams):
            return _Plan(budget=source.size, edit=ImageEditSpec(image=image, strength=params.strength))
        if isinstance(params, UpscaleParams):
            return _Plan(
                budget=(round(width * params.scale), round(height * params.scale)),
                edit=ImageEditSpec(image=image, strength=params.strength, scale=params.scale),
            )
        raise AssertionError(f"Unknown edit operation {params!r}")

    def _identity(
        self,
        request: EditRequest,
        source: _Source,
        focus: ReferenceFocus,
        wanted: bool,
        strength: float,
        *,
        face: FaceRegion | None = None,
    ) -> tuple[ReferenceInput | None, OutputReference | None]:
        """The source picture (its `face` crop when given) as the IP-Adapter reference of `focus` (the IP-Adapter rule
        of services/ip_adapters.py), and what the output records: applied, or why not; (None, None) when not asked
        for."""
        if not wanted:
            return None, None
        resolution = self._ip_adapters.resolve(request.model.path, focus)
        support = resolution.support
        if (
            not support.ready
            or resolution.adapter_path is None
            or resolution.image_encoder_path is None
            or resolution.architecture is None
        ):
            return None, OutputReference(
                applied=False, variant_id=support.variant_id, strength=None, image_ids=[], reason=support.reason
            )
        reference = ReferenceInput(
            adapter_path=resolution.adapter_path,
            image_encoder_path=resolution.image_encoder_path,
            image_paths=(self._face_reference(source, face) if face is not None else source.image_path,),
            strength=strength,
            architecture=resolution.architecture,
        )
        return reference, OutputReference(
            applied=True,
            variant_id=support.variant_id,
            strength=strength,
            image_ids=[source.record.output_id],
            reason=None,
        )

    def _face_reference(self, source: _Source, face: FaceRegion) -> Path:
        """The source's face (the box grown by FACE_REFERENCE_MARGIN, kept inside the picture) as a PNG in the cache,
        made once per output and box."""
        margin_x = (face.x1 - face.x0) * FACE_REFERENCE_MARGIN
        margin_y = (face.y1 - face.y0) * FACE_REFERENCE_MARGIN
        box = (
            max(0, round(face.x0 - margin_x)),
            max(0, round(face.y0 - margin_y)),
            min(source.size[0], round(face.x1 + margin_x)),
            min(source.size[1], round(face.y1 + margin_y)),
        )
        target = self._paths.cache_dir / "edit_references" / f"{source.record.output_id}-{'-'.join(map(str, box))}.png"
        if not target.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(source.image_path) as picture:
                save_picture_atomic(picture.convert("RGB").crop(box), target, format="PNG")
        return target

    def _required_model(
        self, purpose: AuxModelPurpose, architecture: ModelArchitecture | None, action: str
    ) -> tuple[AuxModelSpec, dict[str, Path]]:
        model = self._aux.catalog.find(purpose, architecture)
        if model is None:
            raise EditNotReady(f"No {NEED_LABELS[purpose]} for this model: it cannot {action}.")
        return model, self._ready_files(model, action)

    def _ready_files(self, model: AuxModelSpec, action: str) -> dict[str, Path]:
        state = self._aux.resolve(model)
        if not state.ready:
            raise EditNotReady(f"{_missing_reason(model, state)} ({action})")
        return state.paths

    # -- pictures and annotators ----------------------------------------------------------------------------------

    def _source(self, output_id: str) -> _Source:
        try:
            record = self._outputs.load(output_id)
            image_path = self._outputs.image_path(output_id)
        except OutputNotFound as exc:
            raise UnknownEditSource(f"Unknown output '{output_id}'.") from exc
        try:
            with Image.open(image_path) as picture:
                size = picture.size
        except (OSError, ValueError) as exc:
            raise EditFailed(f"The picture of output {output_id} cannot be read: {exc}") from exc
        return _Source(record=record, image_path=image_path, size=size)

    @staticmethod
    def _open(path: Path) -> Image.Image:
        try:
            with Image.open(path) as picture:
                return picture.convert("RGB")
        except (OSError, ValueError) as exc:
            raise EditFailed(f"The picture cannot be read: {exc}") from exc

    def _require_annotators(self) -> AnnotatorPort:
        with self._annotators_lock:
            if self._annotators is None:
                try:
                    self._annotators = self._annotator_factory()
                except Exception as exc:
                    raise EditFailed(f"The picture annotators cannot start: {exc}") from exc
            return self._annotators


def _missing_reason(model: AuxModelSpec, state: AuxModelResolution) -> str:
    if state.verifying:
        return f"The {model.label} found on disk is being checked."
    if state.downloading:
        return f"The {model.label} is downloading."
    return f"Install the {model.label} to use it."


def _rounded(size: tuple[int, int]) -> tuple[int, int]:
    """A size the sampler accepts (multiples of 8)."""
    return (max(64, size[0] // 8 * 8), max(64, size[1] // 8 * 8))


def _runtime_strokes(strokes: list[MaskStroke]) -> list[RuntimeMaskStroke]:
    return [
        RuntimeMaskStroke(points=tuple((float(x), float(y)) for x, y in stroke.points), radius=stroke.radius, erase=stroke.erase)
        for stroke in strokes
    ]


def _face_mask(size: tuple[int, int], face: FaceRegion | None, strokes: list[MaskStroke]) -> Image.Image:
    """The area an expression change repaints: the face box grown by EditDefaults.face_margin on every side, as an
    ellipse, plus the painted strokes, minus the erased ones."""
    mask = Image.new("L", size, 0)
    if face is not None:
        margin_x = (face.x1 - face.x0) * EDIT_DEFAULTS.face_margin
        margin_y = (face.y1 - face.y0) * EDIT_DEFAULTS.face_margin
        mask = mask_from_ellipse(size, (face.x0 - margin_x, face.y0 - margin_y, face.x1 + margin_x, face.y1 + margin_y))
    if strokes:
        painted = mask_from_strokes(size, [stroke for stroke in _runtime_strokes(strokes) if not stroke.erase])
        mask = ImageChops.lighter(mask, painted)
        erased = [stroke for stroke in _runtime_strokes(strokes) if stroke.erase]
        if erased:
            mask = ImageChops.multiply(
                mask, ImageChops.invert(mask_from_strokes(size, [RuntimeMaskStroke(s.points, s.radius) for s in erased]))
            )
    return mask


__all__ = [
    "AnnotatorFactory",
    "AnnotatorPort",
    "EditFailed",
    "EditNotReady",
    "EditService",
    "GenerationFailed",
    "OPERATION_NEEDS",
    "UnknownEditSource",
]
