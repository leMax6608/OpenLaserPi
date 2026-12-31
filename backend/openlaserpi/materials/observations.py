"""Operator observations, kept apart from presets and machine approvals."""

import json
import sqlite3

from pydantic import Field, StrictInt

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Model, Problem, check, search_key, uid
from openlaserpi.database.store import Store, now
from openlaserpi.materials import library
from openlaserpi.materials.schema import Recipe

KEY = r"^[a-f0-9]{32}$"


class Observation(Model):
    revision: StrictInt = Field(ge=1)
    profile: str = Field(min_length=1, max_length=80)
    profileRevision: StrictInt = Field(ge=1)
    cell: str = Field(default="", pattern=r"^(?:[A-J](?:10|[1-9])|[1-9][0-9]?|100)?$")
    note: str = Field(default="", max_length=1000)
    capture: str | None = Field(default=None, pattern=KEY)
    job: str | None = Field(default=None, pattern=KEY)


def journal(db: Store, actor: str, key: str, profile: str, revision: int, offset: int):
    row = library.get(db, actor, key)
    check(0 <= offset <= 250, "invalid")
    items = db.all(
        """SELECT id,material_revision revision,profile_id profile,
        profile_revision profileRevision,profile_name profileName,created,
        cell,note,capture,has_photo hasPhoto,job,simulation
        FROM material_tests WHERE material_id=? ORDER BY created DESC,rowid DESC LIMIT 26 OFFSET ?""",
        key,
        offset,
    )
    recent = db.all(
        """SELECT id,name,finished FROM jobs WHERE state='completed'
        AND json_extract(profile,'$.id')=? AND json_extract(profile,'$.revision')=?
        ORDER BY finished DESC,rowid DESC LIMIT 25""",
        profile,
        revision,
    )
    return {
        "revision": row["revision"],
        "items": items[:25],
        "more": len(items) > 25,
        "jobs": recent,
    }


def record(db: Store, actor: str, key: str, entry: Observation):
    check(entry.note or entry.capture or entry.cell, "testResult")
    check(all(part.isprintable() for part in entry.note.split("\n")), "testResult")
    with db.atomic():
        row = library.get(db, actor, key)
        check(row["revision"] == entry.revision, "conflict", 409)
        recipe = Recipe.model_validate(row["data"])
        profile = db.record("profiles", entry.profile)
        check(profile["revision"] == entry.profileRevision, "profileRecheck", 409)
        recipe.settings.check_revision(entry.profileRevision)
        device = Profile.model_validate(profile["data"])
        recipe.settings.verify(device, entry.profile)
        if entry.job:
            db.get(
                """SELECT 1 FROM jobs WHERE id=? AND state='completed'
              AND json_extract(profile,'$.id')=? AND json_extract(profile,'$.revision')=?""",
                entry.job,
                entry.profile,
                entry.profileRevision,
            )
        if entry.capture:
            picture = db.get("SELECT job FROM captures WHERE id=?", entry.capture)
            check(not picture["job"] or picture["job"] == entry.job, "testCapture")
        check(
            db.get("SELECT count(*) n FROM material_tests WHERE material_id=?", key)["n"] < 250
            and db.get("SELECT count(*) n FROM material_tests")["n"] < 5000,
            "limit",
        )
        db.reserve(2048 + len(entry.note.encode()))
        identifier = uid()
        db.execute(
            """INSERT INTO material_tests
            (id,material_id,material_revision,profile_id,profile_revision,profile_name,created,cell,note,capture,job,has_photo,simulation)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            identifier,
            key,
            entry.revision,
            entry.profile,
            entry.profileRevision,
            device.name,
            now(),
            entry.cell,
            entry.note,
            entry.capture,
            entry.job,
            int(bool(entry.capture)),
            int(device.simulated),
        )
        db.audit(actor, "material.observation", key)
    return {"id": identifier}


def forget(db: Store, actor: str, key: str, identifier: str):
    with db.atomic():
        library.get(db, actor, key)
        check(
            db.execute(
                "DELETE FROM material_tests WHERE material_id=? AND id=?", key, identifier
            ).rowcount,
            "notFound",
            404,
        )
        db.audit(actor, "material.observation.remove", key)
    return {"ok": True}


def verify_workshop(db: sqlite3.Connection) -> None:
    """Check optional metadata while validating an installation snapshot."""
    for text, kind in db.execute("""SELECT tags,kind FROM project_labels l
                          LEFT JOIN records r ON r.id=l.project_id"""):
        try:
            tags = json.loads(text)
        except (ValueError, TypeError) as exc:
            raise Problem("integrity") from exc
        check(
            kind == "projects"
            and isinstance(tags, list)
            and len(tags) <= 12
            and all(
                isinstance(s, str)
                and 1 <= len(s) <= 48
                and s.isprintable()
                and s == s.strip()
                and "," not in s
                for s in tags
            )
            and len({search_key(s) for s in tags}) == len(tags),
            "integrity",
        )
    for result in db.execute("""SELECT t.material_revision,t.profile_id,t.profile_revision,t.cell,t.note,t.capture,t.job,t.has_photo,r.kind,r.revision,
                    c.id FROM material_tests t LEFT JOIN records r ON r.id=t.material_id
                    LEFT JOIN captures c ON c.id=t.capture"""):
        version, profile, rev, cell, note, capture, job, photo, kind, current, still = result
        try:
            entry = Observation(
                revision=version,
                profile=profile,
                profileRevision=rev,
                cell=cell,
                note=note,
                capture=capture,
                job=job,
            )
        except ValueError as exc:
            raise Problem("integrity") from exc
        check(
            kind == "materials"
            and current >= version
            and (photo or entry.cell or entry.note)
            and (capture is None or (photo and still == capture))
            and all(part.isprintable() for part in note.split("\n")),
            "integrity",
        )
