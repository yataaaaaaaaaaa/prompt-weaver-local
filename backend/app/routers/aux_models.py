"""Auxiliary models (IP-Adapters, ControlNets, the pose estimator and the face detector): status and installs.

Route signatures (paths, parameters, response models, `responses`) are the API contract mirrored in
backend/openapi.json and frontend/src/api/schema.gen.ts: change them only together with `npm run gen:api`.
Downloads are cancelled with POST /api/downloads/{task_id}/cancel and report progress on /ws/tasks.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..dependencies import ServicesDep
from ..schemas import AuxModelInstallResponse, AuxModelStatus
from ..services.aux_models import UnknownAuxModel

router = APIRouter(prefix="/api/aux-models", tags=["aux-models"])


@router.get("", response_model=AuxModelStatus)
def aux_model_status(services: ServicesDep) -> AuxModelStatus:
    """Every auxiliary model with its files (on disk, downloading) and the folder of each file role."""
    return services.aux_models.status()


@router.post(
    "/{model_id}/install",
    response_model=AuxModelInstallResponse,
    responses={404: {"description": "Unknown auxiliary model"}},
)
def install_aux_model(model_id: str, services: ServicesDep) -> AuxModelInstallResponse:
    """Downloads the files of the model that are not on disk yet (found first by name and size or by hash, also an
    accepted equivalent file; a running download is joined)."""
    try:
        return services.aux_models.install(model_id)
    except UnknownAuxModel as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
