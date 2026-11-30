"""AnnotatorPort backed by diffusion-lora-runtime's ONNX annotators (DWPose, the anime face detector).

Imported lazily by services/container.py's default annotator factory: the runtime module imports onnxruntime on the
first detection only (its sessions are cached per model file). Tests never import it; they inject fake annotators.
"""

from __future__ import annotations

from pathlib import Path

from diffusion_lora_runtime.annotators import FaceBox, FaceDetector, PoseEstimator, PoseFigure
from PIL import Image


class RuntimeAnnotators:
    """services/edits.py AnnotatorPort over the runtime's annotators (CPU)."""

    def detect_pose(self, image: Image.Image, *, detector_path: Path, estimator_path: Path) -> list[PoseFigure]:
        return PoseEstimator(detector_path, estimator_path).estimate(image)

    def detect_faces(self, image: Image.Image, *, model_path: Path) -> list[FaceBox]:
        return FaceDetector(model_path).detect(image)


def create_runtime_annotators() -> RuntimeAnnotators:
    return RuntimeAnnotators()
