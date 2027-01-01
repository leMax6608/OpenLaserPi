"""Fixed read-only checks for the documented Grbl_Esp32 compatibility build.

Protocol evidence and firmware revision are recorded in docs/hardware/grbl-esp32.md.
The build label selects extra checks. It is not proof of board identity.
"""

import re
from typing import TypedDict

from openlaserpi.controllers.grbl import IdentityIssue, ReplyProblem
from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Point

BUILD = "1.1h.20220925"
CYCLES = tuple(f"Homing/Cycle{i}" for i in range(6))
AXES = ("X/Home/Mpos", "Y/Home/Mpos")
PWM = ("Spindle/PWM/Off", "Spindle/PWM/Min", "Spindle/PWM/Max")
CHANNELS = (
    "Radio/Mode",
    "Radio/State",
    "Spindle/Type",
    "Laser/FullPower",
    "Spindle/PWM/Invert",
    *PWM,
    "Spindle/PWM/Frequency",
    "Homing/Squared",
    *CYCLES,
    *AXES,
    "Air",
)


def queries(messages: list[str], firmware: str) -> tuple[str, ...]:
    if firmware != BUILD:
        return ()
    if messages != [f"[VER:{BUILD}:]", "[OPT:V,15,128]"]:
        raise ReplyProblem(IdentityIssue.ESP_BUILD, "firmware", 409)
    return CHANNELS


def parse_field(name: str, data: bytes) -> str:
    """Accept only the documented response for the outstanding named setting."""
    # Radio/State is a WebCommand returning a bare line, unlike a setting.
    if name == "Radio/State":
        check(data in (b"ON\n", b"ON\r\n", b"OFF\n", b"OFF\r\n"), "espReport", 409)
        return data.strip().decode("ascii")
    prefix = ("$" + name + "=").encode("ascii")
    check(name in CHANNELS and data.startswith(prefix), "espReport", 409)
    value = data[len(prefix) :].rstrip(b"\r\n")
    if name in CYCLES or name == "Homing/Squared":
        pattern = rb"X?Y?Z?A?B?C?"
    elif name == "Radio/Mode":
        pattern = rb"NONE|STA|AP|BT"
    elif name == "Spindle/Type":
        pattern = rb"[A-Z0-9_]{1,16}"
    elif name == "Laser/FullPower":
        pattern = rb"0|[1-9][0-9]{0,4}"
    elif name == "Spindle/PWM/Invert":
        pattern = rb"On|Off"
    else:
        pattern = rb"-?[0-9]{1,6}(?:\.[0-9]{1,3})?"
    check(re.fullmatch(pattern, value), "espReport", 409)
    return value.decode("ascii")


def validate(fields: dict[str, str], settings: dict[int, float], *, air: bool) -> None:
    """Enrollment and control require exclusive ownership on every verification."""
    problems = profile_checks(fields, settings)
    check(radio_exclusive(fields), "espRadio", 409)
    for problem in problems:
        check(False, problem, 409)
    if air:
        check("Air" in fields, "espAir", 409)
        duty = float(fields["Air"])
        check(duty.is_integer() and 0 < duty <= 500, "espAir", 409)


def radio_exclusive(fields: dict[str, str]) -> bool:
    """A configured Bluetooth interface needs fresh runtime evidence on every check."""
    mode = fields.get("Radio/Mode")
    state = fields.get("Radio/State")
    return (mode == "NONE" and state is None) or (mode == "BT" and state == "OFF")


PWM_FREQUENCIES = (1000, 3000)
PWM_TARGETS: dict[str, str | int] = {
    "Spindle/Type": "LASER",
    "Spindle/PWM/Invert": "Off",
    "Spindle/PWM/Off": 0,
    "Spindle/PWM/Min": 0,
    "Spindle/PWM/Max": 100,
    "Spindle/PWM/Frequency": " / ".join(map(str, PWM_FREQUENCIES)),
}


def profile_checks(fields: dict[str, str], settings: dict[int, float]) -> dict[str, list[str]]:
    """Distinguish malformed replies from control restrictions on a readable device."""
    optional = {"Air", "Radio/State"}
    check(set(fields) - optional == set(CHANNELS) - optional, "espReport", 409)
    for name in fields:
        value = fields[name]
        check(value.isascii() and len(value) <= 16, "espReport", 409)
        wire = f"{value}\n" if name == "Radio/State" else f"${name}={value}"
        check(parse_field(name, wire.encode("ascii")) == value, "espReport", 409)
    problems: dict[str, list[str]] = {}
    if not 0 < int(fields["Laser/FullPower"]) == settings[30] <= 10000:
        problems["espFullPower"] = ["Laser/FullPower"]
    mismatches = [
        key
        for key, target in PWM_TARGETS.items()
        if (
            float(fields[key]) not in PWM_FREQUENCIES
            if key == "Spindle/PWM/Frequency"
            else (fields[key] if isinstance(target, str) else float(fields[key])) != target
        )
    ]
    if mismatches:
        problems["espScale"] = mismatches
    if settings[22]:
        sequence = [fields[name] for name in CYCLES]
        if not (
            not fields["Homing/Squared"]
            and (sequence[:2] in (["XY", ""], ["X", "Y"], ["Y", "X"]))
            and not any(sequence[2:])
            and 0 < settings[27] <= min(settings[130], settings[131])
        ):
            problems["espHoming"] = ["Homing/Squared", *CYCLES]
    return problems


def travel(
    settings: dict[int, float], fields: dict[str, str], axis: int
) -> tuple[float, float, float]:
    """Firmware limits and post-pulloff machine position for one verified axis."""
    reference = float(fields[AXES[axis]])
    direction = 1 if int(settings[23]) & (1 << axis) else -1
    opposite = reference + direction * settings[130 + axis]
    return (
        min(reference, opposite),
        max(reference, opposite),
        reference + direction * settings[27],
    )


def home(settings: dict[int, float], fields: dict[str, str], position: Point) -> Point:
    return travel(settings, fields, 0)[2], travel(settings, fields, 1)[2], position[2]


class Review(TypedDict):
    controlIssues: dict[str, list[str]]
    powerTargets: dict[str, int | str]


class Rejection(Review):
    firmware: str
    settings: dict[int, float]
    named: dict[str, str]


def review(settings: dict[int, float], named: dict[str, str]) -> Review | None:
    """Describe simultaneous restrictions without granting a control capability."""
    if not {22, 27, 30, 130, 131}.issubset(settings):
        return None
    issues = profile_checks(named, settings)
    return {
        "controlIssues": issues,
        "powerTargets": {k: PWM_TARGETS[k] for k in issues.get("espScale", [])},
    }


def rejection(
    code: str, firmware: str, settings: dict[int, float], named: dict[str, str]
) -> Rejection | None:
    """Report only validated fields from the actual rejected identification."""
    if firmware != BUILD or code not in {
        "espScale",
        "espRadio",
        "espFullPower",
        "espHoming",
        "espAir",
        "usbSettings",
        "commissionChanged",
    }:
        return None
    try:
        extra = review(settings, named)
    except Problem:
        return None
    if not extra:
        return None
    keep = {"Radio/Mode", "Radio/State", "Laser/FullPower", *PWM_TARGETS}
    if "espHoming" in extra["controlIssues"]:
        keep.update(extra["controlIssues"]["espHoming"])
    return {
        "firmware": BUILD,
        "settings": {k: settings[k] for k in (30, 31, 32) if k in settings},
        "named": {k: v for k, v in named.items() if k in keep},
        "controlIssues": extra["controlIssues"],
        "powerTargets": extra["powerTargets"],
    }
