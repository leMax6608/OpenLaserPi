"""Read-only FluidNC build identity, excluding device and network names."""

import re

from openlaserpi.controllers.grbl import Grbl

# The first field of a current VER report is the compatibility number.
# Retain the numeric FluidNC version only, excluding suffixes and machine data.
VERSION = re.compile(
    r"\[VER:\d{1,4}\.\d{1,8} FluidNC v?(\d{1,4}\.\d{1,8}\.\d{1,8})(?=[ :+-])[^\[\]]*:[^\[\]]*\]"
)
COMPACT = re.compile(r"\[VER:(\d{1,4}\.\d{1,8}\.\d{1,8}):FluidNC\]")


class FluidNC(Grbl):
    family = "fluidnc"
    max_axes = 6
    queries = (b"$I\n", b"$G\n")

    def build(self, line: str) -> str:
        match = VERSION.fullmatch(line) or COMPACT.fullmatch(line)
        return match[1] if match else ""

    def identify(self, lines: list[str]) -> bool:
        return bool(any(self.build(s) for s in lines))
