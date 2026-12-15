"""THE adapter to diffusion-lora-runtime: the only module of the app importing it (tests/test_architecture.py checks it).

Two parts:
- the runtime's torch-free API the services use, re-exported from here (importing it never loads torch: the runtime
  resolves its heavy names lazily): the OpenPose skeleton and its renderer, the canvas masks, the edit, ControlNet and
  IP-Adapter requests, the annotators (onnxruntime is imported on the first detection), the inline LoRA syntax, the
  checkpoint family detection and the safetensors tensor names (read from the header: the LoRA index tells a LoRA's
  family from them); and the skeleton exported to the frontend (PoseSkeletonDefaults);
- the generator (GeneratorPort over DiffusionGenerator, whose runtime classes load torch): its runtime names are
  imported by create_runtime_generator on the first generation (factory._default_generator_factory), and the
  annotators by create_runtime_annotators on the first detection. Tests never create them; they inject fakes.
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

from diffusion_lora_runtime.annotators import AnnotatorError, FaceBox, FaceDetector, PoseEstimator, PoseFigure
from diffusion_lora_runtime.canvas import mask_from_ellipse, mask_from_strokes
from diffusion_lora_runtime.checkpoint_inspection import SafetensorsHeaderError, pipeline_architecture, read_safetensors_keys
from diffusion_lora_runtime.openpose import BODY_COLORS, BODY_KEYPOINT_NAMES, BODY_LIMBS, render_openpose
from diffusion_lora_runtime.prompt_lora import PromptLoRAResolutionError, extract_prompt_lora_specs, strip_prompt_lora_tags
from diffusion_lora_runtime.schemas import (
    CanvasPadding,
    ControlNetSpec,
    ImageEditSpec,
    IPAdapterSpec,
    KSampleConfig,
    LoRASpec as RuntimeLoRASpec,
    MaskStroke,
)
from PIL import Image

from ..schemas import ApiModel, GenerateRequest, export_defaults
from .generation import (
    GeneratedImage,
    GenerationCancelledError,
    GenerationFailed,
    GeneratorPort,
    ReferenceInput,
    StepCallback,
)

if TYPE_CHECKING:
    from diffusion_lora_runtime import DiffusionGenerator

__all__ = [
    "AnnotatorError",
    "BODY_COLORS",
    "BODY_KEYPOINT_NAMES",
    "BODY_LIMBS",
    "CanvasPadding",
    "ControlNetSpec",
    "FaceBox",
    "ImageEditSpec",
    "MaskStroke",
    "PoseFigure",
    "PoseSkeletonDefaults",
    "RuntimeAnnotators",
    "RuntimeGenerator",
    "SafetensorsHeaderError",
    "create_runtime_annotators",
    "create_runtime_generator",
    "extract_prompt_lora_specs",
    "mask_from_ellipse",
    "mask_from_strokes",
    "pipeline_architecture",
    "read_safetensors_keys",
    "render_openpose",
    "strip_prompt_lora_tags",
]


@export_defaults
class PoseSkeletonDefaults(ApiModel):
    """The OpenPose body skeleton, from its one definition (diffusion_lora_runtime.openpose): the keypoint names in
    order, the limbs (pairs of keypoint indexes) and the color of each keypoint and limb (RGB). Exported to the
    frontend as POSE_SKELETON_DEFAULTS (the skeleton editor draws the same skeleton the ControlNet sees)."""

    keypoints: list[str] = list(BODY_KEYPOINT_NAMES)
    limbs: list[list[int]] = [list(limb) for limb in BODY_LIMBS]
    colors: list[list[int]] = [list(color) for color in BODY_COLORS]


# Every runtime failure a generation can raise, reported as GenerationFailed. IP-Adapter failures are covered: a
# missing/unreadable reference image is a ReferenceImageError (ValueError); missing weights, a bad image encoder,
# an adapter made for another model family or any Diffusers error while loading/scaling/unloading the adapter is an
# AdapterLoadError (RuntimeError). Edits too: a missing or unreadable source, mask or control image is an
# EditImageError (ValueError), a ControlNet that cannot be loaded an AdapterLoadError.
def _runtime_failures() -> tuple[type[BaseException], ...]:
    # Loads torch: only called once a generation ran.
    from diffusion_lora_runtime import AdapterLoadError, PromptEmbeddingResolutionError

    return (RuntimeError, ValueError, AdapterLoadError, PromptLoRAResolutionError, PromptEmbeddingResolutionError)


class RuntimeGenerator:
    """GeneratorPort over one long-lived DiffusionGenerator. The model stays loaded between calls; LoRA and IP-Adapter
    changes are applied to it in place (only a model, dtype or sampler change reloads it)."""

    def __init__(self, generator: DiffusionGenerator) -> None:
        self._generator = generator

    def generate(
        self,
        request: GenerateRequest,
        *,
        prompt_lora_dir: Path,
        prompt_embedding_dir: Path,
        on_step: StepCallback,
        reference: ReferenceInput | None = None,
        edit: ImageEditSpec | None = None,
        controlnet: ControlNetSpec | None = None,
    ) -> GeneratedImage:
        from diffusion_lora_runtime import GenerationCancelled  # loaded with the generator (torch)

        model = request.model
        try:
            result = self._generator.generate(
                prompt=request.prompt,
                negative_prompt=request.negative_prompt,
                model_path=model.path,
                model_id=model.id,
                model_name=model.name,
                loras=[
                    RuntimeLoRASpec(id=spec.id, name=spec.name, path=spec.path, weight=spec.weight)
                    for spec in request.loras
                ],
                ksample=KSampleConfig(
                    width=request.width,
                    height=request.height,
                    steps=request.steps,
                    cfg=request.guidance_scale,
                    seed=request.seed,
                ),
                torch_dtype=model.torch_dtype,
                prompt_lora_dir=prompt_lora_dir,
                prompt_embedding_dir=prompt_embedding_dir,
                progress_callback=on_step,
                ip_adapter=_ip_adapter_spec(reference),
                edit=edit,
                controlnet=controlnet,
            )
        # GenerationCancelled is a RuntimeError: it must be matched first.
        except GenerationCancelled as exc:
            raise GenerationCancelledError(str(exc)) from exc
        except _runtime_failures() as exc:
            raise GenerationFailed(str(exc)) from exc
        return GeneratedImage(
            image=result.image,
            seed=result.seed,
            prompt=result.prompt,
            negative_prompt=result.negative_prompt,
        )

    def cancel(self) -> None:
        # DiffusionGenerator only exposes generate/unload; cancellation goes through its runtime hook.
        cancel = getattr(getattr(self._generator, "runtime", None), "cancel_current_generation", None)
        if callable(cancel):
            cancel()

    def unload(self) -> None:
        self._generator.unload()


def _ip_adapter_spec(reference: ReferenceInput | None) -> IPAdapterSpec | None:
    """The runtime's IP-Adapter request for the character's reference images (None: no IP-Adapter)."""
    if reference is None:
        return None
    return IPAdapterSpec(
        adapter_path=str(reference.adapter_path),
        image_encoder_path=str(reference.image_encoder_path),
        image_paths=tuple(str(path) for path in reference.image_paths),
        scale=reference.strength,
        architecture=reference.architecture,
    )


def create_runtime_generator() -> GeneratorPort:
    """Build the real DiffusionGenerator-backed GeneratorPort (maps runtime exceptions to
    GenerationFailed / GenerationCancelledError; each LoRA keeps its GenerateRequest weight). Loads torch."""
    from diffusion_lora_runtime import DiffusionGenerator

    return RuntimeGenerator(DiffusionGenerator())


class RuntimeAnnotators:
    """services/edits.py AnnotatorPort over the runtime's ONNX annotators (DWPose, the anime face detector; CPU). The
    runtime imports onnxruntime on the first detection (its sessions are cached per model file)."""

    def detect_pose(self, image: Image.Image, *, detector_path: Path, estimator_path: Path) -> list[PoseFigure]:
        return PoseEstimator(detector_path, estimator_path).estimate(image)

    def detect_faces(self, image: Image.Image, *, model_path: Path) -> list[FaceBox]:
        return FaceDetector(model_path).detect(image)


def create_runtime_annotators() -> RuntimeAnnotators:
    return RuntimeAnnotators()
