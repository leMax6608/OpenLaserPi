"""Portable material data. Every application copies processing settings."""

import json
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from pydantic import Field, StrictBool, StrictInt, model_validator

from openlaserpi.configuration.profiles import Name, Profile, Protocol
from openlaserpi.core import PROFILES, Model, check
from openlaserpi.database.store import Store

Operation = Literal["cut", "line", "fill", "raster"]


def pwm(percent: float, maximum: int) -> int:
    return int((Decimal(str(percent)) * maximum / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


class Stock(Model):
    """Provenance kept with copied project settings, never a live foreign key."""

    id: str = Field(pattern=r"^[a-zA-Z0-9._-]{1,96}$")
    revision: int = Field(ge=1)
    category: Name
    variant: str = Field(default="", max_length=96)
    thickness: float = Field(ge=0, le=500)
    supplier: str = Field(default="", max_length=128)


class Process(Model):
    operation: Operation
    speed: float = Field(gt=0, le=100000)
    unit: Literal["mm/min", "mm/s"] = "mm/min"
    power: float = Field(ge=0, le=100)
    passes: int = Field(default=1, ge=1, le=20)
    air: bool = False
    interval: float = Field(default=0.25, ge=0.025, le=10)
    direction: Literal["forward", "reverse", "alternate"] = "forward"
    optimize: bool = False
    mode: Literal["gray", "threshold", "dither"] = "gray"
    threshold: int = Field(ge=0, le=255, default=128)
    invert: bool = False
    preset: str = Field(default="", max_length=96)
    stock: Stock | None = None
    profileId: str = Field(default="", max_length=80)
    profileRevision: StrictInt | None = Field(default=None, ge=1, le=2147483647)
    protocol: Protocol | None = None
    module: str = Field(default="", max_length=96)

    @model_validator(mode="after")
    def binding(self):
        if self.profileRevision is not None and not self.profileId:
            raise ValueError("A revision needs a machine profile")
        return self

    def check_revision(self, revision: int) -> None:
        # Legacy profile-specific settings were saved without a version. They
        # can only be reused automatically against the first profile version.
        if self.profileId:
            check((self.profileRevision or 1) == revision, "profileRecheck", 409)

    @property
    def feed(self) -> float:
        return self.speed * (60 if self.unit == "mm/s" else 1)

    def validate_limits(self, profile: Profile, key: str) -> None:
        """Check known restrictions, including for drafts on incomplete profiles."""
        check(not self.profileId or self.profileId == key, "profileMismatch")
        check(not self.protocol or self.protocol == profile.protocol, "profileMismatch")
        check(not self.module or self.module == profile.module, "profileMismatch")
        check(0.01 <= self.feed <= (profile.maxFeed or 100_000), "feed")
        check(not self.air or profile.capabilities.air, "capability")
        if profile.maxPower and self.power:
            check(pwm(self.power, profile.maxPower) > 0, "powerResolution")

    def verify(self, profile: Profile, key: str) -> None:
        self.validate_limits(profile, key)
        check(profile.maxFeed is not None, "feed")
        check(profile.maxPower is not None, "power")


class Recipe(Model):
    version: Literal[1]
    name: Name
    description: str = Field(default="", max_length=400)
    category: Name
    variant: str = Field(default="", max_length=96)
    thickness: float = Field(ge=0, le=500)
    supplier: str = Field(default="", max_length=128)
    notes: str = Field(default="", max_length=1000)
    source: str = Field(default="", max_length=180)
    status: Literal["illustrative", "untested", "tested"] = "untested"
    personal: StrictBool = False
    favorite: StrictBool = False
    settings: Process

    @model_validator(mode="after")
    def consistent(self):
        if self.settings.stock is not None:
            raise ValueError("Material presets cannot reference another material")
        if self.status == "tested" and not self.notes:
            raise ValueError("Record the test conditions")
        return self


class Collection(Model):
    version: Literal[1]
    presets: list[Recipe] = Field(min_length=1, max_length=100)


def seed_recipes(db: Store) -> None:
    if db.setting("presetsSeeded", False):
        return
    initial = Collection.model_validate(
        json.loads((PROFILES / "materials" / "examples.json").read_text())
    )
    with db.atomic():
        for recipe in initial.presets:
            db.save(
                "materials",
                "example-" + recipe.settings.operation,
                recipe.name,
                recipe.model_dump(),
                "system",
            )
        db.set("presetsSeeded", True)
