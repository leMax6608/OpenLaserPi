"""GRBL 1.1 XY evidence. No controller writes or hardware claims."""

import math
import re
from dataclasses import dataclass, field

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers import esp32
from openlaserpi.controllers.grbl import Grbl, IdentityIssue, ReplyProblem, Report, numbers
from openlaserpi.core import Problem, check, digest
from openlaserpi.gcode.model import Context, Point, Resolution
from openlaserpi.safety.commission import Installation, settings_digest

REQUIRED = {3, 10, 13, 20, 21, 22, 23, 27, 30, 31, 32, 100, 101, 110, 111, 120, 121, 130, 131}


def version(messages: list[str]) -> str:
    adapter = Grbl()
    values = [value for msg in messages if (value := adapter.build(msg))]
    if len(values) != 1 or sum(msg.startswith("[VER:") for msg in messages) != 1:
        raise ReplyProblem(IdentityIssue.VERSION, "firmware", 409)
    if not adapter.identify(messages):
        raise ReplyProblem(IdentityIssue.CONTROLLER, "firmware", 409)
    caps = [msg for msg in messages if msg.startswith("[OPT:")]
    if len(caps) != 1:
        raise ReplyProblem(IdentityIssue.OPTIONS, "reportIncomplete")
    match = re.fullmatch(r"\[OPT:([A-Za-z0-9+*.-]{1,40}),([0-9]{1,6}),([0-9]{1,6})\]", caps[0])
    if not match:
        raise ReplyProblem(IdentityIssue.OPTIONS, "usbSettings", 409)
    if "V" not in match[1]:
        raise ReplyProblem(IdentityIssue.VARIABLE, "usbSettings", 409)
    if int(match[2]) < 1 or int(match[3]) < 80:
        raise ReplyProblem(IdentityIssue.CAPACITY, "usbSettings", 409)
    return values[0]


def verify_modes(line: str, air: bool = False, *, ready: bool = False) -> None:
    check(line.startswith("[GC:") and line.endswith("]"), "badFrame")
    words = line[4:-1].split()
    fixed = {"G54", "G17", "G21", "G90", "G94", "M5", "M8" if air else "M9"}
    modes = {v for v in words if v.startswith(("G", "M"))}
    check(
        modes in (fixed | {"G0"}, fixed | {"G1"})
        and len(modes) == len([v for v in words if v.startswith(("G", "M"))]),
        "usbModes",
        409,
    )
    for prefix in ("F", "S", "T"):
        match = [v for v in words if v.startswith(prefix)]
        check(
            len(match) == 1 and re.fullmatch(r"[FST][0-9]+(?:\.[0-9]+)?", match[0]), "usbModes", 409
        )
        if prefix == "T":
            check(match[0] == "T0", "usbModes", 409)
        if prefix == "S" and ready:
            check(float(match[0][1:]) == 0, "usbModes", 409)
    check(len(words) == len(modes) + 3, "usbModes", 409)


def offsets(records: list[str]) -> Point:
    """Only the live G54 frame and temporary G92 offset can affect this subset."""
    values: dict[str, tuple[float, ...]] = {}
    seen = set()
    for line in records:
        check(line.startswith("[") and line.endswith("]"), "badFrame")
        key, sep, payload = line[1:-1].partition(":")
        check(
            sep
            and key in {"G54", "G55", "G56", "G57", "G58", "G59", "G28", "G30", "G92", "TLO", "PRB"}
            and key not in seen,
            "usbModes",
            409,
        )
        seen.add(key)
        if key == "PRB":
            payload, sep, flag = payload.rpartition(":")
            check(sep and flag in ("0", "1"), "badFrame")
        n = 1 if key == "TLO" else 3
        values[key] = numbers(payload, n, n)
    check({"G54", "G92", "TLO"} <= seen and values["TLO"] == (0.0,), "usbModes", 409)
    a, b = values["G54"], values["G92"]
    return (round(a[0] + b[0], 3), round(a[1] + b[1], 3), round(a[2] + b[2], 3))


class SettingProblem(Problem):
    """Fixed reason codes and setting numbers only. Never include a device reply."""

    def __init__(self, failures: dict[str, list[int]], *, missing: bool = False):
        self.failures = failures
        super().__init__(
            "reportIncomplete" if missing else "usbSettings",
            400 if missing else 409,
            settingIssues=failures,
        )


def validate_limits(settings: dict[int, float]) -> None:
    if absent := sorted(REQUIRED - settings.keys()):
        raise SettingProblem({"missing": absent}, missing=True)
    s = settings
    failures: dict[str, list[int]] = {}
    if s[13] != 0:
        failures["units"] = [13]
    if s[10] not in (1, 3):
        failures["status"] = [10]
    if s[32] != 1:
        failures["laser"] = [32]
    if s[31] != 0:
        failures["minimum"] = [31]
    if not (1 <= s[30] <= 65535 and float(s[30]).is_integer()):
        failures["scale"] = [30]
    if switches := [k for k in (20, 21, 22) if s[k] not in (0, 1)]:
        failures["switches"] = switches
    if s[20] and not s[22]:
        failures["soft"] = [20, 22]
    if masks := [k for k in (3, 23) if not (0 <= s[k] <= 7 and float(s[k]).is_integer())]:
        failures["direction"] = masks
    if s[22] and not 0 < s[27] <= min(s[130], s[131]):
        failures["pullOff"] = [27]
    for category, axes in (
        ("steps", (100, 101)),
        ("feed", (110, 111)),
        ("acceleration", (120, 121)),
    ):
        if invalid := [k for k in axes if not 1 <= s[k] <= 100000]:
            failures[category] = invalid
    if travel := [k for k in (130, 131) if not 0 < s[k] <= 5000]:
        failures["travel"] = travel
    if failures:
        raise SettingProblem(failures)


def validate_settings(settings: dict[int, float], profile: Profile) -> None:
    validate_limits(settings)
    s, caps = settings, profile.capabilities
    failures: dict[str, list[int]] = {}
    if s[30] != profile.maxPower:
        failures["profileScale"] = [30]
    if bool(s[22]) != caps.homing:
        failures["profileHoming"] = [22]
    if (caps.homing or s[21]) and not caps.limits:
        failures["profileLimits"] = [21, 22]
    if not 0 < (profile.width or 0) <= s[130]:
        failures["profileWidth"] = [130]
    if not 0 < (profile.height or 0) <= s[131]:
        failures["profileHeight"] = [131]
    if not profile.maxFeed or max(s[110], s[111]) != profile.maxFeed:
        failures["profileFeed"] = [110, 111]
    if failures:
        raise SettingProblem(failures)


def installation_ranges(
    settings: dict[int, float], profile: Profile, named: dict[str, str]
) -> list[tuple[float, float]] | None:
    """Possible lower corners for the measured bed. Never choose a physical datum."""
    validate_settings(settings, profile)
    esp = profile.firmware == esp32.BUILD
    if esp:
        esp32.validate(named, settings, air=profile.capabilities.air)
    else:
        check(not named, "espReport", 409)
    if not settings[20] and not (esp and settings[22]):
        return None
    result = []
    for axis, span in enumerate((profile.width, profile.height)):
        assert span is not None
        if esp:
            low, high, home = esp32.travel(settings, named, axis)
            # The post-homing position must also lie on the measured bed.
            bounds = (max(low, home - span), min(high - span, home))
        else:
            bounds = (-settings[130 + axis], -span)
        result.append(bounds)
    return result


def verified_window(
    settings: dict[int, float],
    record: Installation,
    profile: Profile,
    named: dict[str, str] | None = None,
) -> Resolution:
    validate_settings(settings, profile)
    check(record.settingsDigest == settings_digest(settings, named), "commissionChanged", 409)
    if profile.firmware == esp32.BUILD:
        fields = named or {}
        esp32.validate(fields, settings, air=profile.capabilities.air)
        if settings[20] or settings[22]:
            for axis, (lower, size) in enumerate(
                ((record.minX, profile.width), (record.minY, profile.height))
            ):
                low, high, home = esp32.travel(settings, fields, axis)
                top = lower + (size or 0)
                if not low <= lower <= top <= high:
                    raise SettingProblem({"window": [130 + axis]})
                if settings[22]:
                    check(lower <= home <= top, "espHoming", 409)
    elif named:
        check(False, "espReport", 409)
    elif settings[20]:
        # Standard GRBL soft limits occupy negative machine space. Never
        # guess a positive-space firmware modification from a profile.
        axes = [
            code
            for code, lower, span in (
                (130, record.minX, profile.width),
                (131, record.minY, profile.height),
            )
            if not (-settings[code] <= lower and lower + (span or 0) <= 0)
        ]
        if axes:
            raise SettingProblem({"window": axes})
    return Resolution(
        record.minX,
        record.minY,
        settings[100],
        settings[101],
        min(settings[110], settings[111]),
        digest("OpenLaserPi studio target v1 " + record.binding()),
    )


@dataclass(frozen=True)
class Evidence:
    firmware: str
    settings: dict[int, float]
    origin: Point
    report: Report
    named: dict[str, str] = field(default_factory=dict)

    def resolution(self, record: Installation, profile: Profile) -> Resolution:
        check(self.firmware == profile.firmware, "firmware", 409)
        return verified_window(self.settings, record, profile, self.named)

    def expected_home(self, start: Point) -> Point | None:
        if self.firmware == esp32.BUILD and self.settings[22]:
            return esp32.home(self.settings, self.named, start)
        return None


def stationary(report: Report, *, alarm: bool = False, air: bool = False) -> Point:
    check(
        report.state in (("Idle", "Alarm") if alarm else ("Idle",))
        and report.substate is None
        and not report.pins
        and report.feed == 0
        and report.spindle == 0
        and (
            (report.accessories or "") == ("F" if air else "")
            or air
            and "Ov" not in report.fields
            and not report.accessories
        )
        and report.machine
        and "MPos" in report.fields,
        "uncertain",
        409,
    )
    assert report.machine is not None
    return (report.machine[0], report.machine[1], report.machine[2])


def translated(point: tuple[float, ...], resolution: Resolution) -> Point:
    return round(point[0] - resolution.min_x, 3), round(point[1] - resolution.min_y, 3), point[2]


def context(profile: Profile, resolution: Resolution, position: Point, origin: Point) -> Context:
    check(
        profile.width and profile.height and profile.maxFeed and profile.maxPower,
        "commissionProfile",
    )
    ctx = Context(
        translated(position, resolution),
        translated(origin, resolution),
        profile.width or 0,
        profile.height or 0,
        min(resolution.feed, profile.maxFeed or 0),
        profile.maxPower or 0,
        profile.capabilities.air,
        resolution,
    )
    check(ctx.valid(*ctx.position[:2]), "bounds", 409)
    return ctx


def close_to(actual: Point, expected: Point, resolution: Resolution) -> None:
    for first, second, steps in zip(
        actual[:2], expected[:2], (resolution.steps_x, resolution.steps_y), strict=True
    ):
        check(
            math.isclose(first, second, abs_tol=0.0011 + 0.5 / steps, rel_tol=0),
            "positionChange",
            409,
        )
    check(actual[2] == expected[2], "positionChange", 409)
