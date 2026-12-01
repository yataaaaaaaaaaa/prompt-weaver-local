"""pwl's boundary with the backend, checked on the source (ast) and at run time: shared.py is the only module importing
the backend, and only its pure modules app.schemas and app.settings (pwl talks to the backend over HTTP: no service,
router, FastAPI or torch is ever loaded)."""

from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

SOURCES = sorted((Path(__file__).resolve().parents[1] / "src" / "prompt_weaver_cli").rglob("*.py"))
SHARED_MODULES = {"app.schemas", "app.settings"}


def backend_imports(path: Path) -> set[str]:
    found: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"), str(path))):
        if isinstance(node, ast.Import):
            found.update(alias.name for alias in node.names if alias.name.split(".")[0] == "app")
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and (node.module or "").split(".")[0] == "app":
            found.add(node.module or "")
    return found


def test_only_shared_imports_the_backend_and_only_its_pure_modules() -> None:
    importers = {path.name: backend_imports(path) for path in SOURCES if backend_imports(path)}
    assert importers == {"shared.py": SHARED_MODULES}


def test_running_pwl_loads_no_service_framework_or_torch() -> None:
    probe = (
        "import sys; import prompt_weaver_cli.main; "
        "print(sorted(name for name in sys.modules if name.split('.')[0] in "
        "{'app', 'fastapi', 'starlette', 'uvicorn', 'torch', 'diffusion_lora_runtime'}))"
    )
    loaded = subprocess.run([sys.executable, "-c", probe], capture_output=True, text=True, check=True).stdout
    assert loaded.strip() == "['app', 'app.schemas', 'app.settings']"
