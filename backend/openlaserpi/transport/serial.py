"""Opt-in diagnostics. Discovery only enumerates devices, never opens them."""

import errno
import re
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import serial
from serial.tools import list_ports

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers.fluidnc import FluidNC
from openlaserpi.controllers.grbl import MAX_FRAME, STATUS, Grbl, Transport
from openlaserpi.controllers.grblhal import GrblHAL
from openlaserpi.core import Problem, check
from openlaserpi.transport.observation import Observation, idle, public_status, unchanged
from openlaserpi.transport.readback import Readback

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


@contextmanager
def acquiring_port() -> Iterator[None]:
    """Describe acquisition errors without disclosing OS messages or paths."""
    try:
        yield
    except OSError as exc:
        if exc.errno in (errno.EBUSY, errno.EAGAIN, errno.EWOULDBLOCK):
            raise Problem("serialInUse", 409) from exc
        if exc.errno in (errno.EACCES, errno.EPERM):
            raise Problem("serialDenied", 503) from exc
        if exc.errno in (errno.ENOENT, errno.ENODEV, errno.ENXIO):
            raise Problem("serialGone", 409) from exc
        raise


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


def identifiers(lines: list[str], adapter: Grbl) -> list[str]:
    # The free-form build suffix and extensions can carry device-specific data.
    safe = [adapter.family]
    for line in lines:
        if version := adapter.build(line):
            safe.append("[VER:" + version + "]")
        elif re.fullmatch(r"\[OPT:[A-Za-z0-9+*.-]{0,40},[0-9]{1,6},[0-9]{1,6}\]", line):
            safe.append(line)
        elif re.fullmatch(r"\[GC:(?:[GMFST][+-]?[0-9]+(?:\.[0-9]+)? ?){1,30}\]", line):
            safe.append(line)
    return safe


def planned_queries(family: str) -> list[str]:
    adapter = ADAPTERS.get(family)
    return [c.decode("ascii").strip() for c in (STATUS, *adapter.queries)] if adapter else []


def inspect(
    port: Transport,
    adapter: Grbl,
    timeout: float = 5,
    *,
    observe: Observation | None = None,
    readback: Readback | None = None,
) -> dict[str, Any]:
    """Bounded send-response, no wake, unlock, reset or motion commands."""
    started = time.monotonic()
    deadline = started + timeout
    if observe:
        check(adapter.family == "grbl", "capability")
    metadata: list[str] = []
    settings: dict[int, float] = {}
    status = None
    taken = started
    captured = int(time.time())
    allowed: tuple[bytes, ...] = (STATUS, b"$I\n", b"$G\n")
    if type(adapter) is GrblHAL:
        allowed = (STATUS, b"$I+\n", b"$G\n")
    elif type(adapter) is Grbl:
        allowed = (*allowed, b"$$\n")
    for cmd in (STATUS, *adapter.queries):
        check(not observe or not observe.stop.is_set(), "inspectionEnded", 409)
        check(time.monotonic() < deadline, "timeout")
        check(cmd in allowed, "forbidden", 403)
        if readback:
            readback.begin(cmd)
        check(port.write(cmd) == len(cmd), "linkLost")
        partial = bytearray()
        for _ in range(160):
            check(time.monotonic() < deadline, "timeout")
            check(not observe or not observe.stop.is_set(), "inspectionEnded", 409)
            raw = port.readline(MAX_FRAME + 1)
            check(time.monotonic() < deadline, "timeout")
            if readback:
                readback.received(raw)
            partial.extend(raw)
            check(len(partial) <= MAX_FRAME, "badFrame")
            if not partial.endswith(b"\n"):
                continue
            raw = bytes(partial)
            partial.clear()
            if readback:
                readback.complete(raw)
            if raw in (b"\r\n", b"\n"):
                continue
            check(b"\r" not in raw.removesuffix(b"\r\n"), "badFrame")
            event = adapter.parse(raw)
            if event.kind == "status":
                current = event.value
                idle(current)
                if observe:
                    check(current.feed == 0 and current.spindle == 0, "reportIncomplete")
                    if status is not None:
                        unchanged(current, status)
                status = current
                taken = time.monotonic()
                captured = int(time.time())
                if cmd == STATUS:
                    break
            elif event.kind == "ack":
                check(cmd != STATUS, "badFrame")
                break
            elif event.kind == "setting":
                key, value = event.value
                check(cmd == b"$$\n", "badFrame")
                if key in SAFE_SETTINGS:
                    check(key not in settings, "badFrame")
                    settings[key] = value
            elif event.kind == "message":
                event.check_feedback()
                if event.value.startswith(
                    ("[VER:", "[OPT:", "[FIRMWARE:", "[GC:", "[AXS:", "[NEWOPT:")
                ):
                    check(len(metadata) < 16, "badFrame")
                    label = event.value.split(":", 1)[0]
                    check(not any(item.startswith(label + ":") for item in metadata), "badFrame")
                    check(
                        (cmd in (b"$I\n", b"$I+\n") and label != "[GC")
                        or (cmd == b"$G\n" and label == "[GC"),
                        "badFrame",
                    )
                    metadata.append(event.value)
                elif observe or (type(adapter) is Grbl and event.value.startswith("[MSG:")):
                    raise Problem("badFrame")
            else:
                raise Problem(
                    {"reset": "reset", "alarm": "alarm"}.get(event.kind, "controllerError")
                )
        else:
            check(not partial, "badFrame")
            raise Problem("timeout")
        if cmd in (b"$I\n", b"$I+\n"):
            families = [a for a in ADAPTERS.values() if a().identify(metadata)]
            check(len(families) == 1 and adapter.identify(metadata), "firmware")
        if readback and (
            cmd in (STATUS, b"$I\n", b"$I+\n")
            or (cmd == b"$$\n" and settings)
            or (cmd == b"$G\n" and any(item.startswith("[GC:") for item in metadata))
        ):
            readback.answered_query()
    if status is None:
        raise Problem("timeout")
    report: dict[str, Any] = {
        "protocol": adapter.family,
        "identity": identifiers(metadata, adapter),
        "settings": settings,
        "status": public_status(status),
        "captured": captured,
        "units": "mm" if settings.get(13) == 0 else "in" if settings.get(13) == 1 else None,
    }
    if observe:
        modes: list[str] = next(
            (line[4:-1].split() for line in report["identity"] if line.startswith("[GC:")), []
        )
        check(
            "M5" in modes
            and "M9" in modes
            and not set(modes).intersection({"M3", "M4", "M7", "M8"}),
            "reportIncomplete",
        )
        observe.sample(status, report["units"], taken)
        observe.follow(port, adapter, report, started, readback=readback)
    return report


def probe(
    profile: Profile,
    expected: dict[str, str],
    observe: Observation | None = None,
    *,
    status_only: bool = False,
) -> dict[str, Any]:
    check(profile.protocol in ADAPTERS, "profileMismatch")
    if status_only:
        check(not observe and profile.protocol == "grbl", "capability")
    if observe:
        check(profile.protocol == "grbl", "capability")
        check(not observe.stop.is_set(), "inspectionEnded", 409)
    check(
        expected in ports() and profile.port in (expected["path"], expected["device"]),
        "serialReview",
        409,
    )
    link = serial.Serial(
        port=None, baudrate=profile.baud, timeout=0.25, write_timeout=0.5, exclusive=True
    )
    readback = Readback(profile.baud)
    try:
        link.dtr = False
        link.rts = False
        link.port = profile.port
        check(not observe or not observe.stop.is_set(), "inspectionEnded", 409)
        with acquiring_port():
            link.open()
        if profile.protocol == "grbl":
            from openlaserpi.transport.grbl_channel import Channel

            def pulse() -> None:
                check(not observe or not observe.stop.is_set(), "inspectionEnded", 409)

            wire = Channel(link, pulse, lambda _: None)
            wire.readback = readback
            if status_only:
                state, shape = wire.read_only_status()
                return {"state": state, "shape": shape}
            wire._boot(2.0)
            check(not wire.buffer, "badFrame")
            check(not wire.lock_notice, "alarm", 409)
        return inspect(link, ADAPTERS[profile.protocol](), observe=observe, readback=readback)
    except Problem as exc:
        issue = readback.issue(exc)
        if issue is exc:
            raise
        raise issue from exc
    except (OSError, ValueError, serial.SerialException) as exc:
        raise Problem("linkLost", 503) from exc
    finally:
        link.close()
