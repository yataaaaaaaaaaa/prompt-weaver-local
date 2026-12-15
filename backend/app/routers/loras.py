"""The LoRA index (services/lora_index.py): the LoRA files of the LoRA folders, for the LoRA picker, and the user's own
LoRA folders.

Route signatures (paths, parameters, response models, `responses`) are the API contract mirrored in
backend/openapi.json and frontend/src/api/schema.gen.ts: change them only together with `npm run gen:api`.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..dependencies import ServicesDep
from ..schemas import LoraFoldersUpdate, LoraIndex, LoraScanRequest
from ..services.lora_index import LoraFoldersError

router = APIRouter(prefix="/api/loras", tags=["loras"])


@router.post("/scan", response_model=LoraIndex)
def scan_loras(request: LoraScanRequest, services: ServicesDep) -> LoraIndex:
    """Scans the LoRA folders (only new or changed files are read) and answers every LoRA file, which of
    `check_paths` are missing and the family of `model_path`."""
    return services.loras.index(request)


@router.put(
    "/folders",
    response_model=list[str],
    responses={422: {"description": "A folder that is not a full path or does not exist"}},
)
def set_lora_folders(update: LoraFoldersUpdate, services: ServicesDep) -> list[str]:
    """Sets the user's own LoRA folders; answers every folder the index scans (the app's LoRA folder first)."""
    try:
        return services.loras.set_folders(update.folders)
    except LoraFoldersError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
