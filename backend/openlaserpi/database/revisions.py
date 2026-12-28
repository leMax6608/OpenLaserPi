"""Bounded snapshots, shared by profile and material services after access checks."""

from typing import Any, Literal, TypeVar

from pydantic import Field, StrictBool, StrictInt, ValidationError

from openlaserpi.core import Model, Problem, check, compact_json, digest
from openlaserpi.database.store import Store

HISTORY_LIMIT = 10
T = TypeVar("T", bound=Model)


class Restore(Model):
    revision: StrictInt = Field(ge=1, le=2_147_483_647)
    source: StrictInt = Field(ge=1, le=2_147_483_647)
    confirm: StrictBool

    def check_request(self) -> None:
        check(self.confirm and self.source < self.revision, "invalid")


def validated(row: dict[str, Any], model: type[T]) -> T:
    check(isinstance(row["data"], str) and digest(row["data"]) == row["checksum"], "integrity")
    try:
        return model.model_validate_json(row["data"])
    except ValidationError as exc:
        raise Problem("integrity") from exc


def previous(db: Store, key: str, current: int, model: type[T]) -> list[dict[str, Any]]:
    rows = db.all(
        "SELECT * FROM record_history WHERE record_id=? ORDER BY revision DESC LIMIT ?",
        key,
        HISTORY_LIMIT + 1,
    )
    versions = []
    for row in rows:
        check(0 < current - row["revision"] <= HISTORY_LIMIT, "integrity")
        versions.append(
            {
                "revision": row["revision"],
                "updated": row["updated"],
                "data": validated(row, model).model_dump(),
            }
        )
    return versions


def read(db: Store, key: str, current: int, source: int, model: type[T]) -> T:
    row = db.get(
        "SELECT data,checksum FROM record_history WHERE record_id=? AND revision=?",
        key,
        source,
    )
    check(0 < current - source <= HISTORY_LIMIT, "integrity")
    return validated(row, model)


def replace(
    db: Store,
    kind: Literal["profiles", "materials"],
    key: str,
    expected: int,
    data: dict[str, Any],
    actor: str,
) -> dict[str, Any]:
    """Take a snapshot and apply the reviewed edit in the caller's transaction."""
    if not db.db.in_transaction:
        raise RuntimeError("An active write transaction is required")
    old = db.get("SELECT revision,data,updated FROM records WHERE id=? AND kind=?", key, kind)
    check(old["revision"] == expected, "conflict", 409)
    db.reserve(len(compact_json(data)) + len(old["data"]))
    db.execute(
        "INSERT INTO record_history(record_id,revision,updated,data,checksum) VALUES(?,?,?,?,?)",
        key,
        expected,
        old["updated"],
        old["data"],
        digest(old["data"]),
    )
    db.execute(
        "DELETE FROM record_history WHERE record_id=? AND revision<=?",
        key,
        expected - HISTORY_LIMIT,
    )
    return db.save(kind, key, data["name"], data, actor, expected)
