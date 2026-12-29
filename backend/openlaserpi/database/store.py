"""Single-loop SQLite access. Transactions never span an await."""

import json
import os
import shutil
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from openlaserpi.core import MIGRATIONS, Problem, check, compact_json, digest, search_key


def now() -> int:
    return int(time.time())


class Store:
    def __init__(self, root: Path, quota: int = 512 * 1024**2):
        self.quota = quota
        self.root = root
        for path in (root, root / "blobs", root / "private", root / "backups"):
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.lock = (root / ".lock").open("a+")
        if os.name == "posix":
            import fcntl

            try:
                fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                self.lock.close()
                raise RuntimeError("Data directory already in use") from exc
        self.db = sqlite3.connect(root / "state.sqlite", isolation_level=None)
        self.db.row_factory = sqlite3.Row
        # SQLite's built-in NOCASE only folds ASCII characters.
        self.db.create_function("casefold", 1, search_key, deterministic=True)
        self.db.create_function("olp_digest", 1, digest, deterministic=True)
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA busy_timeout=1000")
        migrations = sorted(MIGRATIONS.glob("*.sql"))
        current = self.db.execute("PRAGMA user_version").fetchone()[0]
        if current > len(migrations) or not migrations:
            raise RuntimeError("Unsupported database version")
        for version, script in enumerate(migrations, 1):
            if version > current:
                self.db.executescript(
                    f"BEGIN IMMEDIATE;\n{script.read_text()}\nPRAGMA user_version={version};\nCOMMIT;"
                )
        self.execute("DELETE FROM credentials WHERE expires <= ?", now())
        self.execute(
            "UPDATE jobs SET state='interrupted',finished=?,error='restart' WHERE state IN ('running','paused','aborting')",
            now(),
        )

    def close(self) -> None:
        self.db.close()
        self.lock.close()

    @contextmanager
    def atomic(self) -> Iterator[None]:
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.db.commit()
        except BaseException:
            self.db.rollback()
            raise

    def execute(self, query: str, *args: Any) -> sqlite3.Cursor:
        return self.db.execute(query, args)

    def one(self, query: str, *args: Any) -> dict[str, Any] | None:
        row = self.execute(query, *args).fetchone()
        return dict(row) if row else None

    def get(self, query: str, *args: Any) -> dict[str, Any]:
        row = self.one(query, *args)
        if not row:
            raise Problem("notFound", 404)
        return row

    def all(self, query: str, *args: Any) -> list[dict[str, Any]]:
        return [dict(row) for row in self.execute(query, *args)]

    def setting(self, key: str, default: Any = None) -> Any:
        data = self.one("SELECT value FROM config WHERE key=?", key)
        return json.loads(data["value"]) if data else default

    def set(self, key: str, data: Any) -> None:
        self.execute(
            "INSERT OR REPLACE INTO config VALUES (?,?)", key, json.dumps(data, allow_nan=False)
        )

    def audit(self, actor: str, event: str, target: str = "", result: str = "ok") -> None:
        cursor = self.execute(
            "INSERT INTO audit(time,actor,event,target,result) VALUES(?,?,?,?,?)",
            now(),
            actor,
            event,
            target[:120],
            result,
        )
        if cursor.lastrowid and cursor.lastrowid % 100 == 0:
            self.execute("DELETE FROM audit WHERE id <= ?", cursor.lastrowid - 2000)

    def usage(self) -> dict[str, int]:
        """Logical bytes retained by designs, editable projects and unique file content."""
        return self.get("""SELECT
            (SELECT coalesce(sum(size),0) FROM (
                SELECT hash,max(size) size FROM (
                    SELECT hash,size FROM files UNION ALL SELECT hash,size FROM jobs
                ) GROUP BY hash)) files,
            (SELECT coalesce(sum(data_bytes),0) FROM records WHERE kind='projects') projects,
            (SELECT coalesce(sum(size),0) FROM designs) designs""")

    def reserve(self, growth: int = 0, content: int = 0) -> None:
        """Leave capacity for checkpoints, recovery, account management and backups."""
        if content > 0:
            check(sum(self.usage().values()) + content <= self.quota, "storage", 413)
        size = self.get("PRAGMA page_size")["page_size"]
        in_use = (
            self.get("PRAGMA page_count")["page_count"]
            - self.get("PRAGMA freelist_count")["freelist_count"]
        )
        if growth >= 0:
            check(size * in_use + growth < 320 * 1024**2, "storage", 507)
            check(shutil.disk_usage(self.root).free > 32 * 1024**2 + 2 * growth, "storage", 507)

    def gc_design(self, key: str | None) -> None:
        if key:
            self.execute(
                """DELETE FROM designs WHERE hash=?
                AND NOT EXISTS (SELECT 1 FROM files WHERE design_hash=?)
                AND NOT EXISTS (SELECT 1 FROM jobs WHERE design_hash=?)""",
                key,
                key,
                key,
            )

    def record(self, kind: str, key: str) -> dict[str, Any]:
        row = self.get("SELECT * FROM records WHERE kind=? AND id=?", kind, key)
        row.pop("data_bytes", None)
        if kind == "projects":
            row["contentHash"] = digest(row["data"])
        row["data"] = json.loads(row["data"])
        return row

    def save(
        self, kind: str, key: str, name: str, data: dict[str, Any], owner: str, revision: int = 0
    ) -> dict[str, Any]:
        body = compact_json(data)
        check(len(body) <= 4_000_000, "tooLarge", 413)
        # json.dumps uses ASCII escapes, so length equals the UTF-8 byte count.
        weight = len(body) if kind == "projects" else 0
        old = (
            self.one("SELECT data_bytes FROM records WHERE id=? AND kind=?", key, kind)
            if revision
            else None
        )
        delta = weight - (old["data_bytes"] if old else 0)
        if kind == "projects":
            self.reserve(delta, delta)
        elif kind == "plugins":
            self.reserve(len(body))
        if revision:
            changed = self.execute(
                "UPDATE records SET name=?,data=?,data_bytes=?,revision=revision+1,updated=? WHERE kind=? AND id=? AND revision=?",
                name,
                body,
                weight,
                now(),
                kind,
                key,
                revision,
            )
            check(changed.rowcount == 1, "conflict", 409)
        else:
            self.execute(
                "INSERT INTO records(id,kind,name,data,revision,updated,owner,data_bytes) VALUES (?,?,?,?,1,?,?,?)",
                key,
                kind,
                name,
                body,
                now(),
                owner,
                weight,
            )
        return self.record(kind, key)
