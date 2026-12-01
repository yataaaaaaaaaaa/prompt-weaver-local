"""Argument parsing and usage errors: exit 2 with the JSON error answer, nothing sent to the server."""

from __future__ import annotations

from pathlib import Path

import pytest

from conftest import Pwl
from fake_backend import FakeBackend
from prompt_weaver_cli.errors import UsageError
from prompt_weaver_cli.generation import LoraArgument, parse_lora
from prompt_weaver_cli.main import DEFAULT_TIMEOUT_S, build_parser
from prompt_weaver_cli.shared import GENERATION_DEFAULTS, LORA_WEIGHT_DEFAULTS


def test_generate_defaults_come_from_the_shared_generation_defaults() -> None:
    args = build_parser().parse_args(["generate", "--prompt", "1girl", "--model", "wai", "--out", "a.png"])

    assert (args.width, args.height, args.steps, args.cfg) == (
        GENERATION_DEFAULTS.width,
        GENERATION_DEFAULTS.height,
        GENERATION_DEFAULTS.steps,
        GENERATION_DEFAULTS.guidance_scale,
    )
    assert (args.negative, args.seed, args.lora, args.character, args.timeout) == ("", None, [], None, DEFAULT_TIMEOUT_S)
    assert (args.json, args.host, args.port, args.data_dir, args.remove_background) == (False, None, None, None, False)


def test_every_command_takes_the_server_options_and_json() -> None:
    for command in (["server", "start"], ["server", "status"], ["server", "stop"], ["models", "list"], ["characters", "list"]):
        args = build_parser().parse_args([*command, "--json", "--host", "127.0.0.1", "--port", "8765", "--data-dir", "D:/x"])
        assert (args.json, args.host, args.port, args.data_dir) == (True, "127.0.0.1", 8765, "D:/x")
    upsert = build_parser().parse_args(
        ["characters", "upsert", "--key", "il:look:a", "--name", "A", "--reference", "a.png", "--reference", "b.png"]
    )
    assert upsert.reference == ["a.png", "b.png"]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Flat_colors:0.6", LoraArgument("Flat_colors", 0.6)),
        ("styles/rosa-outfit:-1.5", LoraArgument("styles/rosa-outfit", -1.5)),
        ("Flat_colors", LoraArgument("Flat_colors", LORA_WEIGHT_DEFAULTS.weight)),
        (r"D:\loras\a.safetensors", LoraArgument(r"D:\loras\a.safetensors", LORA_WEIGHT_DEFAULTS.weight)),
        (r"D:\loras\a.safetensors:0.8", LoraArgument(r"D:\loras\a.safetensors", 0.8)),
        ("il:look", LoraArgument("il:look", LORA_WEIGHT_DEFAULTS.weight)),
    ],
)
def test_lora_arguments(text: str, expected: LoraArgument) -> None:
    assert parse_lora(text) == expected


@pytest.mark.parametrize("text", ["a:10.5", "a:-11", ":0.5", ""])
def test_invalid_lora_arguments(text: str) -> None:
    with pytest.raises(UsageError):
        parse_lora(text)


@pytest.mark.parametrize(
    "argv",
    [
        ["generate", "--prompt", "x", "--out", "a.png"],  # no --model
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png", "--width", "0"],
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png", "--steps", "many"],
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png", "--lora", "a:20"],
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png", "--reference-strength", "0.5"],  # no character
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png", "--character", "k", "--reference-strength", "2"],
        ["generate", "--prompt", "x", "--model", "m", "--out", "a.png", "--timeout", "0"],
        ["models", "list", "--kind", "vae"],
        ["server", "start", "--port", "70000"],
        ["server", "restart"],
        ["characters", "upsert", "--name", "A"],  # no --key
        ["characters", "upsert", "--key", "k", "--name", "A", "--reference", "missing.png"],
        ["characters", "upsert", "--key", "k", "--name", " "],  # the shared schema refuses a blank name
        [],
    ],
)
def test_usage_errors_exit_2_with_the_json_error(pwl: Pwl, fake: FakeBackend, argv: list[str]) -> None:
    outcome = pwl(*argv)

    assert outcome.code == 2, outcome.stderr
    assert outcome.answer["status"] == "error"
    assert outcome.answer["error"] == "usage"
    assert outcome.answer["message"]
    assert outcome.stderr.startswith("pwl: error:")
    assert ("POST", "/api/generate") not in fake.requests
    assert ("POST", "/api/characters") not in fake.requests


def test_without_json_the_answer_is_for_people(pwl: Pwl, tmp_path: Path) -> None:
    listed = pwl("models", "list", "--kind", "checkpoint", json_output=False)
    assert listed.code == 0
    assert listed.stdout.splitlines() == [
        "checkpoint sdxl  waiIllustrious_v100.safetensors",
        "checkpoint sdxl  sdxl/ponyRealism_V22.safetensors",
    ]
    failed = pwl("generate", "--prompt", "x", "--model", "m", json_output=False)
    assert failed.code == 2
    assert failed.stdout == ""
    assert "--out" in failed.stderr
