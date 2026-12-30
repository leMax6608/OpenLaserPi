"""Create and restore service state across a native release boundary.

The installer owns the checkpoint directory and redirects a regular archive file.
Only the stopped service's account touches its data and parses SQLite and tar.
Do not start Store here. That would migrate a database before the switch.
"""

import fcntl
import json
import os
import re
import sqlite3
import stat
import sys
import tempfile
from contextlib import closing, contextmanager
from pathlib import Path
from typing import BinaryIO

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from openlaserpi.core import MIGRATIONS, Config, Problem, check  # noqa: E402
from openlaserpi.database.store import now  # noqa: E402
from openlaserpi.system import vault  # noqa: E402

DATA = Path("/var/lib/openlaserpi")
RELEASES = Path("/opt/openlaserpi/releases")
MAX_SCHEMA = len(list(MIGRATIONS.glob("*.sql")))
MIN_SCHEMA = 6


def stopped(db: sqlite3.Connection, schema: int) -> None:
    db.execute("PRAGMA trusted_schema=OFF")
    check(MIN_SCHEMA <= schema <= MAX_SCHEMA, "integrity")
    check(db.execute("PRAGMA user_version").fetchone()[0] == schema, "integrity")
    check(
        not db.execute("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')").fetchone(),
        "integrity",
    )
    check(
        not db.execute(
            "SELECT 1 FROM jobs WHERE state IN ('running','paused','aborting') LIMIT 1"
        ).fetchone(),
        "busy",
    )
    session = db.execute("SELECT value FROM config WHERE key='usbActive'").fetchone()
    check(not session or json.loads(session[0]) is None, "busy")
    row = db.execute("SELECT value FROM config WHERE key='profile'").fetchone()
    key = json.loads(row[0]) if row else "simulator"
    record = db.execute(
        "SELECT data FROM records WHERE kind='profiles' AND id=?", (key,)
    ).fetchone()
    # The live service checks disconnection before stopping. Keep the saved
    # profile for updates. Restores independently return to the simulator.
    check(
        record and json.loads(record[0])["protocol"] in ("simulator", "grbl", "grblhal", "fluidnc"),
        "busy",
    )


@contextmanager
def locked(cfg: Config):
    root = cfg.root
    for folder in (root, root / "blobs", root / "private", root / "backups"):
        check(folder.is_dir() and not folder.is_symlink(), "integrity")
    for name in (
        ".lock",
        "state.sqlite",
        "state.sqlite-wal",
        "state.sqlite-shm",
        "state.sqlite-journal",
        "captures",
    ):
        check(not (root / name).is_symlink(), "integrity")
    check((root / "state.sqlite").is_file(), "integrity")
    with (root / ".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        store = vault.Vault(cfg)
        with tempfile.TemporaryDirectory(dir=root / "backups", prefix=".stage-") as temp:
            yield store, Path(temp)


def save(
    cfg: Config,
    output: BinaryIO,
    version: str,
    schema: int,
    *,
    rescue: bool = False,
    fallback: tuple[str, int] | None = None,
):
    check(stat.S_ISREG(os.fstat(output.fileno()).st_mode), "storage")
    with locked(cfg) as (store, stage):
        with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
            # A failed first boot can leave the prior transaction intact.
            # Accept that exact earlier release only for a rescue, never an update.
            if (
                rescue
                and fallback
                and schema != fallback[1]
                and db.execute("PRAGMA user_version").fetchone()[0] == fallback[1]
            ):
                version, schema = fallback
            stopped(db, schema)
        # A rescue made immediately before rollback must use the existing key.
        key = store.secret(create=not rescue)
        vault.pack_stream(cfg, stage, output, key, store.limit, previous_version=version)


def restore(cfg: Config, source: BinaryIO, version: str, schema: int, current: int):
    check(stat.S_ISREG(os.fstat(source.fileno()).st_mode), "integrity")
    with locked(cfg) as (store, stage):
        plain = stage / "before.tar"
        vault.decrypt_stream(source, plain, store.secret(), store.limit)
        meta, hashes, _ = vault.extract(cfg, plain, stage, allow_empty=True)
        plain.unlink()
        check(meta["app"] == version, "integrity")
        with (
            closing(sqlite3.connect(stage / "state.sqlite")) as saved,
            closing(sqlite3.connect(cfg.root / "state.sqlite")) as live,
        ):
            stopped(saved, schema)
            live_schema = live.execute("PRAGMA user_version").fetchone()[0]
            stopped(live, schema if live_schema == schema else current)
            check(vault.assets(saved, previous_schema=True) == hashes, "integrity")
            vault.disable_external_access(saved)
            saved.execute(
                "INSERT INTO audit(time,actor,event,target,result) VALUES(?,?,?,?,?)",
                (now(), "system", "nativeRollback", version, "ok"),
            )
            saved.commit()
            vault.install_snapshot(stage, cfg.root, saved, live, previous_schema=True)


def identity(directory: Path) -> tuple[str, int]:
    check(directory.resolve() == directory and directory.parent == RELEASES, "integrity")
    match = re.fullmatch(r"([0-9][0-9a-z.-]{1,60})-[a-f0-9]{16}", directory.name)
    check(match and (directory / "ready").is_file(), "integrity")
    migrations = sorted((directory / "backend/migrations").glob("*.sql"))
    check(
        [f.name[:3] for f in migrations] == [f"{i + 1:03}" for i in range(len(migrations))],
        "integrity",
    )
    return match[1], len(migrations)


def main():
    os.umask(0o077)
    check(os.geteuid() != 0 and len(sys.argv) == 4, "invalid")
    _, mode, directory, quota = sys.argv
    version, schema = identity(Path(directory))
    check(re.fullmatch(r"[0-9]{1,9}", quota), "invalid")
    cfg = Config(
        DATA, ROOT / "frontend/dist", max_file=32 * vault.MIB, quota=max(32, int(quota)) * vault.MIB
    )
    if mode == "restore":
        restore(cfg, sys.stdin.buffer, version, schema, MAX_SCHEMA)
    elif mode == "rescue":
        save(cfg, sys.stdout.buffer, *identity(ROOT), rescue=True, fallback=(version, schema))
    elif mode == "save":
        save(cfg, sys.stdout.buffer, version, schema)
    else:
        raise Problem("invalid")


if __name__ == "__main__":
    try:
        with vault.vault_errors():
            main()
    except Problem as error:
        raise SystemExit(
            f"Cannot process the native checkpoint ({error.code}). Check disk space, the recovery key, data integrity and pending machine activity."
        ) from None
