"""Edits of generated images: run an edit, what each operation needs, pose and face detection, the edit chain.

Route signatures (paths, parameters, response models, `responses`) are the API contract mirrored in
backend/openapi.json and frontend/src/api/schema.gen.ts: change them only together with `npm run gen:api`.
An edit's progress is the generation task's (GenerationTaskEvent on /ws/tasks); POST /api/generate/cancel cancels it.
"""

from __future__ import annotations

from collections.abc import Callable

from typing import Annotated, TypeVar

from fastapi import APIRouter, HTTPException, Path, Query

from ..dependencies import ServicesDep
from ..schemas import (
    OUTPUT_ID_PATTERN,
    EditDetectionRequest,
    EditHistory,
    EditRequest,
    EditRequirements,
    FaceDetection,
    OutputRecord,
    PoseDetection,
)
from ..services.edits import EditFailed, EditNotReady, UnknownEditSource
from ..services.generation import GenerationCancelledError, GenerationFailed

router = APIRouter(prefix="/api/edits", tags=["edits"])

_UNKNOWN = {404: {"description": "Unknown output"}}
_NOT_READY = {409: {"description": "A model it needs is not on disk, or the picture cannot be read"}}


@router.post(
    "",
    response_model=OutputRecord,
    responses={**_UNKNOWN, 409: {"description": "A model it needs is missing; the edit failed or was cancelled"}},
)
def create_edit(request: EditRequest, services: ServicesDep) -> OutputRecord:
    """Edit an output and save the result as a new output (its `edit` links to the source). Blocks until done; the
    progress streams as the generation task on /ws/tasks."""
    try:
        return services.edits.create(request)
    except UnknownEditSource as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (EditNotReady, EditFailed, GenerationFailed, GenerationCancelledError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/requirements", response_model=EditRequirements)
def edit_requirements(
    services: ServicesDep,
    model_path: Annotated[str, Query(description="Model (ModelSpec.path) the edits would run with.")],
) -> EditRequirements:
    """What every operation uses with this model (ControlNet, IP-Adapter, annotators) and whether it is on disk."""
    return services.edits.requirements(model_path)


@router.post("/detect-pose", response_model=PoseDetection, responses={**_UNKNOWN, **_NOT_READY})
def detect_pose(request: EditDetectionRequest, services: ServicesDep) -> PoseDetection:
    """The OpenPose body pose of every person of the output's picture (DWPose, on the CPU)."""
    return _detection(lambda: services.edits.detect_pose(request.output_id))


@router.post("/detect-faces", response_model=FaceDetection, responses={**_UNKNOWN, **_NOT_READY})
def detect_faces(request: EditDetectionRequest, services: ServicesDep) -> FaceDetection:
    """The faces of the output's picture (the anime face detector, on the CPU), best first."""
    return _detection(lambda: services.edits.detect_faces(request.output_id))


_Detection = TypeVar("_Detection")


def _detection(detect: Callable[[], _Detection]) -> _Detection:
    """A detection's errors as HTTP: 404 for an unknown output, 409 when the annotator is missing or failed."""
    try:
        return detect()
    except UnknownEditSource as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (EditNotReady, EditFailed) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/history/{output_id}", response_model=EditHistory, responses=_UNKNOWN)
def edit_history(
    output_id: Annotated[str, Path(pattern=OUTPUT_ID_PATTERN)], services: ServicesDep
) -> EditHistory:
    """The edit chain of an output: its root and every edit made from it, in creation order."""
    try:
        return services.edits.history(output_id)
    except UnknownEditSource as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
