"""Fresh, isolated local application for browser validation."""

from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn
from openlaserpi.core import Config
from openlaserpi.main import create_app

with TemporaryDirectory(prefix="olp-browser-") as data:
    web = Path(__file__).resolve().parents[1] / "frontend/dist"
    if not (web / "index.html").exists():
        raise SystemExit("Build the SPA before browser tests")
    uvicorn.run(
        create_app(Config(Path(data), web, simulation_rate=8)),
        host="127.0.0.1",
        port=17873,
        log_level="warning",
    )
