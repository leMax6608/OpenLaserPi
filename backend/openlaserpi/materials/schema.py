"""Portable material data. Every application copies processing settings."""

import json
from typing import Literal

from pydantic import Field, model_validator

from openlaserpi.configuration.profiles import Name, Profile, Protocol
from openlaserpi.core import PROFILES, Model, check
from openlaserpi.database.store import Store

Operation = Literal["cut", "line", "fill", "raster"]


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
    profileId: str = Field(default="", max_length=80)
    protocol: Protocol | None = None
    module: str = Field(default="", max_length=96)

    @property
    def feed(self) -> float:
        return self.speed * (60 if self.unit == "mm/s" else 1)

    def verify(self, profile: Profile, key: str) -> None:
        check(not self.profileId or self.profileId == key, "profileMismatch")
        check(not self.protocol or self.protocol == profile.protocol, "profileMismatch")
        check(not self.module or self.module == profile.module, "profileMismatch")
        check(profile.maxFeed and 0.01 <= self.feed <= profile.maxFeed, "feed")
        check(profile.maxPower is not None, "power")
        check(not self.air or profile.capabilities.air, "capability")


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
    favorite: bool = False
    settings: Process

    @model_validator(mode="after")
    def consistent(self):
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
