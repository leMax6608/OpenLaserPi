"""Review and move a bounded file selection without touching content or jobs."""

from collections.abc import Iterator
from dataclasses import dataclass
from typing import Literal

from pydantic import Field, StrictInt

from openlaserpi.core import Model, Problem, check, search_key
from openlaserpi.database.store import Store
from openlaserpi.jobs.library import extension, numbered_name, safe_name


class Selection(Model):
    id: str = Field(pattern=r"^[a-f0-9]{32}$")
    revision: StrictInt = Field(ge=1)
    name: str = Field(max_length=150)


class Move(Model):
    folder: str = Field(max_length=150)
    items: list[Selection] = Field(min_length=1, max_length=250)


@dataclass
class Proposed:
    id: str
    status: Literal["ready", "unchanged", "missing", "stale", "name", "collision"]
    suggestion: str = ""


def plan(db: Store, move: Move) -> Iterator[Proposed]:
    ids = [item.id for item in move.items]
    check(len(set(ids)) == len(ids), "invalid")
    if move.folder:
        safe_name(move.folder)
        db.get("SELECT 1 FROM folders WHERE name=?", move.folder)
    taken = {
        search_key(row["name"])
        for row in db.all("SELECT name FROM files WHERE folder=?", move.folder)
    }
    # Reserve requested names before proposing alternatives. Accepting all
    # suggestions together cannot displace an otherwise conflict-free file.
    reserved = taken | {search_key(item.name) for item in move.items}
    counters: dict[str, int] = {}
    for item in move.items:
        row = db.one("SELECT name,folder,revision FROM files WHERE id=?", item.id)
        if not row:
            yield Proposed(item.id, "missing")
            continue
        if row["revision"] != item.revision:
            yield Proposed(item.id, "stale")
            continue
        if row["folder"] == move.folder:
            yield Proposed(item.id, "unchanged")
            continue
        try:
            check(extension(item.name) == extension(row["name"]), "format")
        except Problem:
            yield Proposed(item.id, "name", row["name"])
            continue
        key = search_key(item.name)
        if key in taken:
            number = counters.get(key, 2)
            while search_key(candidate := numbered_name(item.name, number)) in reserved:
                number += 1
            counters[key] = number + 1
            reserved.add(search_key(candidate))
            yield Proposed(item.id, "collision", candidate)
        else:
            taken.add(key)
            yield Proposed(item.id, "ready")


def apply(db: Store, move: Move, actor: str) -> int:
    with db.atomic():
        reviewed = list(plan(db, move))
        check(all(row.status in {"ready", "unchanged"} for row in reviewed), "conflict", 409)
        moved = 0
        for row, item in zip(reviewed, move.items, strict=True):
            if row.status == "ready":
                check(
                    db.execute(
                        """UPDATE files SET folder=?,name=?,revision=revision+1
                       WHERE id=? AND revision=?""",
                        move.folder,
                        item.name,
                        item.id,
                        item.revision,
                    ).rowcount,
                    "conflict",
                    409,
                )
                moved += 1
        if moved:
            db.audit(actor, "files.move", str(moved))
        return moved
