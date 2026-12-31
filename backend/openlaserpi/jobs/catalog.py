"""One read-only queue and history snapshot without program or design payloads."""

import json
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal

from pydantic import Field, StrictInt, model_validator

from openlaserpi.core import Model, check, compact_json, search_key
from openlaserpi.jobs.scheduler import COLUMNS

ACTIVE = "state IN ('queued','running','paused','aborting')"
EXTRA = """CAST(coalesce(json_extract(metadata,'$.material'),'') AS TEXT) material,
    CAST(coalesce(json_extract(metadata,'$.project'),'') AS TEXT) project,
    CAST(coalesce(json_extract(profile,'$.data.name'),'') AS TEXT) machine,
    json_extract(profile,'$.id') profileId, json_extract(profile,'$.revision') profileRevision,
    json_extract(metadata,'$.position') position, json_extract(metadata,'$.offset') origin,
    json_extract(metadata,'$.repeat') predecessor"""
STATS = f"""count(*) total,count(*) FILTER(WHERE state='completed') completed,
            count(*) FILTER(WHERE state='queued') queued,count(*) FILTER(WHERE state='failed') failed,
            count(*) FILTER(WHERE NOT ({ACTIVE})) history,coalesce(sum(duration),0) duration"""


class Search(Model):
    text: str = Field(default="", max_length=120)
    profileId: str = Field(default="", max_length=100)
    createdFrom: StrictInt | None = Field(default=None, ge=0, lt=253402300800)
    createdBefore: StrictInt | None = Field(default=None, gt=0, le=253402300800)
    state: Literal["all", "queued", "completed", "failed", "interrupted", "aborted"] = "all"
    limit: StrictInt = Field(default=50, ge=1, le=100)
    offset: StrictInt = Field(default=0, ge=0, lt=2**63)

    @model_validator(mode="after")
    def ordered(self):
        if (
            self.createdFrom is not None
            and self.createdBefore is not None
            and self.createdBefore <= self.createdFrom
        ):
            raise ValueError("Invalid date range")
        return self


def board(path: Path, query: Search) -> bytes:
    # The read transaction spans all three statements. No scheduler connection
    # crosses threads, and an incoming job cannot skew the page count.
    with closing(sqlite3.connect(path.absolute().as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA query_only=ON")
        db.row_factory = sqlite3.Row
        terms = tuple(dict.fromkeys(search_key(query.text).split()))
        where = ["1"]
        args: list[str | int] = []
        if query.state != "all":
            where.append("state=?")
            args.append(query.state)
        if query.profileId:
            where.append("profileId=?")
            args.append(query.profileId)
        if query.createdFrom is not None:
            where.append("created>=?")
            args.append(query.createdFrom)
        if query.createdBefore is not None:
            where.append("created<?")
            args.append(query.createdBefore)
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
                f"SELECT {COLUMNS},material,project,machine,profileId,profileRevision,position,origin,predecessor FROM {source} AND {condition} ORDER BY created DESC, _sequence DESC LIMIT ? OFFSET ?",
                (*args, limit, offset),
            )
            return [
                {
                    **dict(row),
                    "position": json.loads(row["position"] or "null"),
                    "origin": json.loads(row["origin"] or "null"),
                }
                for row in rows
            ]

        return compact_json(
            {
                "stats": stats,
                "profiles": [
                    dict(p)
                    for p in db.execute("""
                    SELECT id,name FROM (
                        SELECT json_extract(profile,'$.id') id, json_extract(profile,'$.data.name') name,
                            row_number() OVER (PARTITION BY json_extract(profile,'$.id') ORDER BY created DESC,rowid DESC) rn
                        FROM jobs
                    ) WHERE rn=1 ORDER BY name,id
                    """)
                ],
                "queue": page(ACTIVE, 200, 0),
                "items": page(f"NOT ({ACTIVE})", query.limit, query.offset),
            }
        ).encode()


def comparison(path: Path, key: str, simulation_rate: float) -> dict[str, object]:
    """Summarize like-for-like history without returning design or runtime credentials."""
    with closing(sqlite3.connect(path.absolute().as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA query_only=ON")
        db.row_factory = sqlite3.Row
        db.execute("BEGIN")
        row = db.execute(
            "SELECT id,hash,design_hash,profile,metadata FROM jobs WHERE id=?", (key,)
        ).fetchone()
        check(row is not None, "notFound", 404)
        profile = json.loads(row["profile"])
        meta = json.loads(row["metadata"])
        protocol = profile["data"]["protocol"]
        simulation = protocol == "simulator"
        rate = meta.get("simulationRate", simulation_rate) if simulation else None
        match = """FROM jobs WHERE id!=? AND state='completed' AND hash=?
            AND json_extract(profile,'$.id')=? AND json_extract(profile,'$.revision')=?
            AND json_extract(profile,'$.data.protocol')=?
            AND coalesce(json_extract(metadata,'$.material'),'')=?
            AND json_extract(metadata,'$.simulationRate') IS ?
            AND duration>0 AND started IS NOT NULL AND finished IS NOT NULL"""
        args = (
            key,
            row["hash"],
            profile["id"],
            profile["revision"],
            protocol,
            meta.get("material", ""),
            rate,
        )
        count = db.execute("SELECT count(*) " + match, args).fetchone()[0]
        median = None
        if count:
            median = db.execute(
                "SELECT avg(duration) FROM (SELECT duration "
                + match
                + " ORDER BY duration LIMIT ? OFFSET ?)",
                (*args, 1 if count % 2 else 2, (count - 1) // 2),
            ).fetchone()[0]
        previous = None
        if original := meta.get("repeat"):
            old = db.execute(
                """SELECT id,hash,design_hash,profile,metadata FROM jobs WHERE id=?""", (original,)
            ).fetchone()
            if old:
                info = json.loads(old["metadata"])
                before = json.loads(old["profile"])
                previous = {
                    "id": old["id"],
                    "profileId": before["id"],
                    "revision": before["revision"],
                    "machine": before["data"]["name"],
                    "sameProfile": before == profile,
                    "sameMaterial": info.get("material", "") == meta.get("material", "")
                    and old["design_hash"] == row["design_hash"],
                    "sameProgram": old["hash"] == row["hash"],
                    "position": info.get("position"),
                    "offset": info.get("offset"),
                }
        return {
            "samples": count,
            "median": median,
            "simulation": simulation,
            "rate": rate,
            "previous": previous,
        }
