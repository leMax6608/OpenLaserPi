"""Single-loop SQLite access. Transactions never span an await."""

import json
import os
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from openlaserpi.core import MIGRATIONS, Problem, check


def now() -> int:
    return int(time.time())


class Store:
    def __init__(self, root: Path):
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
        self.db.create_function("casefold", 1, str.casefold, deterministic=True)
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

    def record(self, kind: str, key: str) -> dict[str, Any]:
        row = self.get("SELECT * FROM records WHERE kind=? AND id=?", kind, key)
        row["data"] = json.loads(row["data"])
        return row

    def save(
        self, kind: str, key: str, name: str, data: dict[str, Any], owner: str, revision: int = 0
    ) -> dict[str, Any]:
        body = json.dumps(data, allow_nan=False, separators=(",", ":"))
        check(len(body) <= 4_000_000, "tooLarge", 413)
        if revision:
            changed = self.execute(
                "UPDATE records SET name=?,data=?,revision=revision+1,updated=? WHERE kind=? AND id=? AND revision=?",
                name,
                body,
                now(),
                kind,
                key,
                revision,
            )
            check(changed.rowcount == 1, "conflict", 409)
        else:
            self.execute(
                "INSERT INTO records VALUES (?,?,?,?,1,?,?)", key, kind, name, body, now(), owner
            )
        return self.record(kind, key)
