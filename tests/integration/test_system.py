"""Backup boundaries exercised through real HTTP, SQLite and encrypted disk artifacts."""

import secrets
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest
from openlaserpi.core import digest
from openlaserpi.system.vault import MAGIC, disable_external_access, sqlite_snapshot

BACKUPS = "/api/system/backups"
NAME = "private-workpiece.nc"
BODY = b"G21 G90\nM5\nG0 X10 Y5\n"


def backup(client):
    response = client.post(BACKUPS)
    assert response.status_code == 200, response.text
    data = response.json()
    return BACKUPS + "/" + data["id"], data


def proof(info, account):
    return {"confirmation": "RESTORE", "password": account["password"], "sha256": info["sha256"]}


def sign_in(client, setup_data):
    data = {field: setup_data[field] for field in ("name", "password")}
    assert client.post("/api/login", json=data).status_code == 200


def test_usb_evidence_is_excluded_both_at_capture_and_for_old_archives(client, tmp_path):
    svc = client.app.state.service
    client.portal.call(svc.db.set, "usbMotion", "9" * 64)
    dest = tmp_path / "copy.sqlite"
    sqlite_snapshot(svc.cfg, dest)
    with closing(sqlite3.connect(dest)) as saved:
        query = "SELECT key FROM config WHERE key IN ('usbMotion','usbActive')"
        assert not saved.execute(query).fetchall()
        saved.execute("INSERT INTO config VALUES ('usbMotion','1'),('usbActive','{}')")
        disable_external_access(saved)
        assert not saved.execute(query).fetchall()
    assert client.portal.call(svc.db.setting, "usbMotion") == "9" * 64


def test_restoring_a_machine_database_never_restores_local_permission(client, setup_data):
    db = client.app.state.service.db
    client.portal.call(db.set, "usbMotion", "9" * 64)
    path, info = backup(client)
    client.portal.call(db.set, "usbActive", {"profile": "local"})
    assert not client.get("/api/health").json()["safe"]
    assert client.post(path + "/restore", json=proof(info, setup_data)).status_code == 409
    assert client.portal.call(db.setting, "usbActive") == {"profile": "local"}
    client.portal.call(db.set, "usbActive", None)
    assert client.post(path + "/restore", json=proof(info, setup_data)).status_code == 200
    sign_in(client, setup_data)
    assert client.get("/api/status").json()["machine"]["simulation"]
    current = client.app.state.service.db
    assert client.portal.call(current.setting, "usbMotion") is None
    assert client.portal.call(current.setting, "usbActive") is None


def test_restore_reconciles_every_store(client, setup_data, tmp_path):
    token = client.post("/api/tokens", json={"name": "Test"}).json()["token"]
    file = client.post("/api/files", files={"file": (NAME, BODY)}).json()
    job = client.post("/api/jobs", json={"file": file["id"]}).json()
    camera = client.post(
        "/api/cameras", json={"name": "Chart", "provider": "chart", "enabled": True}
    ).json()
    photo = client.post(f"/api/cameras/{camera['id']}/snapshot").json()
    picture = "/api/captures/" + photo["id"]
    jpeg = client.get(picture).content
    template = client.get("/api/plugins/examples").json()[0]
    draft = client.post("/api/plugins/inspect", json=template).json()
    draft.pop("provides")
    plugin = client.post("/api/plugins", json={**draft, "approved": True}).json()
    url = "/api/plugins/" + plugin["id"]
    assert client.put(url + "?revision=1", json={"enabled": True}).status_code == 200
    assert client.post(url + "/copy/project").status_code == 200
    preset = client.post(
        "/api/materials",
        json={
            "name": "My private material",
            "version": 1,
            "personal": True,
            "favorite": True,
            "category": "Wood",
            "thickness": 4,
            "settings": {"operation": "cut", "speed": 400, "power": 0},
        },
    ).json()
    assert preset["data"]["favorite"]
    path, info = backup(client)
    content = client.get(path).content
    assert content.startswith(MAGIC)
    assert digest(content) == info["sha256"] and info["size"] == len(content)
    assert all(
        value not in content
        for value in (BODY, NAME.encode(), jpeg, b"SQLite format", token.encode())
    )
    assert ((tmp_path / "private" / "recovery.key").stat().st_mode & 0o777) == 0o600
    report = client.post(path + "/inspect").json()
    assert report["files"] == report["captures"] == report["jobs"] == report["projects"] == 1
    assert client.delete(picture).status_code == 200
    assert client.delete("/api/files/" + file["id"]).status_code == 200
    assert client.post("/api/folders", json={"name": "Added later"}).status_code == 200
    assert client.delete("/api/studio/materials/" + preset["id"] + "?revision=1").status_code == 200
    unlock = proof(info, setup_data)
    response = client.post(path + "/restore", json=unlock)
    assert response.status_code == 200, response.text
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer " + token}).status_code == 401
    sign_in(client, setup_data)
    assert client.get("/api/files").json()["folders"] == []
    assert client.get("/api/files/" + file["id"] + "/download").content == BODY
    assert client.get(picture).content == jpeg
    assert preset in client.get("/api/materials").json()
    assert not client.get("/api/cameras").json()[0]["enabled"]
    assert not client.get("/api/plugins").json()["items"][0]["options"]["enabled"]
    assert client.get("/api/jobs/" + job["id"]).json()["state"] == "queued"
    assert client.get("/api/status").json()["machine"]["state"] == "idle"
    rescue = response.json()["recovery"]
    assert rescue["id"].startswith("r")
    again = client.post(BACKUPS + "/" + rescue["id"] + "/restore", json=proof(rescue, setup_data))
    assert again.status_code == 200, again.text
    sign_in(client, setup_data)
    assert client.get("/api/files").json()["folders"] == ["Added later"]
    assert client.get(picture).status_code == 404
    assert preset not in client.get("/api/materials").json()


def test_restore_controls_and_archive_import(client, setup_data, tmp_path):
    path, info = backup(client)
    payload = client.get(path).content
    assert client.delete(path).status_code == 200
    assert client.get(path).status_code == 404
    imported = client.post(BACKUPS + "/import", content=payload)
    assert imported.status_code == 200
    route = BACKUPS + "/" + imported.json()["id"] + "/restore"
    request = proof(info, setup_data)
    for field, value, code in [
        ("password", "bad", 403),
        ("confirmation", "yes", 422),
        ("sha256", "1" * 64, 400),
    ]:
        res = client.post(route, json={**request, field: value})
        assert res.status_code == code
    src = tmp_path / "backups" / (imported.json()["id"] + ".olpb")
    src.write_bytes(payload[:99] + bytes((payload[99] ^ 1,)) + payload[100:])
    assert (
        client.post(route, json=proof({"sha256": digest(src.read_bytes())}, setup_data)).json()[
            "code"
        ]
        == "integrity"
    )
    assert len(client.get(BACKUPS).json()) == 1
    assert client.get("/api/me").status_code == 200
    assert not list((tmp_path / "backups").glob(".stage-*"))


def test_corrupt_and_wrong_key_never_admitted(client, tmp_path):
    path, _ = backup(client)
    data = client.get(path).content
    for bad in (b"empty", data[:250], data[:-1] + bytes([data[-1] ^ 127]), data + b"tail"):
        assert client.post(BACKUPS + "/import", content=bad).json()["code"] == "integrity"
    key = tmp_path / "private" / "recovery.key"
    key.write_bytes(secrets.token_bytes(32))
    assert client.post(BACKUPS + "/import", content=data).json()["code"] == "integrity"
    key.unlink()
    assert client.post(BACKUPS + "/import", content=data).json()["code"] == "recoveryKey"
    assert client.post(BACKUPS).json()["code"] == "recoveryKey"
    assert len(client.get(BACKUPS).json()) == 1
    assert client.get("/api/me").status_code == 200


def test_mutations_locked_during_backup(client, monkeypatch):
    running = threading.Event()
    release = threading.Event()
    vault = client.app.state.service.vault
    create = vault.create

    def slow():
        running.set()
        assert release.wait(5)
        return create()

    monkeypatch.setattr(vault, "create", slow)
    with ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(client.post, BACKUPS)
        try:
            assert running.wait(5)
            assert client.get("/api/health").json()["safe"] is False
            assert client.get("/api/me").status_code == 200
            assert client.post("/api/machine/control", json={"action": "home"}).status_code == 503
            assert client.post("/api/folders", json={"name": "Conflict"}).status_code == 503
            assert client.post(BACKUPS).status_code == 503
        finally:
            release.set()
        assert first.result().status_code == 200
    assert client.post("/api/folders", json={"name": "Allowed"}).status_code == 200


@pytest.mark.usefixtures("example_profiles")
def test_backup_state_and_diagnostics(client, setup_data):
    assert client.post("/api/files", files={"file": (NAME, BODY)}).status_code == 200
    assert client.post("/api/profiles/grbl/select").status_code == 200
    svc = client.app.state.service
    assert client.get("/api/status").json()["machine"]["state"] == "disconnected"
    assert client.post(BACKUPS).is_success
    assert svc.machine.key == "grbl"
    client.portal.call(svc.db.set, "usbActive", {"profile": "grbl"})
    assert client.post(BACKUPS).json()["code"] == "unsafeState"
    client.portal.call(svc.db.set, "usbActive", None)
    assert client.post("/api/profiles/simulator/select").status_code == 200
    assert client.post("/api/machine/inject", json={"kind": "alarm"}).status_code == 200
    assert client.post(BACKUPS).json()["code"] == "unsafeState"
    diag = client.get("/api/system")
    for secret in (
        NAME,
        setup_data["name"],
        setup_data["password"],
        "olp_session",
        "private/",
        "olp_",
    ):
        assert secret not in diag.text
    assert diag.json()["storage"]["usage"] == len(BODY)
    assert diag.json()["events"]


@pytest.mark.parametrize("role", ["operator", "monitor"])
def test_scopes_and_maintenance(client, role):
    key, _ = backup(client)
    user = {"name": "viewer", "password": secrets.token_urlsafe(16)}
    assert client.post("/api/users", json={**user, "role": role}).status_code == 200
    raw = client.post("/api/tokens", json={"name": "external", "scope": "operate"}).json()["token"]
    assert client.get(BACKUPS, headers={"Authorization": "Bearer " + raw}).status_code == 403
    assert (
        client.get("/api/system/access", headers={"Authorization": "Bearer " + raw}).status_code
        == 403
    )
    sign_in(client, user)
    for url in ("/api/system", "/api/system/access", BACKUPS, key):
        assert client.get(url).status_code == 403
    assert client.post(BACKUPS).status_code == 403
    assert client.post(BACKUPS + "/import", content=b"x").status_code == 403
    assert client.delete(key).status_code == 403
