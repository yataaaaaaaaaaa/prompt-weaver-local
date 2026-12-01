"""A fake Prompt Weaver backend over httpx.MockTransport: the routes pwl calls, each request body validated with the
backend's own schemas (app.schemas, the shared truth) and each answer built from them, so a request the real backend
would refuse fails here too. It records what it was sent."""

from __future__ import annotations

import itertools
import json
import re
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from prompt_weaver_cli.client import BackendClient
from prompt_weaver_cli.shared import (
    REFERENCE_DEFAULTS,
    Character,
    CharacterCollection,
    CharacterCreateRequest,
    CharacterDraft,
    GenerateRequest,
    LocalModelFile,
    LocalModelIndex,
    OutputRecord,
)
from app.schemas import (  # tests only: the shapes of the answers pwl reads but never builds
    AppState,
    BootstrapResponse,
    CharacterImage,
    CharacterImageRequest,
    LibraryState,
    OutputCharacter,
    OutputReference,
)

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
# pwl copies the output's bytes as they are (it never decodes a picture).
PICTURE = b"\x89PNG\r\n\x1a\n" + b"a generated picture"


def model_file(kind: str, name: str, root: Path, architecture: str | None = None) -> LocalModelFile:
    return LocalModelFile.model_validate(
        {"kind": kind, "name": name, "path": str(root / kind / Path(name)), "architecture": architecture}
    )


class FakeBackend:
    def __init__(self, data_dir: Path, models_root: Path) -> None:
        self.data_dir = data_dir
        self.up = True
        self.models: list[LocalModelFile] = [
            model_file("checkpoint", "waiIllustrious_v100.safetensors", models_root, "sdxl"),
            model_file("checkpoint", "sdxl/ponyRealism_V22.safetensors", models_root, "sdxl"),
            model_file("lora", "illustrious/Flat_colors_-_NikaStyle.safetensors", models_root),
            model_file("lora", "styles/rosa-outfit.safetensors", models_root),
            model_file("embedding", "lazyneg.safetensors", models_root),
        ]
        self.characters: list[Character] = []
        self.generated: list[GenerateRequest] = []
        self.requests: list[tuple[str, str]] = []
        self.cancelled = 0
        self.generate_error: str | None = None
        self.generate_times_out = False
        self.picture = PICTURE
        self._ids = itertools.count(1)

    def clients(self, url: str) -> BackendClient:
        """The ClientFactory pwl uses (main.run(clients=...)): every request goes to this fake."""
        return BackendClient(url, transport=httpx.MockTransport(self._handle))

    # -- routes -------------------------------------------------------------------------------------------------------

    def _handle(self, request: httpx.Request) -> httpx.Response:
        if not self.up:
            raise httpx.ConnectError("connection refused", request=request)
        path = request.url.path
        self.requests.append((request.method, path))
        for method, pattern, handler in self._routes():
            match = re.fullmatch(pattern, path)
            if match and request.method == method:
                return handler(request, *match.groups())
        return httpx.Response(404, json={"detail": "Not Found"})

    def _routes(self) -> list[tuple[str, str, Callable[..., httpx.Response]]]:
        return [
            ("GET", "/api/health", lambda _request: httpx.Response(200, json={"status": "ok"})),
            ("GET", "/api/bootstrap", self._bootstrap),
            ("GET", "/api/models/local", self._local_models),
            ("GET", "/api/characters", lambda _request: self._answer(self._collection())),
            ("POST", "/api/characters", self._create_character),
            ("PUT", r"/api/characters/(chr-[0-9a-f]{12})", self._update_character),
            ("POST", r"/api/characters/(chr-[0-9a-f]{12})/reference-images", self._add_reference),
            ("POST", "/api/generate", self._generate),
            ("POST", "/api/generate/cancel", self._cancel),
            ("GET", r"/api/outputs/(\d{10})/image", lambda _request, _id: httpx.Response(200, content=self.picture)),
        ]

    @staticmethod
    def _answer(model: Any) -> httpx.Response:
        return httpx.Response(200, json=model.model_dump(mode="json"))

    def _bootstrap(self, _request: httpx.Request) -> httpx.Response:
        return self._answer(
            BootstrapResponse(data_dir=str(self.data_dir), legacy_state=AppState(), legacy_library=LibraryState())
        )

    def _local_models(self, request: httpx.Request) -> httpx.Response:
        kind = request.url.params.get("kind")
        return self._answer(LocalModelIndex(models=[model for model in self.models if kind in (None, model.kind)]))

    def _collection(self) -> CharacterCollection:
        return CharacterCollection(items=self.characters, active_id=None)

    def _find(self, character_id: str) -> Character:
        return next(character for character in self.characters if character.id == character_id)

    def _image(self, source: dict[str, Any]) -> CharacterImage | httpx.Response:
        if source["kind"] == "file" and not Path(source["path"]).is_file():
            return httpx.Response(404, json={"detail": f"{source['path']} does not exist."})
        return CharacterImage(id=f"img-{next(self._ids):012x}", width=8, height=12, source=source, added_at=NOW)

    def _create_character(self, request: httpx.Request) -> httpx.Response:
        body = CharacterCreateRequest.model_validate_json(request.content)
        if any(character.key == body.key for character in self.characters if body.key is not None):
            return httpx.Response(409, json={"detail": f"Another character has the key {body.key!r}."})
        images = [self._image(source.model_dump(mode="json")) for source in body.reference_sources]
        if failed := next((image for image in images if isinstance(image, httpx.Response)), None):
            return failed
        fields = {name: getattr(body, name) for name in CharacterDraft.model_fields}
        character = Character(
            **fields,
            id=f"chr-{next(self._ids):012x}",
            key=body.key,
            reference_images=images,
            created_at=NOW,
            updated_at=NOW,
        )
        self.characters.append(character)
        return self._answer(character)

    def _replace(self, character: Character) -> httpx.Response:
        self.characters = [character if item.id == character.id else item for item in self.characters]
        return self._answer(character)

    def _update_character(self, request: httpx.Request, character_id: str) -> httpx.Response:
        draft = CharacterDraft.model_validate_json(request.content)
        return self._replace(self._find(character_id).model_copy(update=dict(draft)))

    def _add_reference(self, request: httpx.Request, character_id: str) -> httpx.Response:
        character = self._find(character_id)
        if len(character.reference_images) >= REFERENCE_DEFAULTS.max_images:
            return httpx.Response(409, json={"detail": f"{character.name} already has 4 reference images."})
        image = self._image(CharacterImageRequest.model_validate_json(request.content).source.model_dump(mode="json"))
        if isinstance(image, httpx.Response):
            return image
        return self._replace(character.model_copy(update={"reference_images": [*character.reference_images, image]}))

    def _generate(self, request: httpx.Request) -> httpx.Response:
        body = GenerateRequest.model_validate_json(request.content)
        self.generated.append(body)
        if self.generate_times_out:
            raise httpx.ReadTimeout("timed out", request=request)
        if self.generate_error is not None:
            return httpx.Response(409, json={"detail": self.generate_error})
        output_id = f"{len(self.generated):010d}"
        character = None
        if body.character_id is not None:
            found = self._find(body.character_id)
            character = OutputCharacter(
                id=found.id,
                name=found.name,
                reference=OutputReference(
                    applied=bool(found.reference_images),
                    variant_id="sdxl-face" if found.reference_images else None,
                    strength=found.reference_strength if found.reference_images else None,
                    image_ids=[image.id for image in found.reference_images],
                    reason=None if found.reference_images else "The character has no reference images.",
                ),
            )
        record = OutputRecord(
            output_id=output_id,
            image_path=str(self.data_dir / "output" / f"{output_id}.png"),
            metadata_path=str(self.data_dir / "output" / f"{output_id}.json"),
            generated_at=NOW,
            prompt=body.prompt,
            seed=body.seed if body.seed is not None else 424242,
            width=body.width,
            height=body.height,
            negative_prompt=body.negative_prompt,
            steps=body.steps,
            guidance_scale=body.guidance_scale,
            model_id=body.model.id,
            active_loras=[{"id": lora.id, "weight": lora.weight} for lora in body.loras],
            selections=body.selections,
            character=character,
        )
        return httpx.Response(200, content=json.dumps(record.model_dump(mode="json")).encode())

    def _cancel(self, _request: httpx.Request) -> httpx.Response:
        self.cancelled += 1
        return httpx.Response(200, json={"ok": True})
