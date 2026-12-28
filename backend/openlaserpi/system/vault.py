"""Instance-bound, authenticated snapshots. No untrusted SQL or archive extraction."""

import hashlib
import io
import json
import os
import re
import secrets
import shutil
import sqlite3
import tarfile
import tempfile
import time
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Any, BinaryIO, cast

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.base import AEADEncryptionContext

from openlaserpi import VERSION
from openlaserpi.configuration.history import HISTORY_LIMIT, validated
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Config, Problem, check, digest, uid
from openlaserpi.database.store import Store, now
from openlaserpi.integrations.mqtt import Broker

MAGIC = b"OLP-BACKUP\x01"
BLOCK = 256 * 1024
MIB = 1024**2
MAX_DB = 384 * MIB
MAX_ASSETS = 12000
BACKUP_NAME = r"[bri][a-f0-9]{32}"
ENTRY = r"(?:blobs/[a-f0-9]{64}|captures/[a-f0-9]{32}\.jpg)"
RESERVE = 64 * MIB


def checksum(file: Path) -> str:
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def available(path: Path, need: int) -> None:
    check(shutil.disk_usage(path).free > need + RESERVE, "storage", 507)


def assets(db: sqlite3.Connection) -> dict[str, str]:
    # Validate the immutable Studio archive separately from SQLite's page checks.
    # This iterates over individual rows in the backup worker, never the main loop.
    check(db.execute("PRAGMA foreign_key_check").fetchone() is None, "integrity")
    check(
        db.execute(
            """SELECT 1 FROM records WHERE kind='projects'
        AND (data_bytes != length(CAST(data AS BLOB)) OR NOT json_valid(data)) LIMIT 1"""
        ).fetchone()
        is None,
        "integrity",
    )
    for body, checksum, revision, current, kind in db.execute(
        """SELECT h.data,h.checksum,h.revision,r.revision,r.kind
           FROM profile_history h JOIN records r ON r.id=h.profile"""
    ):
        check(
            kind == "profiles" and 0 < current - revision <= HISTORY_LIMIT,
            "integrity",
        )
        validated({"data": body, "checksum": checksum})
    for key, body, size in db.execute("SELECT hash,body,size FROM designs"):
        check(
            isinstance(body, str) and len(body.encode()) == size and digest(body) == key,
            "integrity",
        )
    result = {}
    for (sha,) in db.execute("SELECT hash FROM files UNION SELECT hash FROM jobs"):
        check(isinstance(sha, str) and re.fullmatch(r"[a-f0-9]{64}", sha), "integrity")
        result["blobs/" + sha] = sha
        check(len(result) <= MAX_ASSETS, "limit")
    for key, sha in db.execute("SELECT id,hash FROM captures"):
        check(
            re.fullmatch(r"[a-f0-9]{32}", key) and re.fullmatch(r"[a-f0-9]{64}", sha), "integrity"
        )
        result["captures/" + key + ".jpg"] = sha
        check(len(result) <= MAX_ASSETS, "limit")
    return result


def sqlite_snapshot(cfg: Config, dest: Path) -> dict[str, str]:
    with (
        closing(sqlite3.connect(cfg.root / "state.sqlite", timeout=3)) as src,
        closing(sqlite3.connect(dest)) as out,
    ):
        estimate = (
            src.execute("PRAGMA page_size").fetchone()[0]
            * src.execute("PRAGMA page_count").fetchone()[0]
        )
        check(estimate <= MAX_DB, "limit")
        available(dest.parent, estimate * 2)
        src.backup(out, pages=128)
        out.execute("PRAGMA journal_mode=DELETE")
        out.execute("DELETE FROM credentials")
        out.commit()
        out.execute("VACUUM")
        check(out.execute("PRAGMA integrity_check").fetchone() == ("ok",), "integrity")
        return assets(out)


class EncryptedWriter:
    """Stream an uncompressed POSIX archive through the library's GCM implementation."""

    def __init__(self, out: BinaryIO, key: bytes):
        nonce = secrets.token_bytes(12)
        header = MAGIC + nonce
        self.ctx: AEADEncryptionContext = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
        self.ctx.authenticate_additional_data(header)
        self.out = out
        self.out.write(header)

    def write(self, data: bytes) -> int:
        self.out.write(self.ctx.update(data))
        return len(data)

    def finish(self) -> None:
        self.out.write(self.ctx.finalize())
        self.out.write(self.ctx.tag)
        self.out.flush()
        os.fsync(self.out.fileno())


def decrypt(src: Path, dest: Path, key: bytes, limit: int) -> None:
    n = len(MAGIC) + 12
    size = src.stat().st_size
    check(n + 16 < size <= limit, "integrity")
    available(dest.parent, 2 * size)
    with src.open("rb") as data, dest.open("xb") as out:
        header = data.read(n)
        check(header.startswith(MAGIC), "integrity")
        data.seek(-16, os.SEEK_END)
        tag = data.read(16)
        ctx = Cipher(algorithms.AES(key), modes.GCM(header[-12:], tag)).decryptor()
        ctx.authenticate_additional_data(header)
        data.seek(n)
        remaining = size - n - 16
        while remaining:
            block = data.read(min(BLOCK, remaining))
            check(block, "integrity")
            remaining -= len(block)
            out.write(ctx.update(block))
        # No parsing or use of plaintext before the authentication tag is verified.
        out.write(ctx.finalize())


def pack(cfg: Config, cache: Path, target: Path, key: bytes, limit: int):
    db = cache / "state.sqlite"
    refs = sqlite_snapshot(cfg, db)
    files = {"state.sqlite": db, **{name: cfg.root / name for name in refs}}
    total = 0
    for name, file in files.items():
        check(file.is_file() and not file.is_symlink(), "integrity")
        total += file.stat().st_size
        if name in refs:
            check(checksum(file) == refs[name], "integrity")
    check(total + len(files) * 1024 + 16384 <= limit, "limit")
    available(target.parent, total + len(files) * 1024)
    header = json.dumps(
        {"version": 1, "app": VERSION, "created": now(), "database": checksum(db)}
    ).encode()
    with target.open("xb") as out:
        writer = EncryptedWriter(out, key)
        with tarfile.open(fileobj=cast(Any, writer), mode="w|", format=tarfile.USTAR_FORMAT) as tar:
            info = tarfile.TarInfo("metadata.json")
            info.size = len(header)
            tar.addfile(info, io.BytesIO(header))
            for name, file in files.items():
                member = tarfile.TarInfo(name)
                member.mode = 0o600
                member.size = file.stat().st_size
                with file.open("rb") as stream:
                    tar.addfile(member, stream)
        writer.finish()


def unpack(cfg: Config, tarpath: Path, dest: Path) -> dict[str, Any]:
    hashes: dict[str, str] = {}
    total = 0
    with tarfile.open(tarpath, mode="r:") as tar:
        for member in tar:
            name = member.name
            limit = (
                4096
                if name == "metadata.json"
                else MAX_DB
                if name == "state.sqlite"
                else cfg.max_file
                if name.startswith("blobs/")
                else 2 * MIB
            )
            check(
                name in ("metadata.json", "state.sqlite") or re.fullmatch(ENTRY, name), "integrity"
            )
            check(
                member.type in (tarfile.REGTYPE, tarfile.AREGTYPE)
                and not member.sparse
                and name not in hashes
                and len(hashes) < MAX_ASSETS + 2
                and 0 < member.size <= limit,
                "integrity",
            )
            if name.startswith("blobs/"):
                total += member.size
                check(total <= cfg.quota, "storage")
            file = dest / name
            file.parent.mkdir(exist_ok=True, mode=0o700)
            source = tar.extractfile(member)
            if source is None:
                raise Problem("integrity")
            with source, file.open("xb") as out:
                shutil.copyfileobj(source, out, BLOCK)
            hashes[name] = checksum(file)
    check("metadata.json" in hashes and "state.sqlite" in hashes, "integrity")
    hashes.pop("metadata.json")
    meta = json.loads((dest / "metadata.json").read_bytes())
    check(meta["version"] == 1 and meta["database"] == hashes.pop("state.sqlite"), "integrity")
    with closing(sqlite3.connect(dest / "state.sqlite")) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        check(db.execute("PRAGMA integrity_check").fetchone() == ("ok",), "integrity")
        check(db.execute("PRAGMA foreign_key_check").fetchone() is None, "integrity")
        check(
            not db.execute(
                "SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')"
            ).fetchone(),
            "integrity",
        )
        check(
            db.execute("SELECT 1 FROM users WHERE role='admin' AND disabled=0").fetchone(),
            "integrity",
        )
    # Apply the same migrations as a normal boot, within the staging directory.
    stage = Store(dest, cfg.quota)
    try:
        check(assets(stage.db) == hashes, "integrity")
        usage = stage.usage()
        check(usage["files"] == total, "integrity")
        check(sum(usage.values()) <= cfg.quota, "storage", 413)
        check(
            Profile.model_validate(stage.record("profiles", "simulator")["data"]).simulated,
            "integrity",
        )
        stage.execute("DELETE FROM credentials")
        stage.set("profile", "simulator")
        stage.set(
            "mqtt",
            Broker.model_validate({**stage.setting("mqtt", {}), "enabled": False}).model_dump(),
        )
        stage.execute(
            "UPDATE records SET data=json_set(data,'$.config.enabled',json('false')) WHERE kind='cameras'"
        )
        stage.execute(
            "UPDATE records SET data=json_set(data,'$.options.enabled',json('false')) WHERE kind='plugins'"
        )
        return {
            "app": meta["app"],
            "created": meta["created"],
            "files": stage.get("SELECT count(*) n FROM files")["n"],
            "jobs": stage.get("SELECT count(*) n FROM jobs")["n"],
            "projects": stage.get("SELECT count(*) n FROM records WHERE kind='projects'")["n"],
            "captures": stage.get("SELECT count(*) n FROM captures")["n"],
        }
    finally:
        stage.close()


class Vault:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.path = cfg.root / "backups"
        self.key = cfg.root / "private" / "recovery.key"
        self.limit = cfg.quota + 512 * MIB
        # The store lock is held for this service's lifetime. Remove only our
        # private scratch space after an unclean process exit.
        for old in self.path.glob(".stage-*"):
            if not old.is_symlink() and old.is_dir():
                shutil.rmtree(old)

    def secret(self, create: bool = False) -> bytes:
        if create and not self.key.exists() and not any(self.path.glob("*.olpb")):
            descriptor = os.open(self.key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, "wb") as target:
                target.write(secrets.token_bytes(32))
                target.flush()
                os.fsync(target.fileno())
        check(self.key.is_file() and not self.key.is_symlink(), "recoveryKey", 409)
        key = self.key.read_bytes()
        check(len(key) == 32, "recoveryKey", 409)
        return key

    def resolve(self, key: str) -> Path:
        check(re.fullmatch(BACKUP_NAME, key), "invalid")
        file = self.path / (key + ".olpb")
        check(file.is_file() and not file.is_symlink(), "notFound", 404)
        return file

    def describe(self, key: str) -> dict[str, Any]:
        file = self.resolve(key)
        stat = file.stat()
        side = file.with_suffix(".sha256")
        return {
            "id": key,
            "size": stat.st_size,
            "created": int(stat.st_mtime),
            "sha256": side.read_text().strip() if side.is_file() else checksum(file),
        }

    def list(self) -> list[dict[str, Any]]:
        result = [
            self.describe(path.stem)
            for path in self.path.glob("*.olpb")
            if re.fullmatch(BACKUP_NAME, path.stem) and not path.is_symlink()
        ]
        return sorted(result, key=lambda r: r["created"], reverse=True)

    def commit(self, temp: Path, prefix: str) -> dict[str, Any]:
        key = prefix + uid()
        file = self.path / (key + ".olpb")
        file.with_suffix(".sha256").write_text(checksum(temp) + "\n")
        temp.chmod(0o600)
        os.replace(temp, file)
        return self.describe(key)

    def create(self, recovery: bool = False) -> dict[str, Any]:
        check(len(self.list()) < (9 if recovery else 8), "backupCount", 409)
        with tempfile.TemporaryDirectory(dir=self.path, prefix=".stage-") as tmp:
            cache = Path(tmp)
            target = cache / "snapshot.olpb"
            pack(self.cfg, cache, target, self.secret(True), self.limit)
            return self.commit(target, "r" if recovery else "b")

    @contextmanager
    def open(self, src: Path) -> Iterator[tuple[Path, dict[str, Any]]]:
        with tempfile.TemporaryDirectory(dir=self.path, prefix=".stage-") as tmp:
            work = Path(tmp)
            plain = work / "archive.tar"
            decrypt(src, plain, self.secret(), self.limit)
            result = unpack(self.cfg, plain, work)
            plain.unlink()
            yield work, result

    def import_archive(self, src: Path) -> dict[str, Any]:
        check(len(self.list()) < 8, "backupCount", 409)
        with self.open(src):
            return self.commit(src, "i")

    def inspect(self, key: str) -> dict[str, Any]:
        src = self.resolve(key)
        with self.open(src) as (_, report):
            return {**report, "sha256": checksum(src)}

    def restore(self, key: str, sha: str, device: str) -> dict[str, Any]:
        file = self.resolve(key)
        check(checksum(file) == sha, "integrity")
        with self.open(file) as (stage, report):
            recovery = self.create(True)
            target = self.cfg.root
            with (
                closing(sqlite3.connect(stage / "state.sqlite")) as source,
                closing(sqlite3.connect(target / "state.sqlite")) as dest,
            ):
                before = assets(dest)
                after = assets(source)
                source.execute(
                    "INSERT OR REPLACE INTO config VALUES ('device',?)", (json.dumps(device),)
                )
                source.commit()
                for name, expected in after.items():
                    path = target / name
                    if path.exists():
                        check(not path.is_symlink() and checksum(path) == expected, "integrity")
                    else:
                        os.replace(stage / name, path)
                deadline = time.monotonic() + 30

                def progress(status: int, remaining: int, total: int) -> None:
                    if time.monotonic() > deadline:
                        raise Problem("backupTimeout", 503)

                source.backup(dest, pages=128, progress=progress)
            for name in before.keys() - after.keys():
                try:
                    (target / name).unlink(missing_ok=True)
                except OSError:
                    pass
            return {"recovery": recovery, "report": report}

    def delete(self, key: str) -> None:
        file = self.resolve(key)
        file.unlink()
        file.with_suffix(".sha256").unlink(missing_ok=True)


@contextmanager
def vault_errors():
    try:
        yield
    except (
        InvalidTag,
        tarfile.TarError,
        sqlite3.Error,
        UnicodeError,
        ValueError,
        KeyError,
        TypeError,
        RuntimeError,
    ) as exc:
        raise Problem("integrity") from exc
    except OSError as exc:
        raise Problem("storage", 507) from exc
