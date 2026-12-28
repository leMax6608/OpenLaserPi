"""Opt-in diagnostics. Discovery only enumerates devices, never opens them."""

import time
from dataclasses import asdict
from pathlib import Path
from typing import Any

import serial
from serial.tools import list_ports

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers.fluidnc import FluidNC
from openlaserpi.controllers.grbl import MAX_FRAME, STATUS, Grbl, Transport
from openlaserpi.controllers.grblhal import GrblHAL
from openlaserpi.core import Problem, check

ADAPTERS = {"grbl": Grbl, "grblhal": GrblHAL, "fluidnc": FluidNC}
SAFE_SETTINGS = {
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    10,
    11,
    12,
    13,
    20,
    21,
    22,
    23,
    24,
    25,
    26,
    27,
    30,
    31,
    32,
    100,
    101,
    102,
    110,
    111,
    112,
    120,
    121,
    122,
    130,
    131,
    132,
}


def ports() -> list[dict[str, str]]:
    aliases = {
        str(p.resolve()): str(p) for p in Path("/dev/serial/by-id").glob("*") if p.is_symlink()
    }
    return [
        {
            "path": aliases.get(p.device, p.device),
            "device": p.device,
            "description": p.description or p.device,
            "serial": p.serial_number or "",
            "usb": f"{p.vid}:{p.pid}:{p.location}",
        }
        for p in list_ports.comports()
        if p.vid is not None or p.device in aliases
    ]


def inspect(port: Transport, adapter: Grbl, timeout: float = 5) -> dict[str, Any]:
    """Bounded send-response, no wake, unlock, reset or motion commands."""
    deadline = time.monotonic() + timeout
    metadata: list[str] = []
    settings: dict[int, float] = {}
    status = None
    for cmd in (STATUS, *adapter.queries):
        check(cmd in (STATUS, b"$I\n", b"$G\n", b"$$\n"), "forbidden", 403)
        check(port.write(cmd) == len(cmd), "linkLost")
        for _ in range(160):
            check(time.monotonic() < deadline, "timeout")
            raw = port.readline(MAX_FRAME + 1)
            if not raw or raw in (b"\r\n", b"\n"):
                continue
            check(raw.endswith(b"\n"), "badFrame")
            event = adapter.parse(raw)
            if event.kind == "status":
                status = event.value
                check(
                    status.state == "Idle"
                    and status.substate is None
                    and not status.pins
                    and not status.accessories
                    and status.feed in (None, 0)
                    and status.spindle in (None, 0),
                    "unsafeState",
                )
                if cmd == STATUS:
                    break
            elif event.kind == "ack":
                check(cmd != STATUS, "badFrame")
                break
            elif event.kind == "setting":
                key, value = event.value
                if key in SAFE_SETTINGS:
                    settings[key] = value
            elif event.kind == "message":
                if event.value.startswith(("[VER:", "[OPT:", "[FIRMWARE:", "[GC:")):
                    metadata.append(event.value[:160])
            else:
                raise Problem(
                    {"reset": "reset", "alarm": "alarm"}.get(event.kind, "controllerError")
                )
        else:
            raise Problem("timeout")
        if cmd == b"$I\n":
            check(adapter.identify(metadata), "firmware")
    check(status is not None, "timeout")
    return {
        "protocol": adapter.family,
        "identity": metadata,
        "settings": settings,
        "status": asdict(status) if status else None,
        "captured": int(time.time()),
        "units": "mm" if settings.get(13) == 0 else "in" if settings.get(13) == 1 else None,
    }


def probe(profile: Profile, expected: dict[str, str]) -> dict[str, Any]:
    check(profile.protocol in ADAPTERS, "profileMismatch")
    check(
        expected in ports() and profile.port in (expected["path"], expected["device"]),
        "serialReview",
        409,
    )
    link = serial.Serial(
        port=None, baudrate=profile.baud, timeout=0.25, write_timeout=0.5, exclusive=True
    )
    try:
        link.dtr = False
        link.rts = False
        link.port = profile.port
        link.open()
        return inspect(link, ADAPTERS[profile.protocol]())
    except (OSError, ValueError, serial.SerialException) as exc:
        raise Problem("linkLost", 503) from exc
    finally:
        link.close()
