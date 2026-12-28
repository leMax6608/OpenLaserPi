"""Workshop presets, personal library visibility and per-account favorites."""

import json
from typing import Any

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import check, uid
from openlaserpi.database.store import Store
from openlaserpi.materials.schema import Recipe

# Legacy version 1 records did not have a personal field. Keep them shared.
VISIBLE = """
SELECT r.id,r.name,r.owner,r.kind,r.data,r.updated,r.revision,
       f.user IS NOT NULL AS starred
FROM records r
LEFT JOIN material_favorites f ON r.id=f.material AND f.user=?
WHERE r.kind='materials'
  AND (r.owner=? OR coalesce(json_extract(r.data,'$.personal'),0)=0)
"""


def present(row: dict[str, Any]) -> dict[str, Any]:
    data = json.loads(row["data"])
    data.setdefault("personal", False)
    data["favorite"] = bool(row.pop("starred"))
    row["data"] = data
    return row


def collection(db: Store, actor: str) -> list[dict[str, Any]]:
    return [
        present(row)
        for row in db.all(VISIBLE + " ORDER BY r.updated DESC,r.rowid DESC", actor, actor)
    ]


def get(db: Store, actor: str, key: str) -> dict[str, Any]:
    return present(db.get(VISIBLE + " AND r.id=?", actor, actor, key))


def validate(db: Store, data: Recipe) -> None:
    if data.settings.profileId:
        row = db.record("profiles", data.settings.profileId)
        profile = Profile.model_validate(row["data"])
        data.settings.check_revision(row["revision"])
        data.settings.profileRevision = row["revision"]
        if data.status == "untested":
            data.settings.validate_limits(profile, row["id"])
        else:
            data.settings.verify(profile, row["id"])
    else:
        check(0.01 <= data.settings.feed <= 100_000, "feed")


def _star(db: Store, actor: str, key: str, favorite: bool) -> None:
    if favorite:
        db.execute(
            "INSERT OR IGNORE INTO material_favorites(user,material) VALUES (?,?)", actor, key
        )
    else:
        db.execute("DELETE FROM material_favorites WHERE user=? AND material=?", actor, key)


def bookmark(db: Store, actor: str, key: str, favorite: bool) -> dict[str, Any]:
    with db.atomic():
        entry = get(db, actor, key)
        _star(db, actor, key, favorite)
        entry["data"]["favorite"] = favorite
        return entry


def add(db: Store, actor: str, entries: list[Recipe]) -> list[dict[str, Any]]:
    with db.atomic():
        return insert_in_transaction(db, actor, entries)


def insert_in_transaction(db: Store, actor: str, entries: list[Recipe]) -> list[dict[str, Any]]:
    if not db.db.in_transaction:
        raise RuntimeError("An active write transaction is required")
    count = db.get("SELECT count(*) n FROM records WHERE kind='materials'")["n"]
    check(count + len(entries) <= 500, "limit")
    result = []
    for data in entries:
        validate(db, data)
        key = uid()
        db.save("materials", key, data.name, {**data.model_dump(), "favorite": False}, actor)
        if data.favorite:
            _star(db, actor, key, True)
        result.append(get(db, actor, key))
    return result


def edit(db: Store, actor: str, key: str, revision: int, data: Recipe) -> dict[str, Any]:
    with db.atomic():
        row = get(db, actor, key)
        check(revision >= 1 and revision == row["revision"], "conflict", 409)
        # Changing visibility creates a new copy. Existing project references
        # and other operators' workshop records must remain stable.
        personal = row["data"]["personal"]
        if "personal" in data.model_fields_set:
            check(data.personal == personal, "materialScope", 409)
        validate(db, data)
        db.save(
            "materials",
            key,
            data.name,
            {**data.model_dump(), "favorite": False, "personal": personal},
            actor,
            revision,
        )
        if "favorite" in data.model_fields_set:
            _star(db, actor, key, data.favorite)
        return get(db, actor, key)


def delete(db: Store, actor: str, key: str, revision: int) -> None:
    with db.atomic():
        row = get(db, actor, key)
        check(row["revision"] == revision, "conflict", 409)
        db.execute("DELETE FROM records WHERE id=? AND kind='materials'", key)
        db.audit(actor, "materials.delete", key)
