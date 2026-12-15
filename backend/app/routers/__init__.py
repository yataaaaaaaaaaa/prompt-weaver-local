"""Router registry: create_app() includes every router listed in ROUTERS.

To add an API area, create app/routers/<area>.py exposing
`router = APIRouter(prefix="/api/<area>", tags=["<area>"])` and append it here.
"""

from __future__ import annotations

from fastapi import APIRouter

from . import (
    aux_models,
    bootstrap,
    characters,
    codex,
    downloads,
    edits,
    generation,
    health,
    images,
    ip_adapters,
    loras,
    model_installs,
    models,
    outputs,
    stores,
    stories,
    tasks,
)

ROUTERS: tuple[APIRouter, ...] = (
    health.router,
    bootstrap.router,
    outputs.router,
    generation.router,
    tasks.router,
    stores.router,
    models.router,
    loras.router,
    model_installs.router,
    downloads.router,
    images.router,
    characters.router,
    ip_adapters.router,
    aux_models.router,
    edits.router,
    stories.router,
    codex.router,
)
