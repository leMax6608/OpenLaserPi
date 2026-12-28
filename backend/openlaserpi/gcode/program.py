"""Program observations from the validated stream.

A matching header reports an untrusted authoring hint. No comment may set a
modal state, coordinate, input limit, approval or controller power scale.
"""

import re
from dataclasses import dataclass, field
from typing import Any

from openlaserpi.gcode.model import Block

VERSION = re.compile(r";\s*LightBurn\s+(\d{1,3}\.\d{1,3}(?:\.\d{1,5})?)", re.I)
PROFILE = re.compile(
    r";\s*GRBL device profile,\s*(current position|absolute coords|user origin)", re.I
)
ORIGIN = {"current position": "current", "absolute coords": "absolute", "user origin": "user"}
NUM = r"([+-]?\d{1,7}(?:\.\d{1,9})?)"
BOUNDS = re.compile(rf";\s*Bounds:\s*X{NUM}\s*Y{NUM}\s+to\s+X{NUM}\s*Y{NUM}", re.I)
CHANNEL = re.compile(r";\s*Layer\s+(C\d{2})", re.I)


@dataclass
class Program:
    version: str = ""
    origin: str = ""
    listed: list[float] | None = None
    ambiguous: bool = False
    absolute: set[bool] = field(default_factory=set)
    units: set[str] = field(default_factory=set)
    air: bool = False
    modes: set[int] = field(default_factory=set)
    feed_min: float = 0
    feed_max: float = 0
    s_min: float = 0
    s_max: float = 0
    start_dependent: bool = False
    explicit_x: bool = False
    explicit_y: bool = False

    def header(self, comment: str) -> None:
        if len(comment) > 200:
            return
        line = comment.rstrip()
        if match := VERSION.fullmatch(line):
            if self.version:
                self.ambiguous = True
            self.version = match[1]
        elif self.version:
            if match := PROFILE.fullmatch(line):
                if self.origin:
                    self.ambiguous = True
                self.origin = ORIGIN[match[1].lower()]
            elif match := BOUNDS.fullmatch(line):
                if self.listed is not None:
                    self.ambiguous = True
                bounds = [float(x) for x in match.groups()]
                if bounds[2] >= bounds[0] and bounds[3] >= bounds[1]:
                    self.listed = bounds

    def observe(self, b: Block, absolute: bool | None, scale: float, spindle: int, enabled: bool):
        self.air |= b.air
        # A first absolute command establishes only the axes that it names.
        # A relative path or the start of an emitting path can use unset axes.
        has_x, has_y = "X" in b.code, "Y" in b.code
        if not (has_x or has_y or b.arc):
            return
        self.absolute.add(bool(absolute))
        self.units.add("mm" if scale == 1 else "inch")
        if enabled and not (self.explicit_x and self.explicit_y):
            self.start_dependent = True
        if absolute:
            self.explicit_x |= has_x
            self.explicit_y |= has_y
        elif not (self.explicit_x and self.explicit_y):
            self.start_dependent = True
        if not b.pwm:
            return
        self.modes.add(spindle)
        self.feed_min = min(self.feed_min or b.feed, b.feed)
        self.feed_max = max(self.feed_max, b.feed)
        self.s_min = min(self.s_min or b.pwm, b.pwm)
        self.s_max = max(self.s_max, b.pwm)

    def report(self) -> dict[str, Any]:
        hint = None
        if self.version and not self.ambiguous:
            hint = {
                "name": "LightBurn",
                "version": self.version,
                "origin": self.origin or "unknown",
                "bounds": self.listed,
            }
        return {
            "header": hint,
            "units": "mixed" if len(self.units) > 1 else next(iter(self.units)),
            "distance": "mixed"
            if len(self.absolute) > 1
            else "absolute"
            if True in self.absolute
            else "relative",
            "air": self.air,
            "startDependent": self.start_dependent,
            "modes": sorted(self.modes),
            "markFeed": [self.feed_min, self.feed_max] if self.modes else None,
            "markS": [self.s_min, self.s_max] if self.modes else None,
        }
