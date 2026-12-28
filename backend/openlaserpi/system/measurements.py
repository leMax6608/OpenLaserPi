"""Short, explicitly requested resource samples. No network or controller operations."""

import asyncio
import platform
import re
import sys
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Annotated, Literal

import psutil
from pydantic import Field, StrictInt

from openlaserpi import VERSION
from openlaserpi.core import Model, Problem, check
from openlaserpi.database.store import now
from openlaserpi.system.health import health

INTERVAL = 1.0
COUNT = 10
PI_MODEL = Path("/proc/device-tree/model")
BOARD = (
    r"Raspberry Pi (?:Zero 2 W|[345](?: Model [AB]\+?)?|Compute Module [345](?: Lite|S|\+)?)"
    r"(?: Rev [0-9]{1,2}\.[0-9]{1,2})?"
)
Percent = Annotated[float, Field(ge=0, le=100)]
Bytes = Annotated[StrictInt, Field(ge=0)]
Mode = Literal["idle", "simulation", "mixed"]
OperatingSystem = Literal["linux", "macos", "windows", "other"]
Architecture = Literal["arm64", "armv7", "x64", "other"]
SYSTEMS: dict[str, OperatingSystem] = {"darwin": "macos", "linux": "linux", "win32": "windows"}


class SharedReading(Model):
    version: str = Field(pattern=r"^[0-9]+\.[0-9]+\.[0-9]+(?:-(?:alpha|beta|rc)\.[0-9]+)?$")
    board: str = Field(pattern=rf"^(?:{BOARD})?$")
    system: OperatingSystem
    architecture: Architecture
    kernel: str = Field(pattern=r"^(?:[0-9]{1,4}(?:\.[0-9]{1,4}){1,2})?$")
    mode: Mode
    seconds: float = Field(ge=0)
    samples: StrictInt = Field(ge=1, le=60)
    cpuMean: Percent
    cpuPeak: Percent
    memoryPeak: Percent
    servicePeak: Bytes
    ramTotal: Bytes
    temperaturePeak: float | None = Field(ge=-273.15, le=500)


class Reading(SharedReading):
    timestamp: StrictInt = Field(gt=0)
    diskFree: Bytes

    def shared(self) -> SharedReading:
        return SharedReading.model_validate(
            self.model_dump(include=set(SharedReading.model_fields))
        )


def board_name() -> str:
    if sys.platform != "linux":
        return ""
    # No CPU serial, host name or unbounded device-tree strings.
    try:
        with PI_MODEL.open("rb") as file:
            value = file.read(160).rstrip(b"\0\n").decode("ascii")
        if re.fullmatch(BOARD, value):
            return value
    except (OSError, UnicodeError):
        pass
    return ""


def architecture() -> Architecture:
    cpu = platform.machine().lower()
    if cpu in ("aarch64", "arm64"):
        return "arm64"
    if cpu in ("armv7l", "armv8l"):
        return "armv7"
    if cpu in ("x86_64", "amd64"):
        return "x64"
    return "other"


def point(root: Path) -> dict:
    # Establish a fresh per-thread CPU baseline. Time spent reading sensors
    # counts toward the interval, even on hosts with slow device files.
    psutil.cpu_percent(interval=None)
    deadline = time.monotonic() + INTERVAL
    item = health(root)
    remaining = deadline - time.monotonic()
    if remaining > 0:
        time.sleep(remaining)
    item["cpu"] = psutil.cpu_percent(interval=None)
    item["rss"] = psutil.Process().memory_info().rss
    return item


async def measure(root: Path, observe: Callable[[], Awaitable[Mode]]) -> Reading:
    """Yield the event loop throughout. Sample the observed workload without creating a job."""
    start = time.monotonic()
    cpu: list[float] = []
    memory: list[float] = []
    service: list[int] = []
    disk: list[int] = []
    temperatures: list[float] = []
    modes: set[Mode] = {await observe()}
    try:
        for _ in range(COUNT):
            item = await asyncio.to_thread(point, root)
            modes.add(await observe())
            check(item["cpu"] is not None, "measureFailed", 503)
            cpu.append(item["cpu"])
            memory.append(item["memory"])
            service.append(item["rss"])
            disk.append(item["free"])
            if item["temperature"] is not None:
                temperatures.append(item["temperature"])
        kernel = re.match(r"[0-9]{1,4}(?:\.[0-9]{1,4}){1,2}", platform.release())
        return Reading(
            timestamp=now(),
            version=VERSION,
            board=await asyncio.to_thread(board_name),
            system=SYSTEMS.get(sys.platform, "other"),
            architecture=architecture(),
            kernel=kernel[0] if kernel else "",
            mode=next(iter(modes)) if len(modes) == 1 else "mixed",
            seconds=round(time.monotonic() - start, 2),
            samples=len(cpu),
            cpuMean=round(sum(cpu) / len(cpu), 2),
            cpuPeak=max(cpu),
            memoryPeak=max(memory),
            servicePeak=max(service),
            ramTotal=item["ramTotal"],
            diskFree=min(disk),
            temperaturePeak=max(temperatures, default=None),
        )
    except (OSError, psutil.Error, ValueError, RuntimeError) as exc:
        raise Problem("measureFailed", 503) from exc
