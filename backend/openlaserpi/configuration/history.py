"""Version history for user profiles. No serial or selection authority."""

from typing import Any

from pydantic import ValidationError

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Problem, check, compact_json, digest, uid
from openlaserpi.database.store import Store

HISTORY_LIMIT = 10
PROFILE_LIMIT = 200


def save_new(db: Store, profile: Profile, actor: str) -> dict[str, Any]:
    with db.atomic():
        return insert_in_transaction(db, profile, actor)


def insert_in_transaction(db: Store, profile: Profile, actor: str) -> dict[str, Any]:
    if not db.db.in_transaction:
        raise RuntimeError("An active write transaction is required")
    count = db.get("SELECT count(*) n FROM records WHERE kind='profiles'")["n"]
    check(count < PROFILE_LIMIT, "limit")
    key = uid()
    db.reserve(len(compact_json(profile.model_dump())))
    result = db.save("profiles", key, profile.name, profile.model_dump(), actor)
    db.audit(actor, "profile.create", key)
    return result


def validated(row: dict[str, Any]) -> Profile:
    check(isinstance(row["data"], str) and digest(row["data"]) == row["checksum"], "integrity")
    try:
        return Profile.model_validate_json(row["data"])
    except ValidationError as exc:
        raise Problem("integrity") from exc


def history(db: Store, key: str) -> dict[str, Any]:
    current = db.record("profiles", key)
    rows = db.all(
        "SELECT * FROM profile_history WHERE profile=? ORDER BY revision DESC LIMIT ?",
        key,
        HISTORY_LIMIT,
    )
    return {
        "current": current,
        "previous": [
            {
                "revision": r["revision"],
                "updated": r["updated"],
                "data": validated(r).model_dump(),
            }
            for r in rows
        ],
    }


def replace(
    db: Store, key: str, expected: int, actor: str, replacement: Profile | int
) -> dict[str, Any]:
    """Record the previous data and advance the revision in a single transaction."""
    with db.atomic():
        old = db.get(
            "SELECT revision,data,updated FROM records WHERE id=? AND kind='profiles'", key
        )
        check(old["revision"] == expected, "conflict", 409)
        if isinstance(replacement, int):
            row = db.get(
                "SELECT data,checksum FROM profile_history WHERE profile=? AND revision=?",
                key,
                replacement,
            )
            new = validated(row)
            event = "profile.restore"
        else:
            new = replacement
            event = "profile.edit"
        data = new.model_dump()
        db.reserve(len(compact_json(data)) + len(old["data"]))
        db.execute(
            "INSERT INTO profile_history(profile,revision,updated,data,checksum) VALUES(?,?,?,?,?)",
            key,
            expected,
            old["updated"],
            old["data"],
            digest(old["data"]),
        )
        db.execute(
            "DELETE FROM profile_history WHERE profile=? AND revision<=?",
            key,
            expected - HISTORY_LIMIT,
        )
        result = db.save("profiles", key, new.name, data, actor, expected)
        db.audit(actor, event, key, f"v{replacement}" if isinstance(replacement, int) else "ok")
        return result


def remove(db: Store, key: str, expected: int, actor: str) -> None:
    with db.atomic():
        row = db.get("SELECT revision FROM records WHERE id=? AND kind='profiles'", key)
        check(row["revision"] == expected, "conflict", 409)
        db.execute("DELETE FROM records WHERE id=? AND kind='profiles'", key)
        db.audit(actor, "profile.delete", key)
