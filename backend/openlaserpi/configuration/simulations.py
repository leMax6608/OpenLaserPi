"""Create isolated virtual XY profiles and private, untested material copies.

This module has no machine or transport dependency. A model reference is a
documented rectangle for simulation. It grants no controller capabilities.
"""

from functools import lru_cache
from typing import Any, Literal
from urllib.parse import urlsplit

from pydantic import Field, StrictBool, StrictInt, field_validator

from openlaserpi.configuration import history
from openlaserpi.configuration.profiles import Name, Profile, Travel, builtin_profiles
from openlaserpi.core import PROFILES, Model, Problem, check
from openlaserpi.database.store import Store
from openlaserpi.materials import library
from openlaserpi.materials.schema import Recipe


class Frame(Model):
    id: str = Field(pattern=r"^[a-z0-9-]{1,60}$")
    name: Name
    watts: float = Field(gt=0, le=1000)
    width: Travel
    height: Travel
    url: str = Field(max_length=400)

    @field_validator("url")
    @classmethod
    def publication(cls, value: str) -> str:
        parsed = urlsplit(value)
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.query
            or parsed.fragment
            or "\\" in value
        ):
            raise ValueError("A public HTTPS source page is required")
        return value


class Reference(Model):
    version: Literal[1]
    manufacturer: Name
    models: list[Name] = Field(min_length=1, max_length=50)
    standardFrames: list[Frame] = Field(min_length=1, max_length=50)


@lru_cache(maxsize=1)
def catalog() -> tuple[Reference, ...]:
    return tuple(
        Reference.model_validate_json(path.read_bytes())
        for path in sorted((PROFILES / "references").glob("*.json"))
    )


def label_hints() -> list[dict[str, str | float]]:
    """Only printed identifiers. Frame travel and capabilities require separate review."""
    return [
        {"manufacturer": data.manufacturer, "model": frame.name, "watts": frame.watts}
        for data in catalog()
        for frame in data.standardFrames
        if frame.name in data.models
    ]


@lru_cache(maxsize=1)
def references() -> dict[tuple[str, str], list[Frame]]:
    result: dict[tuple[str, str], list[Frame]] = {}
    seen: set[str] = set()
    for data in catalog():
        for frame in data.standardFrames:
            if frame.id in seen:
                raise ValueError("Duplicate reference ID")
            seen.add(frame.id)
        for model in data.models:
            key = (data.manufacturer.casefold(), model.casefold())
            if key in result:
                raise ValueError("Ambiguous frame reference")
            result[key] = data.standardFrames
    return result


class Copy(Model):
    id: str = Field(pattern=r"^[a-zA-Z0-9._-]{1,96}$")
    revision: StrictInt = Field(ge=1)


class Simulation(Model):
    revision: StrictInt = Field(ge=1)
    name: Name
    area: Literal["profile", "reference", "custom"]
    reference: str = Field(default="", max_length=60)
    width: float = Field(strict=True, ge=0.001, le=5000)
    height: float = Field(strict=True, ge=0.001, le=5000)
    limits: Literal["profile", "virtual", "custom"]
    maxFeed: float = Field(strict=True, ge=1, le=100000)
    maxPower: StrictInt = Field(ge=1, le=65535)
    air: StrictBool
    presets: list[Copy] = Field(default_factory=list, max_length=50)
    confirm: StrictBool


def source(db: Store, key: str) -> tuple[Profile, int, list[Frame]]:
    row = db.record("profiles", key)
    profile = Profile.model_validate(row["data"])
    check(not profile.simulated, "profileMismatch", 409)
    return (
        profile,
        row["revision"],
        references().get((profile.manufacturer.casefold(), profile.model.casefold()), []),
    )


def options(db: Store, key: str) -> dict[str, Any]:
    _, revision, frames = source(db, key)
    virtual = builtin_profiles()["simulator"]
    return {
        "revision": revision,
        "frames": frames,
        "virtual": {"maxFeed": virtual.maxFeed, "maxPower": virtual.maxPower},
    }


def virtual_profile(db: Store, key: str, data: Simulation) -> tuple[Profile, Profile]:
    check(data.confirm, "invalid")
    original, rev, frames = source(db, key)
    check(rev == data.revision, "conflict", 409)
    variant = original.variant
    if data.area == "reference":
        match = next((frame for frame in frames if frame.id == data.reference), None)
        if match is None:
            raise Problem("profileMismatch", 409)
        check((data.width, data.height) == (match.width, match.height), "conflict", 409)
        variant = match.name
    else:
        check(not data.reference, "invalid")
        if data.area == "profile":
            check((data.width, data.height) == (original.width, original.height), "conflict", 409)
    base = builtin_profiles()["simulator"]
    if data.limits != "custom":
        limits = original if data.limits == "profile" else base
        check((data.maxFeed, data.maxPower) == (limits.maxFeed, limits.maxPower), "conflict", 409)
    # Construct from known virtual defaults. Never inherit a port, protocol,
    # physical input, firmware, calibration, user note or optical rating.
    draft = Profile.model_validate(
        {
            **base.model_dump(),
            "name": data.name,
            "manufacturer": original.manufacturer,
            "model": original.model,
            "variant": variant,
            "module": "",
            "width": data.width,
            "height": data.height,
            "maxFeed": data.maxFeed,
            "maxPower": data.maxPower,
            "capabilities": {**base.capabilities.model_dump(), "air": data.air},
        }
    )
    check(draft.simulated and not draft.port and draft.axes == "XY", "integrity")
    return original, draft


def derive(db: Store, actor: str, key: str, data: Simulation) -> dict[str, Any]:
    with db.atomic():
        original, profile = virtual_profile(db, key, data)
        check(len({ref.id for ref in data.presets}) == len(data.presets), "invalid")
        created = history.insert_in_transaction(db, profile, actor)
        copies = []
        for ref in data.presets:
            row = library.get(db, actor, ref.id)
            check(row["revision"] == ref.revision, "conflict", 409)
            recipe = Recipe.model_validate(row["data"])
            settings = recipe.settings
            check(settings.profileId == key, "profileMismatch", 409)
            settings.check_revision(data.revision)
            settings.validate_limits(original, key)
            recipe.name = recipe.name[:82].rstrip() + " · Simulation"
            recipe.personal = True
            recipe.status = "untested"
            recipe.favorite = False
            settings.profileId = created["id"]
            settings.profileRevision = created["revision"]
            settings.protocol = "simulator"
            settings.module = ""
            settings.preset = ""
            settings.verify(profile, created["id"])
            copies.append(recipe)
        saved = library.insert_in_transaction(db, actor, copies) if copies else []
        db.audit(actor, "profile.simulate", created["id"])
        return {"profile": created, "presets": [item["id"] for item in saved]}
