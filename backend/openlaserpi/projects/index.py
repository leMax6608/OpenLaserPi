"""Small, read-only project listings kept separate from machine scheduling."""

import asyncio
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from openlaserpi.background import finish
from openlaserpi.core import compact_json

_SUMMARY = """
SELECT id,name,revision,updated,owner,
    json_extract(data,'$.machineId') machineId,
    json_extract(data,'$.machineBinding.revision') machineRevision,
    json_extract(data,'$.machineBinding.profileDigest') profileDigest,
    json_array_length(data,'$.objects') objects,
    json_array_length(data,'$.layers') layers,
    coalesce(l.version,0) labelVersion,coalesce(l.pinned,0) pinned,coalesce(l.tags,'[]') tags
FROM records r LEFT JOIN project_labels l ON l.project_id=r.id
WHERE kind='projects' ORDER BY updated DESC,r.rowid DESC
"""


def _snapshot(path: Path) -> bytes:
    # One consistent SQLite snapshot. Neither the connection nor the source
    # drawings cross the thread boundary. The service owns all writes.
    with closing(sqlite3.connect(path.absolute().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.row_factory = sqlite3.Row
        return compact_json(
            [
                {**dict(row), "tags": json.loads(row["tags"]), "pinned": bool(row["pinned"])}
                for row in db.execute(_SUMMARY)
            ]
        ).encode()


class ProjectIndex:
    """Cache only the JSON summary of the at most 500 saved projects."""

    def __init__(self, root: Path):
        self.path = root / "state.sqlite"
        self._lock = asyncio.Lock()
        self._generation = 0
        self._payload: bytes | None = None

    def invalidate(self) -> None:
        self._generation += 1
        self._payload = None

    async def read(self) -> bytes:
        async with self._lock:
            if self._payload is not None:
                return self._payload
            generation = self._generation
            payload = await finish(asyncio.to_thread(_snapshot, self.path))
            # A concurrent write may have finished while SQLite was reading.
            # The next caller must see a fresh snapshot in that case.
            if generation == self._generation:
                self._payload = payload
            return payload
