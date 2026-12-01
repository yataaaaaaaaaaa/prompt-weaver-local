"""THE bridge to the backend's shared modules: the only module of pwl that imports the backend (tests/test_boundaries.py
checks it), and only its two pure modules, read from <repo>/backend:

- app.schemas, the API models (the truth of every request pwl sends and every answer it reads: requests are validated
  with them before they are sent, answers parsed with them);
- app.settings, the data dir layout (AppPaths: the server's state and log files), PROMPT_WEAVER_DATA_DIR, the model
  folders and the shared host and port (config/defaults.json).

Both import pydantic only (no FastAPI, no torch, no service): pwl talks to the backend over its HTTP API.
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = REPO_ROOT / "backend"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.schemas import (  # noqa: E402
    CHARACTER_ID_PATTERN,
    GENERATION_DEFAULTS,
    LORA_WEIGHT_DEFAULTS,
    REFERENCE_DEFAULTS,
    BootstrapResponse,
    Character,
    CharacterCollection,
    CharacterCreateRequest,
    CharacterDraft,
    FileImageSource,
    GenerateRequest,
    GenerationLoRA,
    GenerationSelection,
    GenerationTaskEvent,
    LocalModelFile,
    LocalModelIndex,
    ModelKind,
    ModelSpec,
    OutputRecord,
    TaskSnapshot,
)
from app.settings import DATA_DIR_ENV, AppPaths, load_shared_config, resolve_data_root  # noqa: E402

__all__ = [
    "BACKEND_DIR",
    "CHARACTER_ID_PATTERN",
    "DATA_DIR_ENV",
    "GENERATION_DEFAULTS",
    "LORA_WEIGHT_DEFAULTS",
    "REFERENCE_DEFAULTS",
    "AppPaths",
    "BootstrapResponse",
    "Character",
    "CharacterCollection",
    "CharacterCreateRequest",
    "CharacterDraft",
    "FileImageSource",
    "GenerateRequest",
    "GenerationLoRA",
    "GenerationSelection",
    "GenerationTaskEvent",
    "LocalModelFile",
    "LocalModelIndex",
    "ModelKind",
    "ModelSpec",
    "OutputRecord",
    "TaskSnapshot",
    "load_shared_config",
    "resolve_data_root",
]
