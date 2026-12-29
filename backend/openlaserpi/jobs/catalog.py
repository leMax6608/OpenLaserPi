"""One read-only queue and history snapshot without program or design payloads."""

import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal

from pydantic import Field, StrictInt

from openlaserpi.core import Model, compact_json, search_key
from openlaserpi.jobs.scheduler import COLUMNS

ACTIVE = "state IN ('queued','running','paused','aborting')"
EXTRA = """CAST(coalesce(json_extract(metadata,'$.material'),'') AS TEXT) material,
    CAST(coalesce(json_extract(metadata,'$.project'),'') AS TEXT) project,
    CAST(coalesce(json_extract(profile,'$.data.name'),'') AS TEXT) machine"""
STATS = f"""count(*) total,count(*) FILTER(WHERE state='completed') completed,
            count(*) FILTER(WHERE state='queued') queued,count(*) FILTER(WHERE state='failed') failed,
            count(*) FILTER(WHERE NOT ({ACTIVE})) history,coalesce(sum(duration),0) duration"""


class Search(Model):
    text: str = Field(default="", max_length=120)
    state: Literal["all", "queued", "completed", "failed", "interrupted", "aborted"] = "all"
    limit: StrictInt = Field(default=50, ge=1, le=100)
    offset: StrictInt = Field(default=0, ge=0, lt=2**63)


def board(path: Path, query: Search) -> bytes:
    # The read transaction spans all three statements. No scheduler connection
    # crosses threads, and an incoming job cannot skew the page count.
    with closing(sqlite3.connect(path.absolute().as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA query_only=ON")
        db.row_factory = sqlite3.Row
        terms = tuple(dict.fromkeys(search_key(query.text).split()))
        where, args = ["1"], []
        if query.state != "all":
            where.append("state=?")
            args.append(query.state)
        if terms:

            def matches(name: str, material: str, project: str, machine: str) -> bool:
                text = search_key(" ".join((name, material, project, machine)))
                return all(term in text for term in terms)

            db.create_function("matches", 4, matches, deterministic=True)
            where.append("matches(name, material, project, machine)")
        source = f"(SELECT {COLUMNS}, {EXTRA}, rowid AS _sequence FROM jobs) WHERE " + " AND ".join(
            where
        )
        db.execute("BEGIN")
        stats = dict(db.execute(f"SELECT {STATS} FROM {source}", args).fetchone())

        def page(condition: str, limit: int, offset: int) -> list[dict[str, object]]:
            rows = db.execute(
                f"SELECT {COLUMNS},material,project,machine FROM {source} AND {condition} ORDER BY created DESC, _sequence DESC LIMIT ? OFFSET ?",
                (*args, limit, offset),
            )
            return [dict(row) for row in rows]

        return compact_json(
            {
                "stats": stats,
                "queue": page(ACTIVE, 200, 0),
                "items": page(f"NOT ({ACTIVE})", query.limit, query.offset),
            }
        ).encode()
