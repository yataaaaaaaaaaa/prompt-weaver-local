"""The request of `pwl generate` (generation.py): the frontend's text and id rules, models and LoRAs by name, and the
character's precedence (frontend/src/domain/characters.ts rules 1, 4, 5, 6, 7) on the shared GenerateRequest."""

from __future__ import annotations

from pathlib import Path

import pytest

from fake_backend import NOW, model_file
from prompt_weaver_cli.errors import OperationFailed
from prompt_weaver_cli.generation import (
    GenerationInputs,
    append_negative_tags,
    build_request,
    normalize_tag_id,
    resolve_model_file,
    split_tags,
    to_key,
    unique_key,
)
from prompt_weaver_cli.shared import Character, LocalModelFile

ROOT = Path("D:/models")
WAI = model_file("checkpoint", "waiIllustrious_v100.safetensors", ROOT, "sdxl")
PONY = model_file("checkpoint", "sdxl/ponyRealism_V22.safetensors", ROOT, "sdxl")
FLAT = model_file("lora", "illustrious/Flat_colors_-_NikaStyle.safetensors", ROOT)
OUTFIT = model_file("lora", "styles/rosa-outfit.safetensors", ROOT)
OTHER_OUTFIT = model_file("lora", "old/rosa-outfit.safetensors", ROOT)
MODELS = [WAI, PONY, FLAT, OUTFIT]


def character(**fields: object) -> Character:
    return Character.model_validate(
        {
            "id": "chr-0123456789ab",
            "key": "il:look:pri-rosa",
            "name": "Rosa",
            "identity_tags": ["1girl", "silver hair", "red eyes"],
            "outfit_tags": ["prison uniform"],
            "negative_tags": ["short hair", "Lowres"],
            "created_at": NOW,
            "updated_at": NOW,
            **fields,
        }
    )


def inputs(**fields: object) -> GenerationInputs:
    values: dict[str, object] = {"prompt": "smile, upper body", "negative_prompt": "", "model": WAI, "loras": [], "character": None}
    return GenerationInputs(**{**values, **fields})  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# Text rules (the same results as src/domain/text.ts)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("JANKUV5NSFWTrainedNoobai_v50.safetensors", "jankuv5nsfwtrainednoobai-v50-safetensors"),
        ("Flat_colors_-_NikaStyle", "flat-colors-nikastyle"),
        ("Café Crème", "cafe-creme"),
        ("  ", "id"),
    ],
)
def test_to_key(text: str, key: str) -> None:
    assert to_key(text) == key


def test_unique_key_and_tags() -> None:
    assert unique_key("Rosa outfit", {"rosa-outfit", "rosa-outfit-2"}) == "rosa-outfit-3"
    assert normalize_tag_id(" Long  Hair! ") == "long_hair"
    assert split_tags(" 1girl, silver hair,, Silver_Hair , red eyes ") == ["1girl", "silver hair", "red eyes"]
    assert append_negative_tags("lowres, bad hands", ["Low Res", "lowres", "short hair"]) == "lowres, bad hands, Low Res, short hair"
    assert append_negative_tags("lowres", ["LOWRES"]) == "lowres"
    assert append_negative_tags("", ["short hair"]) == "short hair"


# ---------------------------------------------------------------------------
# Models and LoRAs by name
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "spec",
    ["waiIllustrious_v100", "WAIILLUSTRIOUS_V100.safetensors", "waiIllustrious_v100.safetensors"],
)
def test_a_checkpoint_by_name(spec: str) -> None:
    assert resolve_model_file(spec, MODELS, "checkpoint") == WAI


@pytest.mark.parametrize("spec", ["ponyRealism_V22", "sdxl/ponyRealism_V22", "sdxl\\ponyRealism_V22.safetensors"])
def test_a_checkpoint_in_a_sub_folder(spec: str) -> None:
    assert resolve_model_file(spec, MODELS, "checkpoint") == PONY


def test_a_lora_by_stem_and_not_another_kind() -> None:
    assert resolve_model_file("flat_colors_-_nikastyle", MODELS, "lora") == FLAT
    with pytest.raises(OperationFailed, match="No checkpoint named"):
        resolve_model_file("Flat_colors_-_NikaStyle", MODELS, "checkpoint")


def test_an_ambiguous_name_needs_its_folder() -> None:
    models = [*MODELS, OTHER_OUTFIT]
    with pytest.raises(OperationFailed, match="several lora files"):
        resolve_model_file("rosa-outfit", models, "lora")
    assert resolve_model_file("old/rosa-outfit.safetensors", models, "lora") == OTHER_OUTFIT


def test_a_file_outside_the_model_folders_by_path(tmp_path: Path) -> None:
    file = tmp_path / "mine.safetensors"
    file.write_bytes(b"x")

    found = resolve_model_file(str(file), MODELS, "checkpoint")

    assert (found.name, found.path, found.kind) == ("mine.safetensors", str(file.resolve()), "checkpoint")


# ---------------------------------------------------------------------------
# The request
# ---------------------------------------------------------------------------


def test_a_request_without_character_is_the_prompt_as_one_locked_selection() -> None:
    built = build_request(inputs(loras=[(FLAT, 0.6)], seed=7, width=832, height=1216, steps=20, guidance_scale=5.5), [FLAT])
    request = built.request

    assert request.prompt == "smile, upper body"
    assert [(item.category_name, item.prompt_text, item.locked) for item in request.selections] == [
        ("Prompt", "smile, upper body", True)
    ]
    # Library ids as the app gives them (addModelPath / addLoraPaths): the runtime keeps the model and LoRAs by id.
    assert (request.model.id, request.model.name, request.model.path) == (
        "waiillustrious-v100-safetensors",
        "waiIllustrious_v100.safetensors",
        WAI.path,
    )
    assert [(lora.id, lora.name, lora.path, lora.weight) for lora in request.loras] == [
        ("flat-colors-nikastyle", "Flat_colors_-_NikaStyle.safetensors", FLAT.path, 0.6)
    ]
    assert built.lora_names == {"flat-colors-nikastyle": FLAT.name}
    assert (request.width, request.height, request.steps, request.guidance_scale, request.seed) == (832, 1216, 20, 5.5, 7)
    assert (request.prompt_seed, request.character_id, request.story, request.negative_prompt) == (None, None, None, "")


def test_the_character_takes_part_like_in_the_app() -> None:
    rosa = character(loras=[{"id": "rosa-outfit", "weight": 0.8}, {"id": "gone-lora", "weight": 1}], seed=99, seed_locked=True)

    built = build_request(
        inputs(character=rosa, negative_prompt="lowres, bad hands", loras=[(OUTFIT, 0.3), (FLAT, 0.6)], seed=5),
        [FLAT, OUTFIT],
    )
    request = built.request

    # 1. identity, then outfit, pinned and locked before the prompt
    assert [(item.category_name, item.prompt_text, item.locked) for item in request.selections] == [
        ("Character", "1girl, silver hair, red eyes", True),
        ("Character outfit", "prison uniform", True),
        ("Prompt", "smile, upper body", True),
    ]
    assert request.prompt == "1girl, silver hair, red eyes, prison uniform, smile, upper body"
    # 4. negative tags appended, except those already there
    assert request.negative_prompt == "lowres, bad hands, short hair"
    # 5. the character's LoRAs first with its weight (also given with --lora: the character's weight), missing skipped
    assert [(lora.id, lora.weight) for lora in request.loras] == [("rosa-outfit", 0.8), ("flat-colors-nikastyle", 0.6)]
    assert built.skipped_lora_ids == ["gone-lora"]
    # 6. the locked seed replaces the seed; 7. the request names the character (the backend applies its references)
    assert (request.seed, request.character_id) == (99, rosa.id)


def test_an_unlocked_character_seed_and_empty_outfit_change_nothing() -> None:
    request = build_request(inputs(character=character(outfit_tags=[], seed=99), seed=5), []).request

    assert [item.category_name for item in request.selections] == ["Character", "Prompt"]
    assert request.seed == 5


def test_two_loras_with_one_stem_get_unique_ids() -> None:
    request = build_request(inputs(loras=[(OUTFIT, 1.0), (OTHER_OUTFIT, 0.5), (OUTFIT, 0.2)]), []).request

    assert [(lora.id, lora.path, lora.weight) for lora in request.loras] == [
        ("rosa-outfit", OUTFIT.path, 1.0),
        ("rosa-outfit-2", OTHER_OUTFIT.path, 0.5),
    ]


def test_the_request_is_the_shared_schema() -> None:
    request = build_request(inputs(), []).request
    # What POST /api/generate validates: the same model, so a valid request here is a valid request there.
    assert type(request).__module__ == "app.schemas"
    assert LocalModelFile.__module__ == "app.schemas"
