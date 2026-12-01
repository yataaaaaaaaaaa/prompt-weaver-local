"""The commands against the fake backend: their JSON answers, the files `generate` writes, the idempotent upsert and the
error mapping (3 server unavailable, 4 operation failed, 5 timeout)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from conftest import Pwl
from fake_backend import PICTURE, FakeBackend, model_file
from prompt_weaver_cli.shared import REFERENCE_DEFAULTS


def picture_file(folder: Path, name: str) -> Path:
    path = folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(PICTURE)
    return path


# ---------------------------------------------------------------------------
# models, characters
# ---------------------------------------------------------------------------


def test_models_list(pwl: Pwl, fake: FakeBackend) -> None:
    every = pwl("models", "list")
    assert every.code == 0
    assert every.answer["models"][0] == {
        "kind": "checkpoint",
        "name": "waiIllustrious_v100.safetensors",
        "path": fake.models[0].path,
        "architecture": "sdxl",
    }
    assert len(every.answer["models"]) == len(fake.models)
    loras = pwl("models", "list", "--kind", "lora").answer["models"]
    assert [model["name"] for model in loras] == [
        "illustrious/Flat_colors_-_NikaStyle.safetensors",
        "styles/rosa-outfit.safetensors",
    ]


def test_non_ascii_names_are_escaped_json(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    fake.models.append(model_file("lora", "風/Ōkami_スタイル.safetensors", tmp_path))

    outcome = pwl("models", "list", "--kind", "lora")

    assert outcome.stdout.splitlines()[-1].isascii()
    assert outcome.answer["models"][-1]["name"] == "風/Ōkami_スタイル.safetensors"


def test_upsert_creates_then_is_idempotent(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    first = picture_file(tmp_path, "portraits/rosa-1.png")
    arguments = ["characters", "upsert", "--key", "il:look:pri-rosa", "--name", "Rosa", "--tags", "1girl, silver hair, 1girl"]

    created = pwl(*arguments, "--negative-tags", "short hair", "--reference", str(first))

    assert created.code == 0, created.stderr
    rosa_id = created.answer["id"]
    assert created.answer == {
        "id": rosa_id,
        "key": "il:look:pri-rosa",
        "name": "Rosa",
        "reference_count": 1,
        "created": True,
        "references_added": 1,
        "references_skipped": [],
    }
    (rosa,) = fake.characters
    assert (rosa.identity_tags, rosa.negative_tags) == (["1girl", "silver hair"], ["short hair"])
    assert rosa.reference_images[0].source.model_dump() == {"kind": "file", "path": str(first.resolve())}

    sent = len(fake.requests)
    again = pwl(*arguments, "--negative-tags", "short hair", "--reference", str(first))
    assert again.answer == {
        **created.answer,
        "created": False,
        "references_added": 0,
        "references_skipped": [{"path": str(first.resolve()), "reason": "already_added"}],
    }
    assert [request for request in fake.requests[sent:] if request[0] != "GET"] == []  # nothing changed

    listed = pwl("characters", "list")
    assert listed.answer == {"characters": [{"id": rosa_id, "key": "il:look:pri-rosa", "name": "Rosa", "reference_count": 1}]}


def test_upsert_updates_the_fields_given_and_adds_references_up_to_the_limit(
    pwl: Pwl, fake: FakeBackend, tmp_path: Path
) -> None:
    pictures = [picture_file(tmp_path, f"rosa-{index}.png") for index in range(REFERENCE_DEFAULTS.max_images + 2)]
    pwl("characters", "upsert", "--key", "k", "--name", "Rosa", "--tags", "1girl", "--reference", str(pictures[0]))
    fake.characters[0] = fake.characters[0].model_copy(update={"outfit_tags": ["coat"], "reference_strength": 0.4})

    outcome = pwl(
        "characters", "upsert", "--key", "k", "--name", "Rosa B.", *[part for path in pictures for part in ("--reference", str(path))]
    )

    assert outcome.code == 0, outcome.stderr
    assert (outcome.answer["created"], outcome.answer["references_added"], outcome.answer["reference_count"]) == (False, 3, 4)
    assert [item["reason"] for item in outcome.answer["references_skipped"]] == ["already_added", "limit_reached", "limit_reached"]
    assert "has 4 reference images" in outcome.stderr
    (rosa,) = fake.characters
    # The name changed; tags not given and the fields pwl never sets are kept.
    assert (rosa.name, rosa.identity_tags, rosa.outfit_tags, rosa.reference_strength) == ("Rosa B.", ["1girl"], ["coat"], 0.4)


def test_a_new_character_takes_the_first_four_references(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    pictures = [picture_file(tmp_path, f"p{index}.png") for index in range(5)]

    outcome = pwl("characters", "upsert", "--key", "k", "--name", "A", *[part for path in pictures for part in ("--reference", str(path))])

    assert (outcome.answer["created"], outcome.answer["reference_count"]) == (True, 4)
    assert outcome.answer["references_skipped"] == [{"path": str(pictures[4].resolve()), "reason": "limit_reached"}]


# ---------------------------------------------------------------------------
# generate
# ---------------------------------------------------------------------------


def test_generate_writes_the_picture_and_the_sidecar(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    out = tmp_path / "cache" / "portraits" / "rosa.png"
    sidecar = tmp_path / "cache" / "portraits" / "rosa.json"

    outcome = pwl(
        "generate", "--prompt", "1girl, smile", "--negative", "lowres", "--model", "waiIllustrious_v100",
        "--lora", "Flat_colors_-_NikaStyle:0.6", "--width", "832", "--height", "1216", "--steps", "20", "--cfg", "5",
        "--seed", "42", "--out", str(out), "--metadata", str(sidecar),
    )  # fmt: skip

    assert outcome.code == 0, outcome.stderr
    answer = outcome.answer
    assert answer == {
        "status": "ok",
        "out": str(out.resolve()),
        "output_id": "0000000001",
        "seed": 42,
        "model": "waiIllustrious_v100.safetensors",
        "loras": [{"name": "illustrious/Flat_colors_-_NikaStyle.safetensors", "weight": 0.6}],
        "character": None,
        "width": 832,
        "height": 1216,
        "background_removed": False,
        "metadata": str(sidecar.resolve()),
        "elapsed_s": answer["elapsed_s"],
    }
    assert out.read_bytes() == PICTURE
    assert sorted(path.name for path in out.parent.iterdir()) == ["rosa.json", "rosa.png"]  # no temporary file left
    (request,) = fake.generated
    assert (request.prompt, request.negative_prompt, request.seed, request.steps, request.guidance_scale) == (
        "1girl, smile", "lowres", 42, 20, 5.0
    )  # fmt: skip
    metadata = json.loads(sidecar.read_text(encoding="utf-8"))
    assert metadata["result"] == answer
    assert metadata["request"] == request.model_dump(mode="json")
    assert metadata["output"]["output_id"] == "0000000001"
    assert metadata["pwl"]["server"] == "http://127.0.0.1:8000"


def test_generate_with_a_character(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    reference = picture_file(tmp_path, "rosa.png")
    pwl("characters", "upsert", "--key", "il:look:pri-rosa", "--name", "Rosa", "--tags", "1girl, silver hair",
        "--negative-tags", "short hair", "--reference", str(reference))  # fmt: skip

    outcome = pwl(
        "generate", "--prompt", "smile", "--negative", "lowres", "--model", "sdxl/ponyRealism_V22", "--character",
        "il:look:pri-rosa", "--reference-strength", "0.45", "--remove-background", "--out", str(tmp_path / "a.png"),
    )  # fmt: skip

    assert outcome.code == 0, outcome.stderr
    rosa = fake.characters[0]
    assert outcome.answer["character"] == {
        "id": rosa.id,
        "key": "il:look:pri-rosa",
        "name": "Rosa",
        "reference_applied": True,
        "reference_reason": None,
    }
    assert outcome.answer["background_removed"] is False
    assert "No background removal model" in outcome.stderr
    assert rosa.reference_strength == 0.45  # saved on the character, like the app's slider
    (request,) = fake.generated
    assert (request.prompt, request.negative_prompt, request.character_id) == ("1girl, silver hair, smile", "lowres, short hair", rosa.id)


def test_generate_by_character_id_and_unknown_names(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    pwl("characters", "upsert", "--key", "k", "--name", "Rosa")
    out = str(tmp_path / "a.png")

    by_id = pwl("generate", "--prompt", "x", "--model", "waiIllustrious_v100", "--character", fake.characters[0].id, "--out", out)
    assert by_id.code == 0, by_id.stderr
    assert by_id.answer["character"]["reference_applied"] is False
    assert "were not applied: The character has no reference images." in by_id.stderr

    for argv, message in [
        (["--model", "nope"], "No checkpoint named 'nope'"),
        (["--model", "waiIllustrious_v100", "--lora", "nope:0.5"], "No lora named 'nope'"),
        (["--model", "waiIllustrious_v100", "--character", "il:look:unknown"], "No character has the key"),
    ]:
        outcome = pwl("generate", "--prompt", "x", "--out", out, *argv)
        assert (outcome.code, outcome.answer["error"]) == (4, "failed")
        assert message in outcome.answer["message"]
    assert len(fake.generated) == 1


def test_a_failed_generation_is_4_and_writes_nothing(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    fake.generate_error = "CUDA out of memory."
    out = tmp_path / "a.png"

    outcome = pwl("generate", "--prompt", "x", "--model", "waiIllustrious_v100", "--out", str(out))

    assert outcome.code == 4
    assert outcome.answer == {
        "status": "error",
        "error": "failed",
        "message": "POST /api/generate: HTTP 409: CUDA out of memory.",
    }
    assert not out.exists()


def test_a_generation_past_the_timeout_is_cancelled_and_5(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    fake.generate_times_out = True

    outcome = pwl("generate", "--prompt", "x", "--model", "waiIllustrious_v100", "--timeout", "3", "--out", str(tmp_path / "a.png"))

    assert (outcome.code, outcome.answer["error"]) == (5, "timeout")
    assert "within 3 s" in outcome.answer["message"]
    assert fake.cancelled == 1


@pytest.mark.parametrize(
    "argv",
    [
        ["models", "list"],
        ["characters", "list"],
        ["characters", "upsert", "--key", "k", "--name", "A"],
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png"],
    ],
)
def test_without_a_server_the_commands_exit_3(pwl: Pwl, fake: FakeBackend, argv: list[str]) -> None:
    fake.up = False

    outcome = pwl(*argv)

    assert (outcome.code, outcome.answer["status"], outcome.answer["error"]) == (3, "error", "server_unavailable")
    assert "pwl server start" in outcome.answer["message"]


def test_server_status_without_a_server(pwl: Pwl, fake: FakeBackend, data_dir: Path) -> None:
    fake.up = False

    outcome = pwl("server", "status", "--port", "18999")

    assert outcome.code == 0
    assert outcome.answer == {"running": False, "url": "http://127.0.0.1:18999", "pid": None, "data_dir": str(data_dir)}
    assert pwl("server", "stop", "--port", "18999").answer == {"status": "not_running", "url": "http://127.0.0.1:18999"}


def test_a_server_of_another_data_dir_is_refused(pwl: Pwl, fake: FakeBackend, tmp_path: Path) -> None:
    fake.data_dir = tmp_path / "someone-else"

    started = pwl("server", "start", "--port", "18999")
    assert (started.code, started.answer["error"]) == (4, "failed")
    assert "another data dir" in started.answer["message"]

    stopped = pwl("server", "stop", "--port", "18999")
    assert (stopped.code, stopped.answer["error"]) == (4, "failed")
    assert "not started by `pwl server start`" in stopped.answer["message"]


def test_a_server_of_this_data_dir_started_elsewhere_is_already_running(pwl: Pwl, fake: FakeBackend, data_dir: Path) -> None:
    outcome = pwl("server", "start", "--port", "18999")

    assert outcome.code == 0
    assert outcome.answer == {
        "status": "already_running",
        "url": "http://127.0.0.1:18999",
        "pid": None,
        "data_dir": str(data_dir),
        "log": str(data_dir / "server" / "server.log"),
    }
