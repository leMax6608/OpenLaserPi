"""Make new error codes and missing catalog entries visible in source reviews and CI."""

import ast
import json
import re
from pathlib import Path

import pytest
from openlaserpi.controllers.reports import GRBL_VALUES, MARLIN_FLAGS
from openlaserpi.safety.policy import State

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "frontend/src"


@pytest.fixture(params=["en", "de"])
def catalog(request):
    entries = {}

    def unique(pairs):
        for key, text in pairs:
            assert key not in entries, f"Duplicate UI key {key}"
            assert isinstance(text, str) and text.strip(), key
            entries[key] = text
        return dict(pairs)

    for path in (SRC / "locales" / request.param).glob("*.json"):
        json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    return entries


def test_error_code_coverage(catalog):
    codes = set()
    for source in (ROOT / "backend/openlaserpi").rglob("*.py"):
        for call in ast.walk(ast.parse(source.read_text(encoding="utf-8"))):
            if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Name):
                continue
            if call.func.id not in {"check", "Problem"}:
                continue
            index = int(call.func.id == "check")
            if len(call.args) > index and isinstance(call.args[index], ast.Constant):
                codes.add("error." + call.args[index].value)
    assert not codes.difference(catalog)


def test_web_source_and_hardware_labels(catalog):
    keys = {s.value for s in State}
    keys.update(f"reportFlag.{key}" for key in MARLIN_FLAGS)
    keys.update(f"setting.{code}" for code in GRBL_VALUES)
    for path in SRC.rglob("*.ts*"):
        source = path.read_text(encoding="utf-8")
        keys.update(re.findall(r"\bt\('([\w.]+)'\s*[,)]", source))
        keys.update("error." + s for s in re.findall(r"new ApiError\('([\w.]+)'", source))
    assert not keys.difference(catalog)
