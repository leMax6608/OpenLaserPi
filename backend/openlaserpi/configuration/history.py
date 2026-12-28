"""Version history for user profiles. No serial or selection authority."""

from typing import Any

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import check, compact_json, uid
from openlaserpi.database import revisions
from openlaserpi.database.store import Store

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


def history(db: Store, key: str) -> dict[str, Any]:
    current = db.record("profiles", key)
    return {
        "current": current,
        "previous": revisions.previous(db, key, current["revision"], Profile),
    }


def replace(
    db: Store, key: str, expected: int, actor: str, replacement: Profile | int
) -> dict[str, Any]:
    with db.atomic():
        if isinstance(replacement, int):
            row = db.get("SELECT revision FROM records WHERE id=? AND kind='profiles'", key)
            check(row["revision"] == expected, "conflict", 409)
            new = revisions.read(db, key, expected, replacement, Profile)
            event = "profile.restore"
        else:
            new = replacement
            event = "profile.edit"
        result = revisions.replace(db, "profiles", key, expected, new.model_dump(), actor)
        # Drop the associated observations when their profile version leaves history.
        db.execute(
            "DELETE FROM hardware_logs WHERE profile_id=? AND profile_revision<=?",
            key,
            expected - revisions.HISTORY_LIMIT,
        )
        db.audit(actor, event, key, f"v{replacement}" if isinstance(replacement, int) else "ok")
        return result


def remove(db: Store, key: str, expected: int, actor: str) -> None:
    with db.atomic():
        row = db.get("SELECT revision FROM records WHERE id=? AND kind='profiles'", key)
        check(row["revision"] == expected, "conflict", 409)
        db.execute("DELETE FROM records WHERE id=? AND kind='profiles'", key)
        db.audit(actor, "profile.delete", key)
