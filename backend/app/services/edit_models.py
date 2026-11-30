"""The auxiliary models of the Edit section, pinned on Hugging Face (sizes and SHA-256 of the pinned revisions), and the
app's whole auxiliary catalog (AUX_MODEL_CATALOG: the IP-Adapter variants of services/ip_adapters.py, then these).

- ControlNet OpenPose for SDXL: xinsir/controlnet-openpose-sdxl-1.0 (2.5 GB, fp16, Diffusers layout), downloaded as
  "xinsir-controlnet-openpose-sdxl-1.0.safetensors"; thibaud/controlnet-openpose-sdxl-1.0 "OpenPoseXL2.safetensors"
  (5 GB, fp32, the same configuration) is accepted when a ComfyUI install already holds it (found by name and size, or
  by hash, also when renamed or in a sub-folder of models/controlnet);
- ControlNet OpenPose for SD 1.5: comfyanonymous/ControlNet-v1-1_fp16_safetensors
  "control_v11p_sd15_openpose_fp16.safetensors" (723 MB, original ControlNet layout); webui's ControlNet 1.0
  "control_openpose-fp16.safetensors" is accepted;
- the pose estimator: yzd-v/DWPose "yolox_l.onnx" (person detector, 217 MB) + "dw-ll_ucoco_384.onnx" (whole-body
  pose, 134 MB), the files of ComfyUI's controlnet_aux DWPose preprocessor;
- the face detector: deepghs/anime_face_detection "face_detect_v1.4_s/model.onnx" (YOLOv8s trained on anime faces,
  45 MB), saved as "anime_face_detect_v1.4_s.onnx".

The runtime loads them (diffusion_lora_runtime.controlnet / annotators); services/edits.py decides which one an
operation needs for a model (EditService.requirements).
"""

from __future__ import annotations

from .aux_models import AcceptedFile, AuxModelCatalog, AuxModelSpec, HubFileSpec
from .ip_adapters import IP_ADAPTER_CATALOG

XINSIR_OPENPOSE_REPO = "xinsir/controlnet-openpose-sdxl-1.0"
XINSIR_OPENPOSE_REVISION = "23f966cd5cfdd3f7729c903e243d87152162d2b7"
COMFY_CONTROLNET_REPO = "comfyanonymous/ControlNet-v1-1_fp16_safetensors"
COMFY_CONTROLNET_REVISION = "ab830a51c5c573a5b85bfdbaa3ae0ab7e1baf5f7"
DWPOSE_REPO = "yzd-v/DWPose"
DWPOSE_REVISION = "1a7144101628d69ee7a3768d1ee3a094070dc388"
ANIME_FACE_REPO = "deepghs/anime_face_detection"
ANIME_FACE_REVISION = "784dc4c0bb692351ddcdbe6131a050b17d3025d5"

CONTROLNET_OPENPOSE_SDXL = AuxModelSpec(
    id="controlnet-openpose-sdxl",
    label="ControlNet OpenPose (SDXL)",
    purpose="pose_control",
    architecture="sdxl",
    files=(
        HubFileSpec(
            id="controlnet-openpose-sdxl-xinsir",
            role="controlnet",
            name="xinsir-controlnet-openpose-sdxl-1.0.safetensors",
            repo=XINSIR_OPENPOSE_REPO,
            revision=XINSIR_OPENPOSE_REVISION,
            repo_path="diffusion_pytorch_model.safetensors",
            size_bytes=2502139104,
            sha256="b8524e557a7df60d081f5d4a0eb109967d107df217943bf88c2d99b9ebcc06c5",
            kind_label="ControlNet",
            accepted=(
                AcceptedFile(
                    id="controlnet-openpose-sdxl-thibaud",
                    name="OpenPoseXL2.safetensors",
                    size_bytes=5004167829,
                    sha256="5a4b928cb1e93748217900cb66d4135bf70d932d2924232f925910fad9e43a92",
                ),
            ),
        ),
    ),
)

CONTROLNET_OPENPOSE_SD15 = AuxModelSpec(
    id="controlnet-openpose-sd15",
    label="ControlNet OpenPose (SD 1.5)",
    purpose="pose_control",
    architecture="sd15",
    files=(
        HubFileSpec(
            id="controlnet-openpose-sd15-v11",
            role="controlnet",
            name="control_v11p_sd15_openpose_fp16.safetensors",
            repo=COMFY_CONTROLNET_REPO,
            revision=COMFY_CONTROLNET_REVISION,
            repo_path="control_v11p_sd15_openpose_fp16.safetensors",
            size_bytes=722601100,
            sha256="4003c1da17b0e4ba444e02140e1c0d83bb24b79e4dcfd613c3a554d38f0f89c7",
            kind_label="ControlNet",
            accepted=(
                AcceptedFile(
                    id="controlnet-openpose-sd15-v10",
                    name="control_openpose-fp16.safetensors",
                    size_bytes=722596338,
                    sha256="337a30c5636697704370bd2413b43cebf1937abcdccc96f3525018ad5c220702",
                ),
            ),
        ),
    ),
)

POSE_DETECTOR_FILE = HubFileSpec(
    id="dwpose-yolox-l",
    role="annotator",
    name="yolox_l.onnx",
    repo=DWPOSE_REPO,
    revision=DWPOSE_REVISION,
    repo_path="yolox_l.onnx",
    size_bytes=216746733,
    sha256="7860ae79de6c89a3c1eb72ae9a2756c0ccfbe04b7791bb5880afabd97855a411",
    kind_label="Pose estimator",
)
POSE_ESTIMATOR_FILE = HubFileSpec(
    id="dwpose-dw-ll-ucoco-384",
    role="annotator",
    name="dw-ll_ucoco_384.onnx",
    repo=DWPOSE_REPO,
    revision=DWPOSE_REVISION,
    repo_path="dw-ll_ucoco_384.onnx",
    size_bytes=134399116,
    sha256="724f4ff2439ed61afb86fb8a1951ec39c6220682803b4a8bd4f598cd913b1843",
    kind_label="Pose estimator",
)

POSE_ESTIMATOR = AuxModelSpec(
    id="pose-estimator-dwpose",
    label="DWPose pose estimator",
    purpose="pose_estimator",
    architecture=None,
    files=(POSE_DETECTOR_FILE, POSE_ESTIMATOR_FILE),
)

FACE_DETECTOR_FILE = HubFileSpec(
    id="anime-face-detector-v1.4-s",
    role="annotator",
    name="anime_face_detect_v1.4_s.onnx",
    repo=ANIME_FACE_REPO,
    revision=ANIME_FACE_REVISION,
    repo_path="face_detect_v1.4_s/model.onnx",
    size_bytes=44583229,
    sha256="403b5bc93b6ff789b7d183418df4a1364049bac00c24acd927604a7ff6891483",
    kind_label="Face detector",
)

FACE_DETECTOR = AuxModelSpec(
    id="face-detector-anime",
    label="Anime face detector",
    purpose="face_detector",
    architecture=None,
    files=(FACE_DETECTOR_FILE,),
)

EDIT_AUX_MODELS: tuple[AuxModelSpec, ...] = (
    CONTROLNET_OPENPOSE_SDXL,
    CONTROLNET_OPENPOSE_SD15,
    POSE_ESTIMATOR,
    FACE_DETECTOR,
)

# THE auxiliary catalog of the app: the IP-Adapter variants (their own catalog owns them) and the edit models.
AUX_MODEL_CATALOG = AuxModelCatalog(
    models=(*(variant.as_aux_model() for variant in IP_ADAPTER_CATALOG.variants), *EDIT_AUX_MODELS)
)
