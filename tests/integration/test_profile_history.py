"""Profile versions preserve operator input independently of controller ownership."""

import secrets
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest
from openlaserpi.configuration import history
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import MIGRATIONS, Problem, compact_json, digest
from openlaserpi.database.store import Store


def new(client):
    base = next(
        row["data"] for row in client.get("/api/profiles").json() if row["id"] == "sculpfun-s30"
    )
    draft = {
        **base,
        "name": "Workshop",
        "variant": "Test fixture",
        "port": "/dev/serial/by-id/fixture",
        "notes": "Review locally",
    }
    response = client.post("/api/profiles", json=draft)
    assert response.status_code == 200
    return "/api/profiles/" + response.json()["id"], draft


def update(client, path, draft, rev):
    result = client.put(path + f"?revision={rev}", json=draft)
    assert result.status_code == 200, result.text
    return result.json()


def restore(client, path, revision=2, source=1, confirm=True):
    return client.post(
        path + "/restore", json={"revision": revision, "source": source, "confirm": confirm}
    )


@pytest.mark.usefixtures("example_profiles")
def test_restore_never_selects_or_opens_a_profile(client, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("No USB access permitted")

    monkeypatch.setattr("serial.Serial.open", forbidden)
    before = client.get("/api/status").json()
    path, draft = new(client)
    assert client.get(path + "/history").json()["previous"] == []
    changed = {**draft, "notes": "Different", "width": 200, "port": "/dev/tty-placeholder"}
    row = update(client, path, changed, 1)
    assert row["revision"] == 2
    summary = client.get(path + "/history").json()
    assert summary["current"]["data"] == changed
    assert summary["previous"][0]["data"] == draft
    result = restore(client, path)
    assert result.status_code == 200 and result.json()["data"] == draft
    assert result.json()["revision"] == 3
    summary = client.get(path + "/history").json()
    assert [r["data"] for r in summary["previous"]] == [changed, draft]
    status = client.get("/api/status").json()
    assert status["machine"]["profileId"] == before["machine"]["profileId"] == "simulator"
    assert status["machine"]["epoch"] == before["machine"]["epoch"]
    assert status["profilesRevision"] == before["profilesRevision"] + 3
    assert client.post(path + "/select?revision=2").status_code == 409
    active = client.post(path + "/select?revision=3").json()["machine"]
    assert active["state"] == "disconnected" and not active["simulation"]
    assert client.get(path + "/history").is_success
    assert restore(client, path, 3, 2).status_code == 409
    assert client.put(path + "?revision=3", json=changed).status_code == 409
    assert client.delete(path + "?revision=3").status_code == 409
    assert client.get("/api/status").json()["machine"]["epoch"] == active["epoch"]


@pytest.mark.parametrize("confirm", [False, "true", 1, None])
@pytest.mark.usefixtures("example_profiles")
def test_restore_needs_explicit_confirmation(client, confirm):
    path, draft = new(client)
    update(client, path, {**draft, "variant": "b"}, 1)
    assert restore(client, path, confirm=confirm).status_code in (400, 422)
    assert len(client.get(path + "/history").json()["previous"]) == 1


@pytest.mark.usefixtures("example_profiles")
def test_history_is_bounded_and_deleted_with_profile(client, tmp_path):
    path, draft = new(client)
    for rev in range(1, 15):
        update(client, path, {**draft, "variant": "Version " + str(rev + 1)}, rev)
    versions = client.get(path + "/history").json()
    assert [r["revision"] for r in versions["previous"]] == list(range(14, 4, -1))
    assert restore(client, path, 15, 4).status_code == 404
    assert restore(client, path, 15, 15).status_code == 400
    assert restore(client, path, 15, 5).json()["data"]["variant"] == "Version 5"
    assert client.delete(path + "?revision=15").status_code == 409
    assert not client.delete(path).is_success
    assert client.delete(path + "?revision=16").is_success
    assert client.get(path + "/history").status_code == 404
    with sqlite3.connect(tmp_path / "state.sqlite") as db:
        assert db.execute("SELECT COUNT(*) FROM record_history").fetchone() == (0,)
        assert db.execute(
            "SELECT count(*) FROM audit WHERE event='profile.restore'"
        ).fetchone() == (1,)
    db.close()


@pytest.mark.parametrize("role", ["operator", "monitor", "operate", "read"])
@pytest.mark.usefixtures("example_profiles")
def test_profile_history_admin_sessions_only(client, role):
    path, draft = new(client)
    update(client, path, {**draft, "notes": "Updated"}, 1)
    headers = {}
    if role in ("read", "operate"):
        token = client.post("/api/tokens", json={"name": "Test", "scope": role}).json()["token"]
        headers["Authorization"] = "Bearer " + token
    else:
        account = {"name": "Test", "password": secrets.token_urlsafe(17)}
        assert client.post("/api/users", json={**account, "role": role}).is_success
        assert (
            client.post("/api/logout").is_success
            and client.post("/api/login", json=account).is_success
        )
    response = client.get(path + "/history", headers=headers)
    assert response.status_code == 403 and draft["notes"] not in response.text
    assert (
        client.post(
            path + "/restore", json={"revision": 2, "source": 1, "confirm": True}, headers=headers
        ).status_code
        == 403
    )


@pytest.mark.usefixtures("example_profiles")
def test_builtin_history_and_mutations_rejected(client):
    path = "/api/profiles/sculpfun-s30"
    assert client.get(path + "/history").status_code == 409
    assert restore(client, path).status_code == 409
    assert client.delete(path + "?revision=1").status_code == 409


@pytest.mark.usefixtures("example_profiles")
def test_edit_and_restore_have_one_revision_winner(client):
    path, draft = new(client)
    update(client, path, {**draft, "notes": "Second"}, 1)

    def race(action):
        if action:
            return restore(client, path)
        return client.put(path + "?revision=2", json={**draft, "notes": "Third"})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(race, [True, False]))
    assert sorted(r.status_code for r in results) == [200, 409]
    summary = client.get(path + "/history").json()
    assert summary["current"]["revision"] == 3
    assert [r["revision"] for r in summary["previous"]] == [2, 1]


@pytest.mark.parametrize("accept_checksum", [True, False])
@pytest.mark.usefixtures("example_profiles")
def test_revalidate_archived_input_and_checksum_before_restore_and_backup(
    client, tmp_path, accept_checksum
):
    path, draft = new(client)
    update(client, path, {**draft, "notes": "New data"}, 1)
    body = "{}" if accept_checksum else compact_json({**draft, "port": "/dev/changed"})
    with sqlite3.connect(tmp_path / "state.sqlite") as db:
        db.execute(
            "UPDATE record_history SET data=?,checksum=?",
            (body, digest(body) if accept_checksum else digest(compact_json(draft))),
        )
    db.close()
    assert client.get(path + "/history").json()["code"] == "integrity"
    assert restore(client, path).json()["code"] == "integrity"
    assert client.post("/api/system/backups").json()["code"] == "integrity"
    assert client.get("/api/system/backups").json() == []
    assert (
        next(r for r in client.get("/api/profiles").json() if path.endswith(r["id"]))["revision"]
        == 2
    )


def test_migration_retains_existing_profile_and_next_mutation_starts_history(tmp_path):
    with sqlite3.connect(tmp_path / "state.sqlite") as db:
        db.create_function("olp_digest", 1, digest, deterministic=True)
        for script in sorted(MIGRATIONS.glob("*.sql"))[:6]:
            db.executescript(script.read_text())
        db.execute("PRAGMA user_version=6")
        profile = dict(
            name="Fixture", model="Laser", manufacturer="Test", version=1, protocol="grbl"
        )
        db.execute(
            "INSERT INTO records VALUES('a','profiles','Fixture',?,7,123,'u',0)",
            (compact_json(profile),),
        )
    db.close()
    store = Store(tmp_path)
    try:
        version = history.history(store, "a")
        assert version["current"]["revision"] == 7 and version["previous"] == []
        history.replace(store, "a", 7, "u", Profile.model_validate({**profile, "name": "New"}))
        assert history.history(store, "a")["previous"][0]["revision"] == 7
    finally:
        store.close()


@pytest.mark.usefixtures("example_profiles")
def test_no_profile_change_if_history_or_audit_cannot_persist(client, monkeypatch):
    path, draft = new(client)

    def fail(*args):
        raise Problem("storage", 507)

    monkeypatch.setattr(Store, "audit", fail)
    assert client.put(path + "?revision=1", json={**draft, "variant": "new"}).status_code == 507
    rows = client.get(path + "/history").json()
    assert rows["previous"] == [] and rows["current"]["data"] == draft


@pytest.mark.usefixtures("example_profiles")
def test_versions_return_after_encrypted_restore_without_selecting(client, setup_data):
    path, draft = new(client)
    update(client, path, {**draft, "notes": "Second"}, 1)
    info = client.post("/api/system/backups").json()
    assert client.delete(path + "?revision=2").is_success
    result = client.post(
        "/api/system/backups/" + info["id"] + "/restore",
        json={
            "confirmation": "RESTORE",
            "password": setup_data["password"],
            "sha256": info["sha256"],
        },
    )
    assert result.status_code == 200, result.text
    assert client.get(path + "/history").status_code == 401
    assert client.post(
        "/api/login", json={k: setup_data[k] for k in ("name", "password")}
    ).is_success
    assert client.get(path + "/history").json()["previous"][0]["data"] == draft
    assert restore(client, path).status_code == 200
    assert client.get("/api/status").json()["machine"]["profileId"] == "simulator"


@pytest.mark.usefixtures("example_profiles")
def test_enforce_profile_storage_budget(client, monkeypatch):
    known = client.get("/api/profiles").json()
    monkeypatch.setattr(history, "PROFILE_LIMIT", len(known))
    attempt = client.post("/api/profiles", json=known[0]["data"])
    assert attempt.json()["code"] == "limit"
    assert client.get("/api/profiles").json() == known


@pytest.mark.usefixtures("example_profiles")
def test_profile_presence_has_no_serial_access_or_new_machine_review(client, monkeypatch):
    from openlaserpi.api import machine

    path, draft = new(client)
    key = path.split("/")[-1]

    def forbidden(*args, **kwargs):
        pytest.fail("No USB access permitted")

    monkeypatch.setattr("serial.Serial.open", forbidden)
    fixture = {"path": draft["port"], "device": "/dev/ttyUSB0", "usb": "1:2:1-1.1"}
    monkeypatch.setattr(machine, "ports", lambda: [fixture])
    before = client.get("/api/status").json()["machine"]
    result = machine._presence(client.portal.call(client.app.state.service.profiles), True, False)
    assert result[key] == {"port": "detected", "stage": None, "revision": 1, "enabled": False}
    assert fixture["device"] not in str(result) and fixture["path"] not in str(result)
    monkeypatch.setattr(machine, "ports", forbidden)
    assert client.get("/api/profiles/presence").json()[key]["port"] == "unknown"
    assert client.get("/api/status").json()["machine"]["epoch"] == before["epoch"]


def test_profile_impact_skips_hidden_presets_and_keeps_job_revision(client, setup_data):
    user = {"name": "ImpactReader", "password": secrets.token_urlsafe(18)}
    assert client.post("/api/users", json={**user, "role": "operator"}).is_success
    assert client.post("/api/login", json=user).is_success
    sample = {
        "version": 1,
        "category": "Test",
        "name": "My private sheet",
        "thickness": 2,
        "settings": {"profileId": "simulator", "speed": 400, "power": 0, "operation": "line"},
    }
    hidden = client.post("/api/materials", json={**sample, "personal": True}).json()
    path = "/api/profiles/simulator/impact"
    assert client.get(path).status_code == 403
    assert client.post(
        "/api/login", json={k: setup_data[k] for k in ("name", "password")}
    ).is_success
    shared = client.post("/api/materials", json={**sample, "name": "Shared"}).json()
    file = client.post(
        "/api/files", files={"file": ("part.nc", b"G21 G90\nG1 X1 Y2 F600\n")}
    ).json()
    job = client.post("/api/jobs", json={"file": file["id"]}).json()
    response = client.get(path)
    assert (
        response.is_success
        and hidden["id"] not in response.text
        and hidden["name"] not in response.text
    )
    data = response.json()
    assert shared["id"] in [r["id"] for r in data["materials"]]
    assert data["jobs"][0]["id"] == job["id"] and data["jobs"][0]["profileRevision"] == 1
    assert client.get("/api/profiles/absent/impact").status_code == 404
