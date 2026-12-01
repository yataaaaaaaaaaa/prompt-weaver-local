"""The backend's module boundaries, checked on the source (an import-linter equivalent, run with the suite):

- layers: routers -> services -> schemas, never the reverse: schemas.py and settings.py import no service, router or
  app entry point; services import no router and no app entry point (factory.py, main.py);
- diffusion_lora_runtime has one importer, services/runtime_adapter.py (the adapter re-exports the torch-free parts
  the services use and loads the generator lazily);
- no import cycle between the app's modules (module-level imports; imports for type checking only and imports inside
  functions, which run later, are not part of a cycle).

Imports are read with ast (nothing is imported). A failure names the module and the import."""

from __future__ import annotations

import ast
from dataclasses import dataclass
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
RUNTIME = "diffusion_lora_runtime"
RUNTIME_ADAPTER = "app.services.runtime_adapter"


@dataclass(frozen=True)
class Import:
    target: str  # absolute module name
    line: int
    module_level: bool  # not inside a function, not under `if TYPE_CHECKING:`


def module_name(path: Path) -> str:
    parts = list(path.relative_to(APP.parent).with_suffix("").parts)
    if parts[-1] == "__init__":
        parts.pop()
    return ".".join(parts)


def _resolve(module: str, is_package: bool, level: int, name: str | None) -> str:
    if level == 0:
        return name or ""
    base = module.split(".") if is_package else module.split(".")[:-1]
    base = base[: len(base) - (level - 1)]
    return ".".join([*base, *([name] if name else [])])


def _is_type_checking(node: ast.If) -> bool:
    test = node.test
    return (isinstance(test, ast.Name) and test.id == "TYPE_CHECKING") or (
        isinstance(test, ast.Attribute) and test.attr == "TYPE_CHECKING"
    )


def imports_of(path: Path) -> list[Import]:
    module = module_name(path)
    is_package = path.name == "__init__.py"
    found: list[Import] = []

    def visit(node: ast.AST, module_level: bool) -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
                visit(child, False)
            elif isinstance(child, ast.If) and _is_type_checking(child):
                visit(child, False)
            elif isinstance(child, ast.Import):
                found.extend(Import(alias.name, child.lineno, module_level) for alias in child.names)
            elif isinstance(child, ast.ImportFrom):
                base = _resolve(module, is_package, child.level, child.module)
                found.append(Import(base, child.lineno, module_level))
                # `from . import x` / `from .pkg import module`: the submodule is the dependency when it is one.
                for alias in child.names:
                    candidate = f"{base}.{alias.name}"
                    if candidate in MODULES:
                        found.append(Import(candidate, child.lineno, module_level))
            else:
                visit(child, module_level)

    visit(ast.parse(path.read_text(encoding="utf-8"), str(path)), True)
    return found


SOURCES = sorted(APP.rglob("*.py"))
MODULES = {module_name(path) for path in SOURCES}
IMPORTS = {module_name(path): imports_of(path) for path in SOURCES}


def _within(target: str, package: str) -> bool:
    return target == package or target.startswith(f"{package}.")


def violations(sources: tuple[str, ...], forbidden: tuple[str, ...]) -> list[str]:
    return [
        f"{module}:{item.line} imports {item.target}"
        for module, items in IMPORTS.items()
        if any(_within(module, source) for source in sources)
        for item in items
        if any(_within(item.target, target) for target in forbidden)
    ]


def test_the_sources_are_found() -> None:
    assert {"app.schemas", "app.factory", "app.services.runtime_adapter", "app.routers.outputs"} <= MODULES


def test_schemas_and_settings_import_no_service_router_or_entry_point() -> None:
    assert violations(("app.schemas", "app.settings"), ("app.services", "app.routers", "app.factory", "app.main", "app.dependencies")) == []


def test_services_import_no_router_or_entry_point() -> None:
    assert violations(("app.services",), ("app.routers", "app.factory", "app.main", "app.dependencies")) == []


def test_routers_import_no_entry_point() -> None:
    assert violations(("app.routers",), ("app.factory", "app.main")) == []


def test_runtime_adapter_is_the_only_importer_of_the_runtime() -> None:
    importers = sorted({module for module, items in IMPORTS.items() for item in items if _within(item.target, RUNTIME)})
    assert importers == [RUNTIME_ADAPTER]


def test_no_import_cycles() -> None:
    graph = {
        module: sorted({item.target for item in items if item.module_level and item.target in MODULES and item.target != module})
        for module, items in IMPORTS.items()
    }
    # A package's __init__ importing its own modules is not a cycle of the modules.
    cycles: list[list[str]] = []
    state: dict[str, int] = {}
    stack: list[str] = []

    def visit(module: str) -> None:
        state[module] = 1
        stack.append(module)
        for target in graph[module]:
            if state.get(target) == 1:
                cycle = stack[stack.index(target) :] + [target]
                if not all(_within(item, cycle[0].rsplit(".", 1)[0]) and item.endswith("__init__") for item in cycle):
                    cycles.append(cycle)
            elif state.get(target) is None:
                visit(target)
        stack.pop()
        state[module] = 2

    for module in sorted(graph):
        if state.get(module) is None:
            visit(module)
    assert cycles == []
