"""Machine-space geometry shared by preview, scheduling and simulation."""

from dataclasses import dataclass
from math import cos, dist, sin
from typing import TypeAlias

Point: TypeAlias = tuple[float, float, float]


@dataclass(frozen=True, slots=True)
class Arc:
    center: tuple[float, float]
    radius: float
    start: float
    sweep: float

    def at(self, fraction: float) -> tuple[float, float]:
        theta = self.start + self.sweep * fraction
        return (
            self.center[0] + self.radius * cos(theta),
            self.center[1] + self.radius * sin(theta),
        )


@dataclass(frozen=True, slots=True)
class Block:
    number: int
    code: str
    start: Point
    end: Point
    feed: float = 0
    pwm: float = 0
    air: bool = False
    arc: Arc | None = None
    dwell: float = 0
    layer: str = ""
    program_end: bool = False

    @property
    def length(self) -> float:
        return self.arc.radius * abs(self.arc.sweep) if self.arc else dist(self.start, self.end)

    @property
    def duration(self) -> float:
        return self.dwell + (60 * self.length / self.feed if self.feed else 0)

    def position(self, t: float) -> Point:
        if t >= 1:
            return self.end
        if self.arc:
            x, y = self.arc.at(t)
            return x, y, self.start[2]
        return (
            self.start[0] + (self.end[0] - self.start[0]) * t,
            self.start[1] + (self.end[1] - self.start[1]) * t,
            self.start[2] + (self.end[2] - self.start[2]) * t,
        )


@dataclass(frozen=True)
class Context:
    position: Point = (0.0, 0.0, 0.0)
    offset: Point = (0.0, 0.0, 0.0)
    width: float = 400
    height: float = 400
    feed: float = 6000
    power: int = 1000
    air: bool = True

    def valid(self, x: float, y: float) -> bool:
        return -1e-8 <= x <= self.width + 1e-8 and -1e-8 <= y <= self.height + 1e-8
