"""Versioned configuration. A profile describes limits, never trusted attestation."""

import json
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from openlaserpi.core import PROFILES, Model
from openlaserpi.database.store import Store

Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=96, pattern=r"^[^\x00-\x1f/\\]+$"
    ),
]
Language = Literal["en", "de"]
Theme = Literal["system", "light", "dark"]
Role = Literal["admin", "operator", "monitor"]
Protocol = Literal["simulator", "grbl", "grblhal", "fluidnc"]
Baud = Literal[9600, 19200, 38400, 57600, 115200, 230400, 250000]
Travel = Annotated[float, Field(gt=0, le=5000)]


class Capabilities(Model):
    homing: bool = False
    limits: bool = False
    air: bool = False
    rotary: bool = False
    door: bool = False
    localEnable: bool = False
    emergencyStop: bool = False


class Profile(Model):
    version: Literal[1]
    name: Name
    manufacturer: Name
    model: Name
    variant: str = Field(default="", max_length=100)
    protocol: Protocol
    firmware: str = Field(default="", max_length=100)
    port: str = Field(default="", max_length=250)
    baud: Baud = 115200
    width: Travel | None = None
    height: Travel | None = None
    maxFeed: float | None = Field(default=None, ge=1, le=100000)
    maxPower: int | None = Field(default=None, ge=1, le=65535)
    watts: float | None = Field(default=None, gt=0, le=1000)
    module: str = Field(default="", max_length=96)
    axes: Literal["XY", "XYZ", "XYA"] = "XY"
    zTravel: Travel | None = None
    origin: Literal["bottom-left", "top-left", "bottom-right", "top-right", "unknown"] = "unknown"
    xDirection: Literal[-1, 1] = 1
    yDirection: Literal[-1, 1] = 1
    capabilities: Capabilities = Field(default_factory=Capabilities)
    notes: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def consistent(self):
        if self.protocol == "simulator":
            if (
                None in (self.width, self.height, self.maxFeed, self.maxPower)
                or self.port
                or self.origin != "bottom-left"
                or self.xDirection != 1
                or self.yDirection != 1
            ):
                raise ValueError("Invalid simulator geometry")
            if self.axes == "XYZ" and not self.zTravel:
                raise ValueError("Missing axis travel")
            if (self.axes == "XYA") != self.capabilities.rotary:
                raise ValueError("Rotary capability mismatch")
        return self

    @property
    def simulated(self) -> bool:
        return self.protocol == "simulator"


def builtin_profiles() -> dict[str, Profile]:
    return {
        path.stem: Profile.model_validate(json.loads(path.read_text()))
        for path in sorted((PROFILES / "machines").glob("*.json"))
    }


def seed_profiles(db: Store) -> None:
    for key, profile in builtin_profiles().items():
        if key == "simulator" and not db.one("SELECT 1 FROM records WHERE id=?", key):
            db.save("profiles", key, profile.name, profile.model_dump(), "system")
