"""Prevent updating the Playwright client without the matching WebKit image."""

import json
import re
from pathlib import Path


def test_browser_image_tracks_the_exact_test_client():
    root = Path(__file__).resolve().parents[2]
    package = json.loads((root / "frontend/package.json").read_text())
    version = package["devDependencies"]["@playwright/test"]
    assert re.fullmatch(r"\d+\.\d+\.\d+", version)
    workflow = (root / ".github/workflows/browsers.yml").read_text()
    images = re.findall(r"mcr\.microsoft\.com/playwright:v([^'/\s]+)", workflow)
    assert len(images) == 1
    assert re.fullmatch(re.escape(version) + r"-noble@sha256:[0-9a-f]{64}", images[0])
