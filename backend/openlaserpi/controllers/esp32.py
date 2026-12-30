"""Fixed read-only checks for the documented Grbl_Esp32 compatibility build.

Protocol evidence and firmware revision are recorded in docs/hardware/grbl-esp32.md.
The build label selects extra checks. It is not proof of board identity.
"""

import re

from openlaserpi.controllers.grbl import IdentityIssue, ReplyProblem
from openlaserpi.core import check
from openlaserpi.gcode.model import Point

BUILD = "1.1h.20220925"
CYCLES = tuple(f"Homing/Cycle{i}" for i in range(6))
AXES = ("X/Home/Mpos", "Y/Home/Mpos")
PWM = ("Spindle/PWM/Off", "Spindle/PWM/Min", "Spindle/PWM/Max")
CHANNELS = (
    "Radio/Mode",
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
    validate_profile(fields, settings, air=air)
    check(fields["Radio/Mode"] == "NONE", "espRadio", 409)


def validate_profile(fields: dict[str, str], settings: dict[int, float], *, air: bool) -> None:
    """Check survey values without granting permission to operate a controller."""
    check(set(fields) - {"Air"} == set(CHANNELS) - {"Air"}, "espReport", 409)
    check(not air or "Air" in fields, "espAir", 409)
    for name in fields:
        value = fields[name]
        check(value.isascii() and len(value) <= 16, "espReport", 409)
        check(parse_field(name, f"${name}={value}".encode("ascii")) == value, "espReport", 409)
    # This firmware's laser driver clamps to Laser/FullPower independently of $30.
    check(0 < int(fields["Laser/FullPower"]) == settings[30] <= 10000, "espFullPower", 409)
    check(
        fields["Spindle/Type"] == "LASER"
        and fields["Spindle/PWM/Invert"] == "Off"
        and tuple(float(fields[k]) for k in PWM) == (0, 0, 100)
        and float(fields["Spindle/PWM/Frequency"]) == 1000,
        "espScale",
        409,
    )
    if settings[22]:
        # Permit one XY cycle or separate X and Y cycles. Nothing on other axes.
        sequence = [fields[name] for name in CYCLES]
        check(
            not fields["Homing/Squared"]
            and (sequence[:2] in (["XY", ""], ["X", "Y"], ["Y", "X"]))
            and not any(sequence[2:])
            and 0 < settings[27] <= min(settings[130], settings[131]),
            "espHoming",
            409,
        )
    if air:
        duty = float(fields["Air"])
        check(duty.is_integer() and 0 < duty <= 500, "espAir", 409)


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
