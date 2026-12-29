import re
import time
from pathlib import Path
from typing import Any

import psutil

from openlaserpi import VERSION
from openlaserpi.core import ROOT


def build_info(web: Path, root: Path = ROOT) -> dict[str, str]:
    """Read deployment labels once at startup without exposing host paths."""
    labels: dict[str, str] = {}
    try:
        # Keep release identification separate from native package verification.
        # An unpacked archive, Docker build or source checkout has no native ID.
        native = re.fullmatch(rf"{re.escape(VERSION)}-([0-9a-f]{{16}})", root.name)
        if (
            native
            and root.parent.name == "releases"
            and web.resolve() == root / "frontend/dist"
            and (root / "SHA256SUMS").is_file()
        ):
            labels["nativeBuild"] = native[1]
        with (web / "index.html").open("rb") as stream:
            entry = re.findall(
                rb'<script\b[^>]*\bsrc="/assets/index-([\w-]{8})\.js"', stream.read(65536)
            )
        if len(entry) == 1:
            tag = entry[0].decode("ascii")
            if (web / f"assets/index-{tag}.js").is_file():
                labels["webBuild"] = tag
    except (OSError, RuntimeError):
        pass
    return labels


def health(root: Path, sample: float = 0) -> dict[str, Any]:
    ram = psutil.virtual_memory()
    disk = psutil.disk_usage(str(root))
    temp = None
    try:
        for label, sensors in getattr(psutil, "sensors_temperatures", lambda: {})().items():
            if label in ("cpu_thermal", "cpu-thermal", "coretemp", "k10temp") and sensors:
                temp = round(sensors[0].current, 1)
                break
    except (OSError, RuntimeError, ValueError):
        pass
    return {
        "cpu": psutil.cpu_percent(interval=sample) if sample > 0 else None,
        "memory": ram.percent,
        "ramTotal": ram.total,
        "disk": disk.percent,
        "free": disk.free,
        "temperature": temp,
        "uptime": int(time.time() - psutil.boot_time()),
        "version": VERSION,
        "lowStorage": disk.free < 512 * 1024**2,
    }
