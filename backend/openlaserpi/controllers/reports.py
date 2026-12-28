"""Parse selected response records without a transport, storage or control capability."""

import re
from typing import Any

from openlaserpi.controllers.fluidnc import FluidNC
from openlaserpi.controllers.grbl import Grbl
from openlaserpi.controllers.grblhal import GrblHAL
from openlaserpi.core import Problem, check

# An M115 capability flag describes the firmware build, never a proven safety chain.
MARLIN_FLAGS = {
    "MOTION_MODES",
    "ARCS",
    "AUTOREPORT_POS",
    "SERIAL_XON_XOFF",
    "EMERGENCY_PARSER",
    "HOST_ACTION_COMMANDS",
}
GRBL_VALUES = {13, 20, 21, 22, 30, 31, 32, 110, 111, 130, 131}
VERSION = re.compile(r"\d{1,4}(?:\.\d{1,8}){1,3}[a-z]?(?:\.\d{1,8})?")


def marlin(lines: list[str]) -> dict[str, Any]:
    flags: dict[str, bool] = {}
    seen: set[str] = set()
    version = ""
    for line in lines:
        if line.startswith("FIRMWARE_NAME:Marlin "):
            name = line.removeprefix("FIRMWARE_NAME:Marlin ").split()[0]
            check(not version and VERSION.fullmatch(name), "reportFormat")
            version = name
        elif pair := re.fullmatch(r"Cap:([A-Z][A-Z0-9_]{0,63}):([01])", line):
            k, val = pair.groups()
            check(k not in seen, "reportFormat")
            seen.add(k)
            if k in MARLIN_FLAGS:
                flags[k] = val == "1"
        else:
            check(line == "ok", "reportFormat")
    check(version, "reportFormat")
    return {"protocol": "marlin", "version": version, "capabilities": flags, "settings": {}}


def review(text: str) -> dict[str, Any]:
    """Accept response-only ASCII. No raw fields, machine names or device IDs leave this parser."""
    check(0 < len(text) <= 32768 and text.isascii(), "reportFormat")
    check(all(32 <= ord(ch) <= 126 or ch in "\r\n" for ch in text), "reportFormat")
    lines = [s.strip() for s in text.splitlines() if s.strip()]
    check(0 < len(lines) <= 256 and all(len(s) <= 512 for s in lines), "reportFormat")
    if any(line.startswith("FIRMWARE_NAME:") for line in lines):
        return marlin(lines)
    families = [a for a in (Grbl(), GrblHAL(), FluidNC()) if a.identify(lines)]
    check(len(families) == 1, "reportFormat")
    adapter = families[0]
    version = ""
    seen: set[str] = set()
    settings: dict[int, float] = {}
    for line in lines:
        try:
            record = adapter.parse(line.encode("ascii"))
        except Problem as exc:
            # This input is an offline text file. Do not report a live controller fault.
            raise Problem("reportFormat") from exc
        if record.kind == "message":
            label = line.split(":", 1)[0]
            check(
                label in ("[VER", "[OPT", "[FIRMWARE", "[GC") and label not in seen, "reportFormat"
            )
            seen.add(label)
            if label == "[VER":
                version = adapter.build(line)
                check(version, "reportFormat")
        elif record.kind == "setting":
            k, value = record.value
            check(adapter.family == "grbl" and k not in settings, "reportFormat")
            if k in GRBL_VALUES:
                check(
                    value >= 0 and (k not in {13, 20, 21, 22, 32} or value in {0, 1}),
                    "reportFormat",
                )
                settings[k] = value
        else:
            check(record.kind == "ack", "reportFormat")
    return {
        "protocol": adapter.family,
        "version": version,
        "settings": settings,
        "capabilities": {},
    }
