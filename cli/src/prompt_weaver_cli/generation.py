"""The GenerateRequest of `pwl generate`: what the app's Create flow sends for the same inputs.

The app builds its requests in the frontend (THE prompt builder, frontend/src/domain/generationRequest.ts); pwl has one
prompt and at most one character, so it applies the same rules to them, kept the same way:
- library ids (frontend/src/domain/library.ts addModelPath / addLoraPaths): a checkpoint's id is the key of its file
  name, a LoRA's the key of its file name without extension (to_key = toKey of src/domain/text.ts), made unique in the
  request ('-2', '-3'): the runtime keeps a loaded model and its LoRAs by these ids, so pwl and the app share them;
- the character (src/domain/characters.ts, rules 1, 4, 5, 6 and 7): its identity tags, then its outfit tags, are the
  locked selections of the pinned 'Character' and 'Character outfit' categories, before the prompt (the locked
  selection of a 'Prompt' category); its negative tags are appended to the negative prompt, except those already in
  it (tag identity: normalize_tag_id); its LoRAs come first with their weights (a LoRA also given with --lora keeps
  the character's weight; one missing from the LoRA folder is skipped with a warning); its locked seed replaces the
  seed; the request names it (character_id) and the backend applies its reference images through the IP-Adapter;
- the prompt is the selections joined with ', ' (promptOfSelections).

Models and LoRAs are named like the runtime resolves inline <lora:name> tags: by file name without extension
(case-insensitive), or by their name in the folder ('sdxl/ponyRealism_V22.safetensors', with or without extension),
or by path.
"""

from __future__ import annotations

import os
import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from .errors import OperationFailed, UsageError
from .shared import (
    GENERATION_DEFAULTS,
    LORA_WEIGHT_DEFAULTS,
    Character,
    GenerateRequest,
    GenerationLoRA,
    GenerationSelection,
    LocalModelFile,
    ModelKind,
    ModelSpec,
)

CHARACTER_CATEGORY_NAME = "Character"
CHARACTER_OUTFIT_CATEGORY_NAME = "Character outfit"
PROMPT_CATEGORY_NAME = "Prompt"

_NON_KEY = re.compile(r"[^a-z0-9]+")
_NON_TAG_ID = re.compile(r"[^a-zA-Z0-9]+")


# ---------------------------------------------------------------------------
# Text rules (src/domain/text.ts)
# ---------------------------------------------------------------------------


def to_key(text: str) -> str:
    """toKey: NFKD, diacritics removed, lower-case, runs of non [a-z0-9] -> '-', trimmed; 'id' when empty."""
    normalized = "".join(char for char in unicodedata.normalize("NFKD", text) if not unicodedata.combining(char))
    return _NON_KEY.sub("-", normalized.strip().lower()).strip("-") or "id"


def unique_key(base: str, taken: set[str]) -> str:
    """uniqueKey: to_key(base), suffixed '-2', '-3', ... until it is not in `taken`."""
    initial = to_key(base)
    candidate, counter = initial, 2
    while candidate in taken:
        candidate, counter = f"{initial}-{counter}", counter + 1
    return candidate


def normalize_tag_id(tag: str) -> str:
    """normalizeTagId: runs of non-alphanumerics -> '_', trimmed, lower-case ('Long Hair' -> 'long_hair')."""
    return _NON_TAG_ID.sub("_", tag).strip("_").lower()


def split_tags(text: str) -> list[str]:
    """splitPromptTags: the comma-separated tags, trimmed, unique by tag id, in order."""
    seen: set[str] = set()
    tags: list[str] = []
    for raw in text.split(","):
        tag = raw.strip()
        tag_id = normalize_tag_id(tag)
        if tag and tag_id and tag_id not in seen:
            seen.add(tag_id)
            tags.append(tag)
    return tags


def join_tags(tags: Iterable[str]) -> str:
    """joinPromptTags: trimmed, empty ones dropped, joined with ', '."""
    return ", ".join(tag.strip() for tag in tags if tag.strip())


def append_negative_tags(negative_prompt: str, tags: Sequence[str]) -> str:
    """appendNegativeTags: `negative_prompt` followed by the tags it does not contain yet."""
    present = {normalize_tag_id(tag) for tag in split_tags(negative_prompt)}
    added: list[str] = []
    for tag in tags:
        tag_id = normalize_tag_id(tag)
        if tag_id and tag_id not in present:
            present.add(tag_id)
            added.append(tag)
    return join_tags([negative_prompt, *added]) if added else negative_prompt


# ---------------------------------------------------------------------------
# Models and LoRAs by name
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class LoraArgument:
    """--lora NAME[:WEIGHT]."""

    name: str
    weight: float


def parse_lora(text: str) -> LoraArgument:
    """NAME:WEIGHT (the weight after the last ':'; without one, or when it is not a number, the whole text is the name
    at the default weight: 'D:\\loras\\a.safetensors' works). Raises UsageError for a weight out of range."""
    name, separator, tail = text.rpartition(":")
    try:
        weight = float(tail) if separator else None
    except ValueError:
        weight = None
    if weight is None:
        name, weight = text, LORA_WEIGHT_DEFAULTS.weight
    if not name.strip():
        raise UsageError(f"--lora {text!r}: a LoRA name is needed.")
    if not LORA_WEIGHT_DEFAULTS.min <= weight <= LORA_WEIGHT_DEFAULTS.max:
        raise UsageError(
            f"--lora {text!r}: the weight must be between {LORA_WEIGHT_DEFAULTS.min:g} and {LORA_WEIGHT_DEFAULTS.max:g}."
        )
    return LoraArgument(name=name.strip(), weight=weight)


def _names_of(model: LocalModelFile) -> set[str]:
    """The names a model file answers to (case-insensitive): its name in the folder and its file name, each with and
    without extension."""
    name = PurePosixPath(model.name)
    return {str(name).casefold(), str(name.with_suffix("")).casefold(), name.name.casefold(), name.stem.casefold()}


def resolve_model_file(spec: str, models: Sequence[LocalModelFile], kind: ModelKind) -> LocalModelFile:
    """The model file of `kind` named `spec` (see the module docstring), else the file at path `spec`. Raises
    OperationFailed for an unknown or ambiguous name."""
    wanted = spec.strip().replace("\\", "/").casefold()
    candidates = [model for model in models if model.kind == kind and wanted in _names_of(model)]
    if len(candidates) > 1:
        exact = [model for model in candidates if model.name.casefold() == wanted]
        if len(exact) != 1:
            names = ", ".join(model.name for model in candidates)
            raise OperationFailed(f"{spec!r} names several {kind} files ({names}): give its name in the folder.")
        candidates = exact
    if candidates:
        return candidates[0]
    path = Path(spec).expanduser()
    if path.is_file():
        resolved = path.resolve()
        return next(
            (model for model in models if model.kind == kind and _same_path(model.path, resolved)),
            LocalModelFile(kind=kind, name=resolved.name, path=str(resolved), architecture=None),
        )
    raise OperationFailed(f"No {kind} named {spec!r}: see `pwl models list --kind {kind}`.")


def _same_path(left: str | Path, right: str | Path) -> bool:
    return os.path.normcase(os.path.abspath(left)) == os.path.normcase(os.path.abspath(right))


def lora_id(model: LocalModelFile) -> str:
    """The library id of a LoRA file (addLoraPaths: the key of its file name without extension)."""
    return to_key(PurePosixPath(model.name).stem)


# ---------------------------------------------------------------------------
# The request
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class GenerationInputs:
    """What `pwl generate` was given (models and LoRAs resolved; sizes etc. default to GenerationDefaults)."""

    prompt: str
    negative_prompt: str
    model: LocalModelFile
    loras: Sequence[tuple[LocalModelFile, float]]
    character: Character | None
    width: int = GENERATION_DEFAULTS.width
    height: int = GENERATION_DEFAULTS.height
    steps: int = GENERATION_DEFAULTS.steps
    guidance_scale: float = GENERATION_DEFAULTS.guidance_scale
    seed: int | None = None


@dataclass(frozen=True)
class BuiltRequest:
    request: GenerateRequest
    lora_names: dict[str, str]
    """Request LoRA id -> its name in the LoRA folder."""
    skipped_lora_ids: list[str]
    """Character LoRAs (library ids) without a file in the LoRA folder (not applied)."""


def build_request(inputs: GenerationInputs, lora_files: Sequence[LocalModelFile]) -> BuiltRequest:
    """THE request of pwl (see the module docstring). `lora_files`: the LoRA folder (the character's LoRAs are found
    there by library id)."""
    character = inputs.character
    selections = [
        GenerationSelection(category_name=name, prompt_text=text, locked=True)
        for name, text in (
            (CHARACTER_CATEGORY_NAME, join_tags(character.identity_tags) if character else ""),
            (CHARACTER_OUTFIT_CATEGORY_NAME, join_tags(character.outfit_tags) if character else ""),
            (PROMPT_CATEGORY_NAME, inputs.prompt.strip()),
        )
        if text
    ]

    by_id = {lora_id(model): model for model in lora_files}
    weighted: list[tuple[LocalModelFile, float]] = []
    skipped: list[str] = []
    for lora in character.loras if character else []:
        found = by_id.get(lora.id)
        if found is None:
            skipped.append(lora.id)
        else:
            weighted.append((found, lora.weight))
    weighted.extend(inputs.loras)

    loras: list[GenerationLoRA] = []
    names: dict[str, str] = {}
    for model, weight in weighted:
        if any(_same_path(model.path, known.path) for known in loras):
            continue  # the first one wins: the character's weight over --lora
        identifier = unique_key(PurePosixPath(model.name).stem, set(names))
        names[identifier] = model.name
        loras.append(
            GenerationLoRA(id=identifier, name=Path(model.path).name, path=model.path, weight=weight)
        )

    locked_seed = character.seed if character is not None and character.seed_locked else None
    request = GenerateRequest(
        model=ModelSpec(id=to_key(Path(inputs.model.path).name), name=Path(inputs.model.path).name, path=inputs.model.path),
        loras=loras,
        prompt=", ".join(selection.prompt_text for selection in selections),
        selections=selections,
        width=inputs.width,
        height=inputs.height,
        steps=inputs.steps,
        guidance_scale=inputs.guidance_scale,
        prompt_seed=None,
        seed=locked_seed if locked_seed is not None else inputs.seed,
        negative_prompt=append_negative_tags(inputs.negative_prompt, character.negative_tags)
        if character
        else inputs.negative_prompt,
        character_id=character.id if character else None,
    )
    return BuiltRequest(request=request, lora_names=names, skipped_lora_ids=skipped)
