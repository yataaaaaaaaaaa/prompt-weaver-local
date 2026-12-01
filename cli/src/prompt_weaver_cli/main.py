"""pwl: argument parsing, the command dispatch and the output contract.

Every command takes --json (one JSON object, the last line of stdout; human messages go to stderr) and the server
options --host, --port and --data-dir. Exit codes (errors.py): 0 ok, 2 usage error, 3 server unavailable, 4 operation
failed, 5 timeout; on failure the JSON object is {"status": "error", "error": <kind>, "message"}.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Callable, Sequence
from importlib.metadata import PackageNotFoundError, version as package_version
from pathlib import Path
from typing import Any, NoReturn

from pydantic import ValidationError

from . import commands, server
from .client import BackendClient
from .errors import EXIT_OK, CliError, UsageError
from .generation import parse_lora
from .shared import GENERATION_DEFAULTS, REFERENCE_DEFAULTS

DEFAULT_TIMEOUT_S = 600.0
EXIT_INTERRUPTED = 130
MODEL_KINDS = ("checkpoint", "lora", "embedding")

ClientFactory = Callable[[str], BackendClient]


def _version() -> str:
    try:
        return package_version("prompt-weaver-cli")
    except PackageNotFoundError:
        return "unknown"


class _Parser(argparse.ArgumentParser):
    """Usage errors raise UsageError (exit 2, with the JSON answer) instead of exiting."""

    def error(self, message: str) -> NoReturn:
        raise UsageError(f"{self.prog}: {message}")


def _positive_int(text: str) -> int:
    value = int(text)
    if value <= 0:
        raise ValueError(text)
    return value


def _non_negative_int(text: str) -> int:
    value = int(text)
    if value < 0:
        raise ValueError(text)
    return value


def _positive_float(text: str) -> float:
    value = float(text)
    if not value > 0:
        raise ValueError(text)
    return value


def _non_negative_float(text: str) -> float:
    value = float(text)
    if not value >= 0:
        raise ValueError(text)
    return value


def _port(text: str) -> int:
    value = int(text)
    if not 0 < value < 65536:
        raise ValueError(text)
    return value


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--json", action="store_true", help="print one JSON object as the last line of stdout")
    common.add_argument("--host", help="server host (default: the server pwl started for the data dir, else config)")
    common.add_argument("--port", type=_port, help="server port (default: as --host)")
    common.add_argument("--data-dir", help="data dir (default: PROMPT_WEAVER_DATA_DIR, else the app's)")

    parser = _Parser(prog="pwl", description="Prompt Weaver Local from the command line, and its headless server.")
    parser.add_argument("--version", action="version", version=f"pwl {_version()}")
    areas = parser.add_subparsers(dest="area", required=True, parser_class=_Parser)

    server_area = areas.add_parser("server", help="start, check or stop the headless server")
    server_actions = server_area.add_subparsers(dest="action", required=True, parser_class=_Parser)
    start = server_actions.add_parser("start", parents=[common], help="start the server (detached; idempotent)")
    start.add_argument("--wait", type=_positive_float, default=server.DEFAULT_WAIT_S, help="seconds to wait for it")
    server_actions.add_parser("status", parents=[common], help="whether the server answers")
    server_actions.add_parser("stop", parents=[common], help="stop the server pwl started")

    models_area = areas.add_parser("models", help="local model files")
    models_actions = models_area.add_subparsers(dest="action", required=True, parser_class=_Parser)
    models_list = models_actions.add_parser("list", parents=[common], help="the model files in the model folders")
    models_list.add_argument("--kind", choices=MODEL_KINDS)

    characters_area = areas.add_parser("characters", help="characters (reference images, tags)")
    characters_actions = characters_area.add_subparsers(dest="action", required=True, parser_class=_Parser)
    characters_actions.add_parser("list", parents=[common], help="every character")
    upsert = characters_actions.add_parser("upsert", parents=[common], help="create or update the character with --key")
    upsert.add_argument("--key", required=True, help="your stable key of the character, e.g. il:look:pri-rosa")
    upsert.add_argument("--name", required=True)
    upsert.add_argument("--tags", help="identity tags, comma-separated (replace the character's)")
    upsert.add_argument("--negative-tags", help="negative tags, comma-separated (replace the character's)")
    upsert.add_argument(
        "--reference",
        action="append",
        default=[],
        metavar="FILE",
        help=f"a reference image (PNG, JPEG, WebP, BMP); repeatable, at most {REFERENCE_DEFAULTS.max_images} in all",
    )

    generate = areas.add_parser("generate", parents=[common], help="generate one picture")
    generate.add_argument("--prompt", required=True, help="Danbooru-style tags")
    generate.add_argument("--negative", default=GENERATION_DEFAULTS.negative_prompt, help="negative tags")
    generate.add_argument("--model", required=True, help="checkpoint name (see `pwl models list`) or path")
    generate.add_argument(
        "--lora", action="append", default=[], type=parse_lora, metavar="NAME[:WEIGHT]", help="repeatable"
    )
    generate.add_argument("--character", metavar="KEY", help="a character's key (or id): its tags and reference images")
    generate.add_argument(
        "--reference-strength",
        type=float,
        metavar="F",
        help=f"IP-Adapter strength of the character's reference images, {REFERENCE_DEFAULTS.min:g}-"
        f"{REFERENCE_DEFAULTS.max:g} (saved on the character)",
    )
    generate.add_argument("--width", type=_positive_int, default=GENERATION_DEFAULTS.width)
    generate.add_argument("--height", type=_positive_int, default=GENERATION_DEFAULTS.height)
    generate.add_argument("--steps", type=_positive_int, default=GENERATION_DEFAULTS.steps)
    generate.add_argument("--cfg", type=_non_negative_float, default=GENERATION_DEFAULTS.guidance_scale)
    generate.add_argument("--seed", type=_non_negative_int, help="default: random (or the character's locked seed)")
    generate.add_argument("--remove-background", action="store_true", help="a transparent PNG when supported")
    generate.add_argument("--out", required=True, type=Path, metavar="FILE.png")
    generate.add_argument("--metadata", type=Path, metavar="FILE.json", help="a JSON sidecar with every parameter")
    generate.add_argument("--timeout", type=_positive_float, default=DEFAULT_TIMEOUT_S, metavar="SECONDS")
    return parser


def _log(message: str) -> None:
    print(f"pwl: {message}", file=sys.stderr, flush=True)


def dispatch(args: argparse.Namespace, clients: ClientFactory) -> dict[str, Any]:
    target = server.resolve_target(args.host, args.port, args.data_dir)
    if args.area == "server":
        if args.action == "start":
            return server.start(target, clients, wait_s=args.wait)
        if args.action == "status":
            return server.status(target, clients)
        return server.stop(target, clients)

    with clients(target.url) as client:
        if args.area == "models":
            return commands.list_models(client, args.kind)
        if args.area == "characters":
            if args.action == "list":
                return commands.list_characters(client)
            return commands.upsert_character(
                client,
                key=args.key,
                name=args.name,
                tags=args.tags,
                negative_tags=args.negative_tags,
                references=args.reference,
                log=_log,
            )
        if args.reference_strength is not None:
            if args.character is None:
                raise UsageError("--reference-strength needs --character.")
            if not REFERENCE_DEFAULTS.min <= args.reference_strength <= REFERENCE_DEFAULTS.max:
                raise UsageError(
                    f"--reference-strength must be between {REFERENCE_DEFAULTS.min:g} and {REFERENCE_DEFAULTS.max:g}."
                )
        arguments = commands.GenerateArguments(
            prompt=args.prompt,
            negative=args.negative,
            model=args.model,
            loras=args.lora,
            character=args.character,
            reference_strength=args.reference_strength,
            width=args.width,
            height=args.height,
            steps=args.steps,
            cfg=args.cfg,
            seed=args.seed,
            remove_background=args.remove_background,
            out=args.out.expanduser().resolve(),
            metadata=args.metadata.expanduser().resolve() if args.metadata else None,
            timeout_s=args.timeout,
        )
        return commands.generate(client, arguments, log=_log, version=_version())


def _human(result: dict[str, Any]) -> str:
    """The answer for people (without --json)."""
    if "models" in result:
        return "\n".join(
            f"{model['kind']:<10} {model['architecture'] or '-':<5} {model['name']}" for model in result["models"]
        )
    if "characters" in result:
        return "\n".join(
            f"{character['id']}  {character['key'] or '-'}  {character['name']} ({character['reference_count']} "
            "reference images)"
            for character in result["characters"]
        )
    return "\n".join(
        f"{name}: {json.dumps(value, ensure_ascii=False) if isinstance(value, (dict, list)) else value}"
        for name, value in result.items()
    )


def run(argv: Sequence[str], *, clients: ClientFactory = BackendClient) -> int:
    """Runs one command; prints its answer (stdout) and messages (stderr); returns the exit code."""
    json_output = "--json" in argv
    try:
        try:
            result = dispatch(build_parser().parse_args(list(argv)), clients)
        except ValidationError as exc:  # a value the shared schemas refuse (a blank name, ...)
            raise UsageError("; ".join(f"{'.'.join(map(str, error['loc']))}: {error['msg']}" for error in exc.errors())) from exc
    except CliError as exc:
        _log(f"error: {exc}")
        if json_output:
            print(json.dumps({"status": "error", "error": exc.kind, "message": str(exc)}), flush=True)
        return exc.exit_code
    except KeyboardInterrupt:
        _log("interrupted")
        return EXIT_INTERRUPTED
    # JSON is ASCII (other characters escaped): the caller reads it whatever the console code page.
    print(json.dumps(result) if json_output else _human(result), flush=True)
    return EXIT_OK


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="backslashreplace")  # names a code page cannot show never fail a command
    return run(sys.argv[1:])
