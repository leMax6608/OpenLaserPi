import time
from pathlib import Path
from typing import Any

import psutil

from openlaserpi import VERSION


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
