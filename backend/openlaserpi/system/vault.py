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
from openlaserpi.configuration.evidence import verify_backup
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Config, Problem, check, digest, uid
from openlaserpi.database.revisions import HISTORY_LIMIT, validated
from openlaserpi.database.store import Store, now
from openlaserpi.integrations.mqtt import Broker
from openlaserpi.materials.observations import verify_workshop
from openlaserpi.materials.schema import Recipe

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


def assets(db: sqlite3.Connection, *, previous_schema: bool = False) -> dict[str, str]:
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
    # A native install captures the older schema before running migrations.
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if previous_schema and version == 7:
        for body, checksum, revision, current, kind in db.execute(
            """SELECT h.data,h.checksum,h.revision,r.revision,r.kind
               FROM profile_history h JOIN records r ON r.id=h.profile"""
        ):
            check(kind == "profiles" and 0 < current - revision <= HISTORY_LIMIT, "integrity")
            validated({"data": body, "checksum": checksum}, Profile)
    elif not (previous_schema and version == 6):
        for body, checksum, revision, current, kind, active in db.execute(
            """SELECT h.data,h.checksum,h.revision,r.revision,r.kind,r.data
               FROM record_history h JOIN records r ON r.id=h.record_id"""
        ):
            check(0 < current - revision <= HISTORY_LIMIT, "integrity")
            item = {"data": body, "checksum": checksum}
            if kind == "profiles":
                validated(item, Profile)
            else:
                check(kind == "materials", "integrity")
                stored = validated(item, Recipe)
                try:
                    current_preset = Recipe.model_validate_json(active)
                except ValueError as exc:
                    raise Problem("integrity") from exc
                check(stored.personal == current_preset.personal, "integrity")
    if version >= 10:
        verify_workshop(db)
    if not previous_schema or version >= 9:
        verify_backup(db)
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


def strip_local_authority(db: sqlite3.Connection) -> None:
    """Archive copies cannot prove a local movement check or recover an open session."""
    db.execute("DELETE FROM credentials")
    db.execute("DELETE FROM config WHERE key IN ('usbActive','usbMotion')")


def sqlite_snapshot(cfg: Config, dest: Path, *, previous_schema: bool = False) -> dict[str, str]:
    with (
        closing(sqlite3.connect(cfg.root / "state.sqlite", timeout=3)) as src,
        closing(sqlite3.connect(dest)) as out,
    ):
        src.execute("PRAGMA trusted_schema=OFF")
        out.execute("PRAGMA trusted_schema=OFF")
        estimate = (
            src.execute("PRAGMA page_size").fetchone()[0]
            * src.execute("PRAGMA page_count").fetchone()[0]
        )
        check(estimate <= MAX_DB, "limit")
        available(dest.parent, estimate * 2)
        src.backup(out, pages=128)
        out.execute("PRAGMA journal_mode=DELETE")
        strip_local_authority(out)
        out.commit()
        out.execute("VACUUM")
        check(out.execute("PRAGMA integrity_check").fetchone() == ("ok",), "integrity")
        return assets(out, previous_schema=previous_schema)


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
    with src.open("rb") as data:
        decrypt_stream(data, dest, key, limit)


def decrypt_stream(data: BinaryIO, dest: Path, key: bytes, limit: int) -> None:
    n = len(MAGIC) + 12
    size = os.fstat(data.fileno()).st_size
    check(n + 16 < size <= limit, "integrity")
    available(dest.parent, 2 * size)
    with dest.open("xb") as out:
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


def pack(cfg: Config, cache: Path, target: Path, key: bytes, limit: int) -> None:
    with target.open("xb") as out:
        pack_stream(cfg, cache, out, key, limit)


def pack_stream(
    cfg: Config,
    cache: Path,
    out: BinaryIO,
    key: bytes,
    limit: int,
    *,
    previous_version: str | None = None,
) -> None:
    db = cache / "state.sqlite"
    refs = sqlite_snapshot(cfg, db, previous_schema=previous_version is not None)
    files = {"state.sqlite": db, **{name: cfg.root / name for name in refs}}
    total = 0
    for name, file in files.items():
        check(
            not file.parent.is_symlink() and file.is_file() and not file.is_symlink(), "integrity"
        )
        total += file.stat().st_size
        if name in refs:
            check(checksum(file) == refs[name], "integrity")
    check(total + len(files) * 1024 + 16384 <= limit, "limit")
    if hasattr(os, "fstatvfs"):
        statfs = os.fstatvfs(out.fileno())
        check(
            statfs.f_bavail * statfs.f_frsize > total + len(files) * 1024 + RESERVE, "storage", 507
        )
    else:
        available(cache, total + len(files) * 1024)
    header = json.dumps(
        {
            "version": 1,
            "app": previous_version or VERSION,
            "created": now(),
            "database": checksum(db),
        }
    ).encode()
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


def extract(
    cfg: Config, tarpath: Path, dest: Path, *, allow_empty: bool = False
) -> tuple[dict[str, Any], dict[str, str], int]:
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
    check(
        type(meta.get("created")) is int and 0 < meta["created"] < 253402300800,
        "integrity",
    )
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
            db.execute("SELECT 1 FROM users WHERE role='admin' AND disabled=0").fetchone()
            or (allow_empty and db.execute("SELECT 1 FROM users LIMIT 1").fetchone() is None),
            "integrity",
        )
    return meta, hashes, total


def disable_external_access(db: sqlite3.Connection) -> None:
    """Drop all bearer credentials and restore to a quiet local simulator."""
    simulator = db.execute(
        "SELECT data FROM records WHERE kind='profiles' AND id='simulator'"
    ).fetchone()
    check(simulator and Profile.model_validate_json(simulator[0]).simulated, "integrity")
    current = db.execute("SELECT value FROM config WHERE key='mqtt'").fetchone()
    settings = Broker.model_validate(
        {**(json.loads(current[0]) if current else {}), "enabled": False}
    )
    # Recheck imported and older backups as well as locally created ones.
    strip_local_authority(db)
    db.executemany(
        "INSERT OR REPLACE INTO config VALUES (?,?)",
        [("profile", json.dumps("simulator")), ("mqtt", settings.model_dump_json())],
    )
    db.execute(
        "UPDATE records SET data=json_set(data,'$.config.enabled',json('false')) WHERE kind='cameras'"
    )
    db.execute(
        "UPDATE records SET data=json_set(data,'$.options.enabled',json('false')) WHERE kind='plugins'"
    )


def unpack(cfg: Config, tarpath: Path, dest: Path) -> dict[str, Any]:
    meta, hashes, total = extract(cfg, tarpath, dest)
    # Apply the same migrations as a normal boot, within the staging directory.
    stage = Store(dest, cfg.quota)
    try:
        check(assets(stage.db) == hashes, "integrity")
        usage = stage.usage()
        check(usage["files"] == total, "integrity")
        check(sum(usage.values()) <= cfg.quota, "storage", 413)
        disable_external_access(stage.db)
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


def install_snapshot(
    stage: Path,
    target: Path,
    source: sqlite3.Connection,
    dest: sqlite3.Connection,
    *,
    previous_schema: bool = False,
) -> None:
    """Commit the database only after all referenced files have been verified."""
    before = assets(dest, previous_schema=previous_schema)
    after = assets(source, previous_schema=previous_schema)
    missing = []
    for name, expected in after.items():
        path = target / name
        check(not path.parent.is_symlink() and not path.is_symlink(), "integrity")
        if path.exists():
            check(path.is_file() and checksum(path) == expected, "integrity")
        else:
            missing.append(name)
    for name in missing:
        path = target / name
        path.parent.mkdir(mode=0o700, exist_ok=True)
        os.replace(stage / name, path)
    deadline = time.monotonic() + (90 if previous_schema else 30)

    def progress(status: int, remaining: int, total: int) -> None:
        if time.monotonic() > deadline:
            raise Problem("backupTimeout", 503)

    source.backup(dest, pages=128, progress=progress)
    for name in before.keys() - after.keys():
        path = target / name
        if not path.parent.is_symlink() and not path.is_symlink():
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass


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

    def _identity(self, file: Path, sha: str) -> dict[str, Any]:
        # A local receipt is a display hint, never a substitute for opening
        # and verifying the complete archive again before a restore.
        def identity(path: Path) -> list[int]:
            info = path.stat(follow_symlinks=False)
            return [info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns]

        return {"sha256": sha, "archive": identity(file), "key": identity(self.key)}

    def _history(self, file: Path, sha: str) -> dict[str, int]:
        receipt = file.with_suffix(".verification.json")
        try:
            if not receipt.is_file() or receipt.is_symlink() or receipt.stat().st_size > 2048:
                return {}
            details = json.loads(receipt.read_bytes())
            if not isinstance(details, dict) or details.get("identity") != self._identity(
                file, sha
            ):
                return {}
            history = {
                name: details[name]
                for name in ("archiveCreated", "verifiedAt", "restoredAt")
                if type(details.get(name)) is int and 0 < details[name] < 253402300800
            }
            return history if "verifiedAt" in history and "archiveCreated" in history else {}
        except (OSError, ValueError, RecursionError):
            return {}

    def record_check(self, key: str, sha: str, created: int, restored: bool = False) -> None:
        try:
            file = self.resolve(key)
            history = self._history(file, sha)
            history.update(archiveCreated=created, verifiedAt=now())
            if restored:
                history["restoredAt"] = history["verifiedAt"]
            data = {"identity": self._identity(file, sha), **history}
            with tempfile.TemporaryDirectory(dir=self.path, prefix=".stage-") as tmp:
                receipt = Path(tmp) / "receipt"
                receipt.write_text(json.dumps(data))
                receipt.chmod(0o600)
                os.replace(receipt, file.with_suffix(".verification.json"))
        except (OSError, Problem):
            # An optional receipt cannot undo an already completed restore.
            pass

    def describe(self, key: str) -> dict[str, Any]:
        file = self.resolve(key)
        stat = file.stat()
        side = file.with_suffix(".sha256")
        sha = (
            side.read_text().strip()
            if side.is_file() and not side.is_symlink() and side.stat().st_size <= 128
            else checksum(file)
        )
        return {
            "id": key,
            "size": stat.st_size,
            "created": int(stat.st_mtime),
            "sha256": sha,
            **self._history(file, sha),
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
        with self.open(src) as (_, report):
            entry = self.commit(src, "i")
            self.record_check(entry["id"], entry["sha256"], report["created"])
            return self.describe(entry["id"])

    def inspect(self, key: str) -> dict[str, Any]:
        src = self.resolve(key)
        with self.open(src) as (_, report):
            sha = checksum(src)
            self.record_check(key, sha, report["created"])
            return {**report, "sha256": sha}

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
                source.execute(
                    "INSERT OR REPLACE INTO config VALUES ('device',?)", (json.dumps(device),)
                )
                source.commit()
                install_snapshot(stage, target, source, dest)
            return {"recovery": recovery, "report": report}

    def delete(self, key: str) -> None:
        file = self.resolve(key)
        file.unlink()
        file.with_suffix(".sha256").unlink(missing_ok=True)
        file.with_suffix(".verification.json").unlink(missing_ok=True)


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
