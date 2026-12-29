"""Optional operator-declared expectations for one immutable program.

The preview epoch binds the queue operation to the observed state. Placement
is an extra precondition on the normal safety checks, never a request to move.
"""

from typing import Annotated, Any

from pydantic import Field, StrictBool, ValidationError, model_validator

from openlaserpi.core import Model, Problem, check
from openlaserpi.gcode.model import Context, Point
from openlaserpi.projects.schema import Sheet

Maximum = Annotated[int, Field(strict=True, ge=1, le=65535)]


class ExportReview(Model):
    sValueMax: Maximum | None = None
    pinStart: StrictBool = False

    @model_validator(mode="after")
    def configured(self):
        if self.sValueMax is None and not self.pinStart:
            raise ValueError("No review constraints")
        return self

    def bind(self, ctx: Context, key: str, revision: int):
        expected = Expectations(
            sValueMax=self.sValueMax,
            placement=Placement(
                profile=key, revision=revision, position=ctx.position, offset=ctx.offset
            )
            if self.pinStart
            else None,
        )
        expected.verify(ctx, key, revision)
        return expected.model_dump(mode="json")


class Placement(Model):
    profile: str = Field(min_length=1, max_length=96)
    revision: int = Field(ge=1, strict=True)
    position: Point
    offset: Point


class Expectations(Model):
    sValueMax: Maximum | None
    placement: Placement | None

    def verify(self, ctx: Context, key: str, revision: int) -> None:
        check(self.sValueMax is not None or self.placement, "integrity", 409)
        check(self.sValueMax is None or self.sValueMax == ctx.power, "exportScale", 409)
        if p := self.placement:
            check(
                (p.profile, p.revision, p.position, p.offset)
                == (key, revision, ctx.position, ctx.offset),
                "exportPlacement",
                409,
            )


def measured_sheet(source: Any) -> Sheet | None:
    """Read the extra restriction on Studio files, including archived copies."""
    check(isinstance(source, dict), "integrity", 409)
    if "sheet" not in source:
        return None
    try:
        return Sheet.model_validate(source["sheet"])
    except ValidationError as exc:
        raise Problem("integrity", 409) from exc


def compare(review: Any, ctx: Context, key: str, revision: int) -> None:
    try:
        Expectations.model_validate(review).verify(ctx, key, revision)
    except ValidationError as exc:
        raise Problem("integrity", 409) from exc
