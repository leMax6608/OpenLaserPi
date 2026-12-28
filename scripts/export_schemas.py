"""Emit reproducible, offline JSON Schema files from the server models."""

import argparse
import json
from pathlib import Path

from openlaserpi.cameras.schema import Camera
from openlaserpi.configuration.evidence import Summary
from openlaserpi.configuration.profiles import Profile
from openlaserpi.configuration.simulations import Reference
from openlaserpi.core import ROOT
from openlaserpi.materials.schema import Collection
from openlaserpi.plugins.catalog import Manifest
from openlaserpi.projects.schema import Pattern, Project
from openlaserpi.safety.commission import Installation

MODELS = {
    "machine": Profile,
    "installation": Installation,
    "hardware-report": Summary,
    "reference": Reference,
    "materials": Collection,
    "project": Project,
    "pattern": Pattern,
    "camera": Camera,
    "extension": Manifest,
}


def export(folder: Path, check: bool) -> None:
    if not check:
        folder.mkdir(parents=True, exist_ok=True)
    stale = []
    for key, model in MODELS.items():
        name = f"{key}-v1.schema.json"
        path = folder / name
        document = {
            "$schema": "https://json-schema.org/draft/2020-12/schema",
            "$id": "https://raw.githubusercontent.com/leMax6608/OpenLaserPi/main/docs/api/schemas/"
            + name,
            **model.model_json_schema(mode="validation"),
        }
        body = json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        if check:
            if not path.is_file() or path.read_text(encoding="utf-8") != body:
                stale.append(name)
        else:
            path.write_text(body, encoding="utf-8", newline="\n")
    if stale:
        raise SystemExit("Run make schemas to update " + ", ".join(stale))
    print(f"{len(MODELS)} exchange schemas {'verified' if check else 'written'}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    export(ROOT / "docs/api/schemas", args.check)
