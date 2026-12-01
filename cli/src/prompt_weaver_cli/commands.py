"""The commands that work through a running server: models list, characters list / upsert, generate. Each answers the
JSON object pwl prints (README "Command-line tool" lists their shapes)."""

from __future__ import annotations

import json
import os
import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .client import BackendClient
from .errors import OperationFailed, OperationTimeout, UsageError
from .files import write_atomic
from .generation import GenerationInputs, LoraArgument, build_request, resolve_model_file, split_tags
from .shared import (
    CHARACTER_ID_PATTERN,
    REFERENCE_DEFAULTS,
    Character,
    CharacterCreateRequest,
    CharacterDraft,
    ModelKind,
)

Log = Callable[[str], None]


# ---------------------------------------------------------------------------
# models list
# ---------------------------------------------------------------------------


def list_models(client: BackendClient, kind: ModelKind | None) -> dict[str, Any]:
    client.require_up()
    return {
        "models": [
            {"kind": model.kind, "name": model.name, "path": model.path, "architecture": model.architecture}
            for model in client.local_models(kind).models
        ]
    }


# ---------------------------------------------------------------------------
# characters
# ---------------------------------------------------------------------------


def list_characters(client: BackendClient) -> dict[str, Any]:
    client.require_up()
    return {"characters": [_character_summary(character) for character in client.characters().items]}


def _character_summary(character: Character) -> dict[str, Any]:
    return {
        "id": character.id,
        "key": character.key,
        "name": character.name,
        "reference_count": len(character.reference_images),
    }


def find_character(characters: Sequence[Character], reference: str) -> Character:
    """The character with this key, else with this id. Raises OperationFailed."""
    found = next((character for character in characters if character.key == reference), None)
    if found is None and re.fullmatch(CHARACTER_ID_PATTERN, reference):
        found = next((character for character in characters if character.id == reference), None)
    if found is None:
        raise OperationFailed(f"No character has the key {reference!r}: create it with `pwl characters upsert --key`.")
    return found


def _draft_of(character: Character, **changes: Any) -> CharacterDraft:
    """The character's editable fields (CharacterDraft) with `changes`."""
    fields = {name: getattr(character, name) for name in CharacterDraft.model_fields}
    return CharacterDraft(**{**fields, **changes})


def _reference_paths(files: Sequence[str]) -> list[str]:
    """Absolute paths of the --reference files, in order, once each. Raises UsageError for a missing file."""
    paths: list[str] = []
    for file in files:
        path = Path(file).expanduser()
        if not path.is_file():
            raise UsageError(f"--reference {file}: no such file.")
        absolute = str(path.resolve())
        if not any(_same_file(absolute, known) for known in paths):
            paths.append(absolute)
    return paths


def _same_file(left: str, right: str) -> bool:
    return os.path.normcase(left) == os.path.normcase(right)


def upsert_character(
    client: BackendClient,
    *,
    key: str,
    name: str,
    tags: str | None,
    negative_tags: str | None,
    references: Sequence[str],
    log: Log,
) -> dict[str, Any]:
    """Creates the character with `key`, or updates it: the name and the tags given replace its own (tags not given are
    kept), and each reference file it does not have yet (same path) is added while it has fewer than
    REFERENCE_DEFAULTS.max_images. Running it again with the same arguments changes nothing."""
    paths = _reference_paths(references)
    client.require_up()
    identity = split_tags(tags) if tags is not None else None
    negative = split_tags(negative_tags) if negative_tags is not None else None
    existing = next((character for character in client.characters().items if character.key == key), None)
    limit = REFERENCE_DEFAULTS.max_images

    if existing is None:
        kept = paths[:limit]
        character = client.create_character(
            CharacterCreateRequest(
                key=key,
                name=name,
                identity_tags=identity or [],
                negative_tags=negative or [],
                reference_sources=[{"kind": "file", "path": path} for path in kept],
            )
        )
        skipped = [{"path": path, "reason": "limit_reached"} for path in paths[limit:]]
        return _upsert_answer(character, created=True, added=len(kept), skipped=skipped, log=log)

    changes: dict[str, Any] = {"name": name}
    if identity is not None:
        changes["identity_tags"] = identity
    if negative is not None:
        changes["negative_tags"] = negative
    draft = _draft_of(existing, **changes)
    character = existing
    if draft != _draft_of(existing):
        character = client.update_character(existing.id, draft)

    added = 0
    skipped: list[dict[str, str]] = []
    known = [image.source.path for image in character.reference_images if image.source.kind == "file"]
    for path in paths:
        if any(_same_file(path, other) for other in known):
            skipped.append({"path": path, "reason": "already_added"})
        elif len(character.reference_images) >= limit:
            skipped.append({"path": path, "reason": "limit_reached"})
        else:
            character = client.add_reference_image(character.id, path)
            added += 1
    return _upsert_answer(character, created=False, added=added, skipped=skipped, log=log)


def _upsert_answer(
    character: Character, *, created: bool, added: int, skipped: list[dict[str, str]], log: Log
) -> dict[str, Any]:
    for item in skipped:
        if item["reason"] == "limit_reached":
            log(f"{item['path']} was not added: {character.name} has {REFERENCE_DEFAULTS.max_images} reference images.")
    return {
        **_character_summary(character),
        "created": created,
        "references_added": added,
        "references_skipped": skipped,
    }


# ---------------------------------------------------------------------------
# generate
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class GenerateArguments:
    prompt: str
    negative: str
    model: str
    loras: Sequence[LoraArgument]
    character: str | None
    reference_strength: float | None
    width: int
    height: int
    steps: int
    cfg: float
    seed: int | None
    remove_background: bool
    out: Path
    metadata: Path | None
    timeout_s: float


def generate(client: BackendClient, arguments: GenerateArguments, *, log: Log, version: str) -> dict[str, Any]:
    """Generates one picture through POST /api/generate (the app's generation path: the output is saved in the server's
    data dir too), writes it to --out and the sidecar to --metadata (both atomically)."""
    started = time.monotonic()
    deadline = started + arguments.timeout_s
    client.require_up()
    models = client.local_models().models
    model = resolve_model_file(arguments.model, models, "checkpoint")
    loras = [(resolve_model_file(lora.name, models, "lora"), lora.weight) for lora in arguments.loras]
    character = _character_for(client, arguments, log) if arguments.character else None

    built = build_request(
        GenerationInputs(
            prompt=arguments.prompt,
            negative_prompt=arguments.negative,
            model=model,
            loras=loras,
            character=character,
            width=arguments.width,
            height=arguments.height,
            steps=arguments.steps,
            guidance_scale=arguments.cfg,
            seed=arguments.seed,
        ),
        [file for file in models if file.kind == "lora"],
    )
    for lora_id in built.skipped_lora_ids:
        log(f"The LoRA {lora_id!r} of {character.name if character else 'the character'} is not in the LoRA folder: skipped.")
    if arguments.remove_background:
        log("No background removal model is available: the picture keeps its background (background_removed: false).")

    request = built.request
    log(f"Generating {request.width}x{request.height}, {request.steps} steps with {model.name} at {client.url}...")
    try:
        record = client.generate(request, timeout_s=max(1.0, deadline - time.monotonic()))
    except OperationTimeout:
        client.cancel_generation()
        raise OperationTimeout(f"The generation did not finish within {arguments.timeout_s:g} s: it was cancelled.") from None
    except KeyboardInterrupt:
        client.cancel_generation()
        raise
    write_atomic(arguments.out, client.output_image(record.output_id))

    reference = record.character.reference if record.character is not None else None
    if reference is not None and not reference.applied:
        log(f"The reference images were not applied: {reference.reason}")
    result: dict[str, Any] = {
        "status": "ok",
        "out": str(arguments.out),
        "output_id": record.output_id,
        "seed": record.seed,
        "model": model.name,
        "loras": [{"name": built.lora_names[lora.id], "weight": lora.weight} for lora in request.loras],
        "character": None
        if character is None
        else {
            "id": character.id,
            "key": character.key,
            "name": character.name,
            "reference_applied": bool(reference and reference.applied),
            "reference_reason": reference.reason if reference else None,
        },
        "width": record.width,
        "height": record.height,
        "background_removed": False,
        "metadata": str(arguments.metadata) if arguments.metadata else None,
        "elapsed_s": round(time.monotonic() - started, 2),
    }
    if arguments.metadata is not None:
        sidecar = {
            "pwl": {"version": version, "server": client.url},
            "result": result,
            "request": request.model_dump(mode="json"),
            "output": record.model_dump(mode="json"),
        }
        write_atomic(arguments.metadata, (json.dumps(sidecar, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
    return result


def _character_for(client: BackendClient, arguments: GenerateArguments, log: Log) -> Character:
    """The --character, with --reference-strength saved on it (the app's strength slider does the same)."""
    assert arguments.character is not None
    character = find_character(client.characters().items, arguments.character)
    strength = arguments.reference_strength
    if strength is not None and strength != character.reference_strength:
        character = client.update_character(character.id, _draft_of(character, reference_strength=strength))
        log(f"The reference strength of {character.name} is now {strength:g}.")
    return character
