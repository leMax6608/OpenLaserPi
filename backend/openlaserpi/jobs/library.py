"""Immutable content-addressed files and editable library metadata."""

import hashlib
import json
import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

from openlaserpi.core import Config, Problem, check, digest, uid
from openlaserpi.database.store import Store, now

GCODE = {".gc", ".nc", ".gcode"}
DESIGN = {".svg", ".dxf", ".bmp", ".jpg", ".jpeg", ".png"}
VISIBLE = "id,name,folder,kind,hash,size,created,used,owner,revision"


def safe_name(name: str) -> str:
    check(
        0 < len(name) <= 150
        and len(name.encode()) <= 240
        and name == name.strip()
        and not name.startswith(".")
        and not name.endswith(".")
        and name.isprintable()
        and not any(c in name for c in r'\/:*?"<>|'),
        "filename",
    )
    return name


def extension(name: str) -> str:
    return Path(safe_name(name)).suffix.lower()


def validate_upload(name: str, content: bytes) -> str:
    suffix = extension(name)
    check(content, "emptyFile")
    if suffix in GCODE:
        check(content.isascii() and not re.search(rb"[^\x09\x0a\x0d\x20-\x7e]", content), "syntax")
        check(
            re.search(rb"(?i)(?:^|[\s\d])G\s*0*(?:0|1|2|3|20|21|90|91)\b|G0?[0123][XY]", content),
            "syntax",
        )
        return "gcode"
    if suffix in DESIGN:
        from openlaserpi.projects.importers import read_design

        read_design(name, content)
        return "design"
    raise Problem("format")


class Library:
    def __init__(self, db: Store, cfg: Config):
        self.db = db
        self.cfg = cfg
        self.root = cfg.root / "blobs"

    def path(self, sha: str) -> Path:
        check(re.fullmatch(r"[a-f0-9]{64}", sha), "integrity")
        return self.root / sha

    def usage(self) -> int:
        return int(
            self.db.get("""SELECT coalesce(sum(size),0) n FROM (
         SELECT hash,max(size) size FROM (
         SELECT hash,size FROM files UNION ALL
         SELECT hash, CAST(json_extract(metadata,'$.size') AS INTEGER) FROM jobs
         ) GROUP BY hash)""")["n"]
        )

    def read(self, sha: str) -> bytes:
        path = self.path(sha)
        try:
            with path.open("rb") as f:
                data = f.read(self.cfg.max_file + 1)
        except OSError as exc:
            raise Problem("integrity") from exc
        check(len(data) <= self.cfg.max_file and digest(data) == sha, "integrity")
        return data

    def put(self, content: bytes) -> str:
        check(0 < len(content) <= self.cfg.max_file, "tooLarge", 413)
        key = digest(content)
        path = self.path(key)
        if path.exists():
            check(hashlib.sha256(path.read_bytes()).hexdigest() == key, "integrity")
        else:
            check(
                self.usage() + len(content) <= self.cfg.quota
                and shutil.disk_usage(self.root).free > len(content) + 32 * 1024**2,
                "storage",
                413,
            )
            temp = None
            try:
                with tempfile.NamedTemporaryFile(dir=self.root, delete=False) as handle:
                    temp = Path(handle.name)
                    handle.write(content)
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(temp, path)
            finally:
                if temp:
                    temp.unlink(missing_ok=True)
        return key

    def gc(self, sha: str) -> None:
        if not self.db.one(
            "SELECT 1 FROM files WHERE hash=? UNION ALL SELECT 1 FROM jobs WHERE hash=? LIMIT 1",
            sha,
            sha,
        ):
            self.path(sha).unlink(missing_ok=True)

    def file(self, key: str) -> dict[str, Any]:
        return self.db.get(f"SELECT {VISIBLE} FROM files WHERE id=?", key)

    def origin(self, key: str) -> dict[str, Any]:
        return json.loads(self.db.get("SELECT source FROM files WHERE id=?", key)["source"] or "{}")

    def add(
        self,
        name: str,
        folder: str,
        kind: str,
        content: bytes,
        actor: str,
        source: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        key = uid()
        self.target(name, folder)
        check(self.db.get("SELECT count(*) n FROM files")["n"] < 5000, "limit")
        encoded = json.dumps(source, allow_nan=False) if source else None
        check(not encoded or len(encoded) <= 4_000_000, "tooLarge")
        sha = self.put(content)
        try:
            self.db.execute(
                """INSERT INTO files(id,name,folder,kind,hash,size,created,owner,source)
              VALUES (?,?,?,?,?,?,?,?,?)""",
                key,
                name,
                folder,
                kind,
                sha,
                len(content),
                now(),
                actor,
                encoded,
            )
        except BaseException:
            self.gc(sha)
            raise
        return self.file(key)

    def target(self, name: str, folder: str) -> None:
        safe_name(name)
        if folder:
            safe_name(folder)
            check(self.db.one("SELECT 1 FROM folders WHERE name=?", folder), "notFound", 404)

    def delete(self, key: str) -> None:
        record = self.file(key)
        self.db.execute("DELETE FROM files WHERE id=?", key)
        self.gc(record["hash"])

    def change(
        self, key: str, name: str, folder: str, duplicate: bool, actor: str
    ) -> dict[str, Any]:
        info = self.file(key)
        self.target(name, folder)
        check(extension(name) == extension(info["name"]), "format")
        if duplicate:
            check(self.db.get("SELECT count(*) n FROM files")["n"] < 5000, "limit")
            new = uid()
            self.db.execute(
                """INSERT INTO files(id,name,folder,kind,hash,size,created,owner,source)
              SELECT ?,?,?,kind,hash,size,?,?,source FROM files WHERE id=?""",
                new,
                name,
                folder,
                now(),
                actor,
                key,
            )
            return self.file(new)
        self.db.execute(
            "UPDATE files SET name=?,folder=?,revision=revision+1 WHERE id=?", name, folder, key
        )
        return self.file(key)
