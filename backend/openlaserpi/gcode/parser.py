"""Incremental, fail-closed 2D GRBL laser program interpreter.

All output coordinates are absolute machine millimetres. Rendering uses this
interpreter, too. Comments are never forwarded to the command scheduler.
"""

import math
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass

from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Arc, Block, Context, Point
from openlaserpi.gcode.program import CHANNEL, Program

TOKEN = re.compile(r"([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))")
PAREN = re.compile(r"\([^()]*\)")
SIMULATION_HEADER = re.compile(r";\s*OpenLaserPi\s+v\d+\s*/\s*simulation\s*/", re.I)
USB_HEADER = re.compile(r";\s*OpenLaserPi\s+v\d+\s*/\s*supervised\s+USB\s*/", re.I)
TARGET_HEADER = re.compile(r";\s*OLP-TARGET\b", re.I)
MAX_BLOCKS = 250_000
MAX_SECONDS = 7 * 24 * 3600
GROUPS: dict[str, set[float]] = {
    "motion": {0, 1, 2, 3},
    "distance": {90, 91},
    "units": {20, 21},
    "plane": {17},
    "feed": {94},
    "system": {54},
    "dwell": {4},
    "compensation": {40},
    "ij": {91.1},
}
MGROUPS: dict[str, set[float]] = {"spindle": {3, 4, 5}, "coolant": {8, 9}, "end": {2, 30}}
DEGREES = math.pi / 2


def sweep(start: float, end: float, cw: bool) -> float:
    angle = (start - end if cw else end - start) % math.tau
    return (-1 if cw else 1) * (angle if angle else math.tau)


def circular(a: Point, b: Point, words: dict[str, float], scale: float, cw: bool) -> Arc:
    x, y = a[:2]
    dx, dy = b[0] - x, b[1] - y
    radius_mode = "R" in words
    check(radius_mode ^ ("I" in words or "J" in words), "arc")
    if radius_mode:
        r = words["R"] * scale
        chord = math.hypot(dx, dy)
        check(chord > 1e-8 and 2 * abs(r) >= chord - 1e-9, "arc")
        h = math.sqrt(max(0.0, r * r - chord * chord / 4)) / chord
        if cw != (r < 0):
            h = -h
        i, j = dx / 2 - h * dy, dy / 2 + h * dx
    else:
        i, j = words.get("I", 0) * scale, words.get("J", 0) * scale
    radius = math.hypot(i, j)
    check(1e-6 < radius <= 100000 and abs(radius - math.hypot(dx - i, dy - j)) <= 0.001, "arc")
    start = math.atan2(-j, -i)
    end = math.atan2(dy - j, dx - i)
    angle = sweep(start, end, cw) if dx or dy else (-math.tau if cw else math.tau)
    # Only coincident XY coordinates explicitly request a full circle.
    if dx or dy:
        check(1e-12 < abs(angle) < math.tau - 1e-12, "arc")
    return Arc((x + i, y + j), radius, start, angle)


def extremes(block: Block) -> Iterator[tuple[float, float]]:
    yield block.start[0], block.start[1]
    yield block.end[0], block.end[1]
    if arc := block.arc:
        for i in range(4):
            angle = DEGREES * i
            distance = (angle - arc.start if arc.sweep > 0 else arc.start - angle) % math.tau
            if distance <= abs(arc.sweep) + 1e-12:
                yield (
                    arc.center[0] + math.cos(angle) * arc.radius,
                    arc.center[1] + math.sin(angle) * arc.radius,
                )


def tokenize(text: str) -> tuple[dict[str, float], dict[str, float]]:
    words: dict[str, float] = {}
    groups: dict[str, float] = {}
    pos = 0
    for m in TOKEN.finditer(text):
        check(m.start() == pos, "syntax")
        pos = m.end()
        char, number = m.groups()
        # Check the literal before binary conversion can erase a fractional
        # command, turn a tiny move into zero or round power down to the cap.
        digits = number.lstrip("+-").replace(".", "")
        check(len(digits) <= 12 and len(number.partition(".")[2]) <= 9, "precision")
        value = float(number)
        check(math.isfinite(value) and abs(value) <= 1e7, "invalid")
        if char in ("G", "M"):
            table = GROUPS if char == "G" else MGROUPS
            where = next((group for group, values in table.items() if value in values), None)
            if not where:
                raise Problem("unsupported")
            check(where not in groups, "modal")
            groups[where] = value
        else:
            check(char in "XYIJRFSPN", "unsupported")
            check(char not in words, "modal")
            if char == "N":
                check(value.is_integer() and value >= 0 and m.start() == 0, "syntax")
            words[char] = value
    check(pos == len(text), "syntax")
    return words, groups


@dataclass
class Parser:
    ctx: Context
    pos: Point
    scale: float = 0
    absolute: bool | None = None
    motion: int | None = None
    spindle: int = 5
    air: bool = False
    power: float = 0
    feed: float = 0
    end: bool = False
    moved: bool = False
    layer: str = ""

    def line(self, number: int, code: str) -> Block:
        check(not self.end, "afterEnd")
        words, groups = tokenize(code)
        check(set(words) != {"N"} or bool(groups), "syntax")
        if self.ctx.physical:
            # The USB sender forwards this exact normalized block. Exclude
            # commands whose semantics are outside the qualified XY subset.
            check(
                groups.get("distance", 90) == 90
                and groups.get("units", 21) == 21
                and groups.get("motion", 0) in (0, 1)
                and groups.get("spindle", 5) in (4, 5)
                and not (set(words) & {"I", "J", "R"})
                and words.get("P", 0) <= 1
                and words.get("N", 0) < 10_000_000,
                "usbSubset",
            )
            for word in TOKEN.finditer(code):
                letter, value = word.groups()
                digits = value.lstrip("+-").replace(".", "")
                places = len(value.partition(".")[2])
                check(len(digits) <= 8 and places <= 4, "precision")
                if letter in ("G", "M", "N", "S"):
                    check(places == 0 or letter == "G" and value == "91.1", "usbSubset")
        if "units" in groups:
            self.scale = 25.4 if groups["units"] == 20 else 1.0
        if "distance" in groups:
            self.absolute = groups["distance"] == 90
        if "motion" in groups:
            self.motion = int(groups["motion"])
        if "F" in words:
            check(self.scale, "missingMode")
            self.feed = words["F"] * self.scale
            check(0 < self.feed <= self.ctx.feed, "feed")
        if "S" in words:
            self.power = words["S"]
            check(0 <= self.power <= self.ctx.power, "power")
        if "spindle" in groups:
            self.spindle = int(groups["spindle"])
        if "coolant" in groups:
            self.air = groups["coolant"] == 8
            check(self.ctx.air or not self.air, "capability")
        target = self.pos
        geometry = bool(set(words) & set("XYIJR"))
        if not geometry and self.spindle == 3 and self.power > 0 and self.motion != 0:
            raise Problem("stationaryPower")
        # GRBL 1.1h rejects an arc with only centre words (error 26).
        # A modal selection on its own cannot define the missing endpoint.
        if self.motion in (2, 3) and (geometry or "motion" in groups):
            check("X" in words or "Y" in words, "arcEndpoint")
        arc = None
        dwell = 0.0
        speed = pwm = 0.0
        if "dwell" in groups:
            check(
                not geometry and "motion" not in groups and "P" in words and self.spindle == 5,
                "dwell",
            )
            dwell = words["P"]
            check(0 < dwell <= 60, "dwell")
        else:
            check("P" not in words, "unsupported")
        if "end" in groups:
            check(not geometry and self.spindle == 5 and not self.air, "unsafeEnd")
            self.end = True
        if geometry:
            check(
                self.absolute is not None and self.scale and self.motion is not None, "missingMode"
            )
            x, y, z = self.pos
            if "X" in words:
                x = (self.ctx.offset[0] if self.absolute else x) + words["X"] * self.scale
            if "Y" in words:
                y = (self.ctx.offset[1] if self.absolute else y) + words["Y"] * self.scale
            target = (x, y, z)
            if self.motion in (2, 3):
                arc = circular(self.pos, target, words, self.scale, self.motion == 2)
            else:
                check(not set(words) & set("IJR"), "arc")
            speed = self.ctx.feed if self.motion == 0 else self.feed
            check(speed > 0, "feed")
            if self.motion != 0 and self.spindle in (3, 4):
                pwm = self.power
            self.moved = self.moved or arc is not None or target != self.pos
        # In GRBL laser mode M3 can enable constant power with the head
        # stationary. G0 explicitly suppresses it, M4 depends on motion.
        if self.spindle == 3 and self.power > 0 and self.motion != 0:
            check(arc is not None or target != self.pos, "stationaryPower")
        if self.ctx.physical:
            if "end" in groups:
                check(not ("motion" in groups or "dwell" in groups), "usbSubset")
            if self.spindle == 4 and self.power > 0:
                check(
                    self.motion == 1 and self.ctx.physical.moves(self.pos, target),
                    "stationaryPower",
                )
            check("S" not in words or not self.power or self.spindle == 4, "usbSubset")
        if not arc and target == self.pos:
            pwm = 0.0
        block = Block(
            number,
            code,
            self.pos,
            target,
            speed,
            pwm,
            self.air,
            arc,
            dwell,
            self.layer,
            program_end=self.end,
            motion=self.motion,
            spindle=self.spindle,
        )
        for x, y in extremes(block):
            check(self.ctx.valid(x, y), "bounds")
        self.pos = target
        return block


def parse(lines: Iterable[str], ctx: Context, program: Program | None = None) -> Iterator[Block]:
    parser = Parser(ctx, ctx.position)
    count = 0
    seconds = 0.0
    number = 0
    needs_target = False
    matched = False
    try:
        for number, raw in enumerate(lines, 1):
            check(number <= MAX_BLOCKS * 2 and len(raw) <= 4096, "limit")
            check(
                raw.isascii() and all(32 <= ord(c) <= 126 or c in "\t\r\n" for c in raw), "syntax"
            )
            comment = raw.lstrip()
            # Preserve the simulation boundary even when a Studio export is
            # uploaded again under a new filename without its project metadata.
            # Comments can veto an operation, never authorize one.
            if ctx.physical and comment.startswith(";"):
                check(not SIMULATION_HEADER.match(comment), "simulationArtifact")
                if USB_HEADER.match(comment):
                    check(not count and not needs_target and not matched, "programTarget")
                    needs_target = True
                if TARGET_HEADER.match(comment):
                    check(
                        not count
                        and not matched
                        and ctx.physical.target
                        and comment.strip() == "; OLP-TARGET v1 " + ctx.physical.target,
                        "programTarget",
                    )
                    matched = True
                    needs_target = False
            if program is not None and not count and number <= 16 and comment.startswith(";"):
                program.header(comment)
            if comment.startswith("; OLP-LAYER "):
                parser.layer = comment[len("; OLP-LAYER ") :].strip()[:64]
            elif (
                comment.startswith(";")
                and len(comment) <= 64
                and (channel := CHANNEL.fullmatch(comment.strip()))
            ):
                parser.layer = channel[1].upper()
            before = raw.split(";", 1)[0].strip()
            code = PAREN.sub("", before).replace(" ", "").replace("\t", "").upper()
            if not code:
                continue
            check(not needs_target, "programTarget")
            check(len(code) <= 79, "lineLength")
            block = parser.line(number, code)
            count += 1
            seconds += block.duration
            check(count <= MAX_BLOCKS and seconds <= MAX_SECONDS, "limit")
            if program is not None:
                program.observe(
                    block,
                    parser.absolute,
                    parser.scale,
                    parser.spindle,
                    bool(parser.power and parser.spindle in (3, 4) and parser.motion != 0),
                )
            yield block
        check(parser.moved, "noMotion")
        check(parser.spindle == 5 and not parser.air, "unsafeEnd")
    except Problem as exc:
        exc.context["line"] = number
        raise
    except UnicodeError as exc:
        raise Problem("syntax", line=number + 1) from exc
