"""Shared work-coordinate planning for output-off XY positioning."""

from typing import Annotated

from pydantic import ConfigDict, Field

from openlaserpi.core import Model, check
from openlaserpi.gcode.model import Context, Point

Distance = Annotated[float, Field(gt=0, le=5000, multiple_of=0.0001)]
Coordinate = Annotated[float, Field(ge=-5000, le=5000, multiple_of=0.0001)]
TARGETED = ("moveTo", "dryFrame")


class TravelTarget(Model):
    """Absolute work coordinates in millimetres. Rectangles start at the lower left."""

    model_config = ConfigDict(frozen=True, strict=True)
    x: Coordinate
    y: Coordinate
    width: Distance | None = None
    height: Distance | None = None


def rectangle(a: float, b: float, c: float, d: float, z: float) -> list[Point]:
    check(a <= c and b <= d and (c > a or d > b), "bounds")
    return [(a, b, z), (c, b, z), (c, d, z), (a, d, z), (a, b, z)]


def plan_target(kind: str, ctx: Context, target: TravelTarget | None) -> list[Point]:
    check(target is not None and kind in TARGETED, "invalid")
    assert target is not None
    ox, oy, _ = ctx.offset
    z = ctx.position[2]
    # The controller receives four decimals. Keep the work-to-bed transform
    # stable across binary sums, including a negative work coordinate.
    x, y = round(ox + target.x, 10), round(oy + target.y, 10)
    if kind == "moveTo":
        check(target.width is None and target.height is None, "invalid")
        check((x, y) != ctx.position[:2], "targetHere", 409)
        points = [(x, y, z)]
    else:
        check(target.width and target.height, "invalid")
        assert target.width and target.height
        right, top = round(x + target.width, 10), round(y + target.height, 10)
        points = rectangle(x, y, right, top, z)
    check(all(ctx.valid(px, py) for px, py, _ in points), "bounds")
    return points
