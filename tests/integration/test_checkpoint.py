"""Native installer snapshots, including a real upgrade from schema six."""

import importlib.util
import os
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidTag
from fastapi.testclient import TestClient
from openlaserpi import VERSION
from openlaserpi.core import MIGRATIONS, Config, Problem, digest
from openlaserpi.database import store
from openlaserpi.main import create_app
from openlaserpi.system.vault import MAGIC, Vault

pytest.importorskip("fcntl")
FILE = Path(__file__).resolve().parents[2] / "deployment/raspberry-pi/checkpoint.py"
spec = importlib.util.spec_from_file_location("checkpoint", FILE)
checkpoint = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checkpoint)
OLD = "0.1.0-alpha.1"
SCHEMA = len(list(MIGRATIONS.glob("*.sql")))
BODY = b"G21 G90\nM5\nG0 X13 Y15\n"
PRESET = {
    "name": "Holz 4 mm",
    "category": "Holz",
    "personal": True,
    "favorite": True,
    "thickness": 4,
    "version": 1,
    "settings": {"operation": "cut", "speed": 400, "power": 0},
}


@pytest.fixture
def cfg(tmp_path):
    return Config(tmp_path / "data", tmp_path / "web")


def session(cfg):
    return TestClient(create_app(cfg), headers={"x-openlaserpi": "1"})


def login(client, setup_data):
    info = {k: setup_data[k] for k in ("name", "password")}
    assert client.post("/api/login", json=info).is_success


def save(cfg, path, version=VERSION, schema=SCHEMA, rescue=False):
    with path.open("xb") as out:
        checkpoint.save(cfg, out, version, schema, rescue=rescue)


def restore(cfg, path, version=VERSION, schema=SCHEMA, current=SCHEMA):
    with path.open("rb") as source:
        checkpoint.restore(cfg, source, version, schema, current)


def test_roll_back_migration_and_recover_missing_content(cfg, tmp_path, setup_data, monkeypatch):
    legacy = tmp_path / "sql"
    legacy.mkdir()
    for migration in sorted(MIGRATIONS.glob("*.sql"))[:6]:
        shutil.copyfile(migration, legacy / migration.name)
    with monkeypatch.context() as patch:
        patch.setattr(store, "MIGRATIONS", legacy)
        with session(cfg) as client:
            assert client.post("/api/setup", json=setup_data).is_success
            file = client.post("/api/files", files={"file": ("test.nc", BODY)}).json()
            url = "/api/files/" + file["id"]
            material = client.post("/api/materials", json=PRESET).json()
            token = client.post("/api/tokens", json={"name": "Test"}).json()["token"]
            camera = client.post(
                "/api/cameras", json={"name": "Test", "provider": "chart", "enabled": True}
            ).json()
            image = client.post(f"/api/cameras/{camera['id']}/snapshot").json()
            photo = "/api/captures/" + image["id"]
            jpeg = client.get(photo).content
            assert jpeg.startswith(b"\xff\xd8")
    before = tmp_path / "before.olpb"
    save(cfg, before, OLD, 6)
    encrypted = before.read_bytes()
    assert encrypted.startswith(MAGIC)
    assert all(
        value not in encrypted
        for value in (BODY, jpeg, token.encode(), b"SQLite format", b"Holz 4 mm")
    )
    with session(cfg) as client:
        login(client, setup_data)
        assert material in client.get("/api/materials").json()
        assert client.delete(url).is_success
        assert client.delete(photo).is_success
        assert client.delete(f"/api/studio/materials/{material['id']}?revision=1").is_success
        fresh = client.post("/api/files", files={"file": ("next.gc", b"G21 G90\nM5\n")}).json()
        assert fresh["id"] != file["id"]
    with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (SCHEMA,)
    assert not (cfg.root / "blobs" / digest(BODY)).exists()
    assert not (cfg.root / "captures" / (image["id"] + ".jpg")).exists()
    rescue = tmp_path / "rescue.olpb"
    save(cfg, rescue, rescue=True)
    restore(cfg, before, OLD, 6)
    assert (cfg.root / "blobs" / digest(BODY)).read_bytes() == BODY
    assert (cfg.root / "captures" / (image["id"] + ".jpg")).read_bytes() == jpeg
    with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (6,)
        assert not db.execute(
            "SELECT 1 FROM sqlite_master WHERE name IN ('profile_history','record_history')"
        ).fetchone()
        assert not db.execute("SELECT 1 FROM credentials").fetchone()
        assert db.execute("SELECT event FROM audit ORDER BY id DESC LIMIT 1").fetchone() == (
            "nativeRollback",
        )
    with session(cfg) as client:
        assert (
            client.get("/api/me", headers={"Authorization": "Bearer " + token}).status_code == 401
        )
        login(client, setup_data)
        assert client.get(url + "/download").content == BODY
        assert client.get(photo).content == jpeg
        assert material in client.get("/api/materials").json()
        assert client.get("/api/cameras").json()[0]["enabled"] is False
        assert client.get("/api/status").json()["machine"]["state"] == "idle"
    restore(cfg, rescue)
    with session(cfg) as client:
        login(client, setup_data)
        assert client.get("/api/files/" + fresh["id"] + "/download").content == b"G21 G90\nM5\n"
        assert client.get(photo).status_code == 404
        assert material not in client.get("/api/materials").json()


def test_checkpoint_excludes_running_service(cfg, tmp_path, setup_data):
    with session(cfg) as client:
        assert client.post("/api/setup", json=setup_data).is_success
        with pytest.raises(BlockingIOError):
            save(cfg, tmp_path / "active.olpb")
    before = tmp_path / "before.olpb"
    save(cfg, before)
    with session(cfg), pytest.raises(BlockingIOError):
        restore(cfg, before)


def test_unpaired_upgrade_does_not_create_an_account(cfg, tmp_path):
    with session(cfg) as client:
        assert client.get("/api/setup").json()["ready"] is False
    before = tmp_path / "before.olpb"
    save(cfg, before)
    # This special case must not relax ordinary backup import.
    with pytest.raises(Problem), Vault(cfg).open(before):
        pass
    restore(cfg, before)
    with session(cfg) as client:
        assert client.get("/api/setup").json()["ready"] is False


@pytest.mark.parametrize(
    "issue",
    [
        "key",
        "missing-key",
        "corrupt",
        "version",
        "schema",
        "file",
        "size",
        "origin",
        "usb",
        "symlink",
        "camera-link",
    ],
)
def test_failed_restore_preserves_state(cfg, tmp_path, setup_data, issue):
    with session(cfg) as client:
        assert client.post("/api/setup", json=setup_data).is_success
        assert client.post("/api/files", files={"file": ("test.gcode", BODY)}).is_success
    before = tmp_path / "before.olpb"
    save(cfg, before)
    args = {}
    key = cfg.root / "private/recovery.key"
    blob = cfg.root / "blobs" / digest(BODY)
    with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
        db.execute("INSERT INTO folders VALUES('later',123)")
        db.commit()
    if issue == "key":
        key.write_bytes(os.urandom(32))
    elif issue == "missing-key":
        key.unlink()
        with pytest.raises(Problem):
            save(cfg, tmp_path / "rescue.olpb", rescue=True)
        assert not key.exists()
    elif issue == "corrupt":
        payload = bytearray(before.read_bytes())
        payload[len(payload) // 2] ^= 1
        before.write_bytes(payload)
    elif issue == "version":
        args["version"] = OLD
    elif issue == "schema":
        args["schema"] = 6
    elif issue == "file":
        blob.write_bytes(b"bad")
    elif issue == "size":
        before.write_bytes(MAGIC)
    elif issue == "usb":
        with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
            db.execute("INSERT OR REPLACE INTO config VALUES('usbActive','{}')")
            db.commit()
    elif issue == "origin":
        with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
            db.execute("INSERT OR REPLACE INTO config VALUES('profile','\"sculpfun-s30\"')")
            db.commit()
    elif issue == "symlink":
        blob.unlink()
        blob.symlink_to(tmp_path / "outside")
    elif issue == "camera-link":
        (cfg.root / "captures").rmdir()
        (cfg.root / "captures").symlink_to(tmp_path)
    with pytest.raises((Problem, InvalidTag)):
        restore(cfg, before, **args)
    assert not (tmp_path / "outside").exists()
    with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
        assert db.execute("SELECT * FROM folders").fetchall() == [("later", 123)]
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert not db.execute("SELECT 1 FROM audit WHERE event='nativeRollback'").fetchone()


def test_failed_first_boot_keeps_previous_transaction_recoverable(cfg, tmp_path, monkeypatch):
    legacy = tmp_path / "sql"
    legacy.mkdir()
    for migration in sorted(MIGRATIONS.glob("*.sql"))[:6]:
        shutil.copyfile(migration, legacy / migration.name)
    monkeypatch.setattr(store, "MIGRATIONS", legacy)
    with session(cfg) as client:
        assert not client.get("/api/setup").json()["ready"]
    before = tmp_path / "before.olpb"
    save(cfg, before, OLD, 6)
    with pytest.raises(Problem):
        save(cfg, tmp_path / "unexpected.olpb")
    with (tmp_path / "rescue.olpb").open("xb") as out:
        checkpoint.save(cfg, out, VERSION, SCHEMA, rescue=True, fallback=(OLD, 6))
    restore(cfg, before, OLD, 6, current=SCHEMA)
    with closing(sqlite3.connect(cfg.root / "state.sqlite")) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (6,)


def test_build_identity_requires_the_exact_installed_tree(tmp_path, monkeypatch):
    releases = tmp_path.resolve() / "releases"
    monkeypatch.setattr(checkpoint, "RELEASES", releases)
    candidate = releases / (OLD + "-" + "f" * 16)
    migrations = candidate / "backend/migrations"
    migrations.mkdir(parents=True)
    for migration in sorted(MIGRATIONS.glob("*.sql"))[:6]:
        shutil.copyfile(migration, migrations / migration.name)
    with pytest.raises(Problem):
        checkpoint.identity(candidate)
    (candidate / "ready").touch()
    assert checkpoint.identity(candidate) == (OLD, 6)
    link = releases / ("0.1.0-alpha.2-" + "b" * 16)
    link.symlink_to(candidate)
    with pytest.raises(Problem):
        checkpoint.identity(link)
    (migrations / "002-library.sql").unlink()
    with pytest.raises(Problem):
        checkpoint.identity(candidate)


def test_disconnected_laser_allows_maintenance_and_checkpoint(tmp_path, setup_data):
    from openlaserpi.configuration.profiles import builtin_profiles

    guard = tmp_path / "maintenance"
    cfg = Config(tmp_path / "data", tmp_path / "web", maintenance=guard)
    with session(cfg) as client:
        assert client.post("/api/setup", json=setup_data).is_success
        db = client.app.state.service.db
        model = builtin_profiles()["grbl"]
        client.portal.call(db.save, "profiles", "grbl", model.name, model.model_dump(), "fixture")
        assert client.post("/api/profiles/grbl/select").is_success
        guard.touch()
        assert client.get("/api/health").json()["safe"]
        client.portal.call(db.set, "usbActive", {"profile": "grbl"})
        assert not client.get("/api/health").json()["safe"]
        client.portal.call(db.set, "usbActive", None)
    guard.unlink()
    path = tmp_path / "before.olpb"
    save(cfg, path)
    restore(cfg, path)
    with session(cfg) as client:
        login(client, setup_data)
        assert client.get("/api/status").json()["machine"]["simulation"]
