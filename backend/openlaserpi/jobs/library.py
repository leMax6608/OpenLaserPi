"""Immutable content-addressed files and editable library metadata."""

import asyncio
import hashlib
import io
import json
import os
import re
import shutil
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO

from openlaserpi.authentication.service import Principal
from openlaserpi.background import finish
from openlaserpi.core import Config, Problem, check, compact_json, digest, uid
from openlaserpi.database.store import Store, now
from openlaserpi.gcode.parser import MAX_BLOCKS, PAREN

UPLOAD_RESERVE = 32 * 1024**2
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


def numbered_name(name: str, index: int) -> str:
    """Preserve the accepted extension and both character and UTF-8 limits."""
    suffix = Path(name).suffix
    ending = f" ({index}){suffix}"
    head = name[: -len(suffix)][: 150 - len(ending)]
    head = head.encode()[: 240 - len(ending.encode())].decode("utf-8", "ignore").rstrip()
    return safe_name(head + ending)


COMMAND = re.compile(r"G0*(?:0|1|2|3|20|21|90|91)(?=[^0-9.]|$)", re.I)
FORBIDDEN = re.compile(r"[^\x09\x0a\x0d\x20-\x7e]")


def validate_gcode(path: Path) -> None:
    """Check ASCII and require a recognized G word outside comments.

    Full modal validation is deliberately deferred to preflight with a known
    machine, pose and origin. Allow editing the library after a failed check.
    """
    recognized = False
    with path.open("r", encoding="ascii") as stream:
        try:
            for number, line in enumerate(iter(lambda: stream.readline(4097), ""), 1):
                check(number <= MAX_BLOCKS * 2 and len(line) <= 4096, "limit", line=number)
                check(not FORBIDDEN.search(line), "syntax", line=number)
                if not recognized:
                    body = PAREN.sub("", line.split(";", 1)[0]).replace(" ", "").replace("\t", "")
                    recognized = bool(COMMAND.search(body))
        except UnicodeDecodeError as exc:
            raise Problem("syntax") from exc
    check(recognized, "syntax")


@dataclass(frozen=True)
class Intake:
    sha: str
    size: int
    kind: str
    source: str | None
    design: str | None = None
    design_hash: str | None = None


class Library:
    def __init__(self, db: Store, cfg: Config):
        self.db = db
        self.cfg = cfg
        self.root = cfg.root / "blobs"
        # Sole data owner at startup. Never reuse an interrupted upload.
        for path in self.root.glob(".incoming-*"):
            if re.fullmatch(r"\.incoming-[a-f0-9]{32}", path.name):
                path.unlink(missing_ok=True)

    def path(self, sha: str) -> Path:
        check(re.fullmatch(r"[a-f0-9]{64}", sha), "integrity")
        return self.root / sha

    def usage(self) -> int:
        return sum(self.db.usage().values())

    def design(self, key: str) -> str:
        row = self.db.get("SELECT body FROM designs WHERE hash=?", key)
        check(digest(row["body"]) == key, "integrity")
        return row["body"]

    @contextmanager
    def verified(self, sha: str) -> Iterator[io.BufferedReader]:
        path = self.path(sha)
        try:
            check(not path.is_symlink() and path.is_file(), "integrity")
            with path.open("rb") as f:
                check(0 < os.fstat(f.fileno()).st_size <= self.cfg.max_file, "integrity")
                check(hashlib.file_digest(f, "sha256").hexdigest() == sha, "integrity")
                f.seek(0)
                yield f
        except OSError as exc:
            raise Problem("integrity") from exc

    def verify(self, sha: str) -> None:
        with self.verified(sha):
            pass

    def read(self, sha: str) -> bytes:
        with self.verified(sha) as f:
            data = f.read(self.cfg.max_file + 1)
            check(
                len(data) <= self.cfg.max_file and hashlib.sha256(data).hexdigest() == sha,
                "integrity",
            )
            return data

    def stage(
        self, tmp: Path, name: str, stream: BinaryIO, source: dict[str, Any] | None
    ) -> Intake:
        """Hash and persist on a worker thread. This method has no database access."""
        suffix = extension(name)
        check(suffix in GCODE or suffix in DESIGN, "format")
        details = dict(source or {})
        design = details.pop("design", None)
        body = compact_json(design) if design is not None else None
        encoded = compact_json(details) if source else None
        check(len(body or "") + len(encoded or "") <= 4_000_000, "tooLarge")
        available = shutil.disk_usage(self.root).free - UPLOAD_RESERVE
        size = 0
        hasher = hashlib.sha256()
        with tmp.open("xb") as target:
            while data := stream.read(65536):
                size += len(data)
                check(size <= self.cfg.max_file, "tooLarge", 413)
                check(size < available, "storage", 507)
                hasher.update(data)
                target.write(data)
            check(size, "emptyFile")
            target.flush()
            os.fsync(target.fileno())
        kind = "gcode" if suffix in GCODE else "design"
        if kind == "gcode":
            validate_gcode(tmp)
        else:
            from openlaserpi.projects.importers import read_design

            read_design(name, tmp.read_bytes())
        key = hasher.hexdigest()
        if self.path(key).exists():
            self.verify(key)
        return Intake(key, size, kind, encoded, body, digest(body) if body else None)

    def generated(self, owner: str, folder: str, program: str, design: str, metadata: str):
        """Never fold unrelated uploads, moved files or another user's work into a Studio review."""
        return self.db.one(
            f"""SELECT {VISIBLE} FROM files WHERE owner=? AND folder=? AND revision=1
            AND kind='gcode' AND hash=? AND design_hash=? AND source=?
            ORDER BY created DESC, rowid DESC LIMIT 1""",
            owner,
            folder,
            program,
            design,
            metadata,
        )

    async def add(
        self,
        name: str,
        folder: str,
        stream: BinaryIO,
        who: Principal,
        source: dict[str, Any] | None = None,
        validate: Callable[[], None] | None = None,
        *,
        keep: bool = False,
        reviewed: tuple[str, str] | None = None,
    ) -> dict[str, Any]:
        self.target(name, folder)
        if reviewed:
            # Hashes are recomputed by the server's compiler for this exact
            # request. Avoid staging another SD-card copy on a repeat review.
            assert source and validate
            program, design = reviewed
            metadata = compact_json({k: v for k, v in source.items() if k != "design"})
            match = (who.id, folder, program, design, metadata)
            if existing := self.generated(*match):
                body = self.db.get("SELECT body FROM designs WHERE hash=?", design)["body"]
                await finish(asyncio.to_thread(self.verify, program))
                check(await asyncio.to_thread(digest, body) == design, "integrity")
                who.recheck(self.db)
                who.allow("operate")
                validate()
                if existing == self.generated(*match):
                    return existing
        tmp = self.root / (".incoming-" + uid())
        try:
            intake = await finish(asyncio.to_thread(self.stage, tmp, name, stream, source))
            reuse = keep and source is None
            if reuse and self.db.one("SELECT 1 FROM files WHERE hash=? LIMIT 1", intake.sha):
                await finish(asyncio.to_thread(self.verify, intake.sha))
            who.recheck(self.db)
            who.allow("operate")
            if validate:
                validate()
            # A second prepare may have finished while this copy was staged.
            if reviewed:
                check((intake.sha, intake.design_hash) == reviewed, "integrity")
                assert intake.source and intake.design_hash
                if found := self.generated(
                    who.id, folder, intake.sha, intake.design_hash, intake.source
                ):
                    return found
            # Resolve names after the last await on the single owner loop.
            if reuse:
                name, existing = self.upload_target(name, folder, intake)
                if existing:
                    return self.file(existing)
            return self.commit(tmp, name, folder, intake, who.id)
        except OSError as exc:
            raise Problem("storage", 507) from exc
        finally:
            tmp.unlink(missing_ok=True)

    def upload_target(self, name: str, folder: str, intake: Intake) -> tuple[str, str | None]:
        """Only reuse plain uploads. Generated programs carry a distinct source."""
        if not self.db.one("SELECT 1 FROM files WHERE folder=? AND name=?", folder, name):
            return name, None
        records = self.db.all(
            """SELECT name,
            CASE WHEN hash=? AND size=? AND kind=? AND source IS NULL AND design_hash IS NULL
            THEN id END AS candidate FROM files WHERE folder=?""",
            intake.sha,
            intake.size,
            intake.kind,
            folder,
        )
        occupied = {r["name"]: r["candidate"] for r in records}
        if occupied[name]:
            return name, occupied[name]
        # One bounded folder query avoids thousands of individual SQL lookups.
        number = 2
        while True:
            candidate = numbered_name(name, number)
            if candidate not in occupied or occupied[candidate]:
                return candidate, occupied.get(candidate)
            number += 1

    def commit(
        self, tmp: Path, name: str, folder: str, intake: Intake, actor: str
    ) -> dict[str, Any]:
        """Serialize quota, target and metadata changes on the owner loop."""
        self.target(name, folder)
        check(self.db.get("SELECT count(*) n FROM files")["n"] < 5000, "limit")
        key = uid()
        sha = intake.sha
        dest = self.path(sha)
        shared = self.db.one(
            "SELECT 1 FROM files WHERE hash=? UNION ALL SELECT 1 FROM jobs WHERE hash=? LIMIT 1",
            sha,
            sha,
        )
        attach = intake.design_hash and not self.db.one(
            "SELECT 1 FROM designs WHERE hash=?", intake.design_hash
        )
        growth = len(intake.design or "") if attach else 0
        self.db.reserve(growth + len(intake.source or ""), growth + (0 if shared else intake.size))
        # Replacing an unreferenced blob handles a crash between rename and DB commit.
        if not shared or not dest.exists():
            os.replace(tmp, dest)
        try:
            with self.db.atomic():
                if attach:
                    self.db.execute(
                        "INSERT INTO designs VALUES (?,?,?)",
                        intake.design_hash,
                        intake.design,
                        growth,
                    )
                self.db.execute(
                    """INSERT INTO files(id,name,folder,kind,hash,size,created,owner,source,design_hash)
                    VALUES (?,?,?,?,?,?,?,?,?,?)""",
                    key,
                    name,
                    folder,
                    intake.kind,
                    sha,
                    intake.size,
                    now(),
                    actor,
                    intake.source,
                    intake.design_hash,
                )
                self.db.audit(actor, "studio.generate" if intake.source else "file.upload", key)
        except BaseException:
            self.gc(sha)
            raise
        return self.file(key)

    def gc(self, sha: str) -> None:
        if not self.db.one(
            "SELECT 1 FROM files WHERE hash=? UNION ALL SELECT 1 FROM jobs WHERE hash=? LIMIT 1",
            sha,
            sha,
        ):
            self.path(sha).unlink(missing_ok=True)

    def file(self, key: str) -> dict[str, Any]:
        return self.db.get(f"SELECT {VISIBLE} FROM files WHERE id=?", key)

    def origin(self, key: str) -> tuple[dict[str, Any], str | None]:
        row = self.db.get("SELECT source,design_hash FROM files WHERE id=?", key)
        return json.loads(row["source"] or "{}"), row["design_hash"]

    def target(self, name: str, folder: str) -> None:
        safe_name(name)
        if folder:
            safe_name(folder)
            check(self.db.one("SELECT 1 FROM folders WHERE name=?", folder), "notFound", 404)

    def delete(self, key: str) -> None:
        with self.db.atomic():
            record = self.db.get("SELECT hash,design_hash FROM files WHERE id=?", key)
            self.db.execute("DELETE FROM files WHERE id=?", key)
            self.db.gc_design(record["design_hash"])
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
            self.db.reserve()
            self.db.execute(
                """INSERT INTO files(id,name,folder,kind,hash,size,created,owner,source,design_hash)
              SELECT ?,?,?,kind,hash,size,?,?,source,design_hash FROM files WHERE id=?""",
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
