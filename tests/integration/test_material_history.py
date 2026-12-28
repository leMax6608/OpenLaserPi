"""Material versions stay within the preset owner's visibility and review rules."""

import secrets
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest
from openlaserpi.configuration import history as profiles
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import MIGRATIONS, Problem, compact_json, digest
from openlaserpi.database.revisions import HISTORY_LIMIT
from openlaserpi.database.store import Store
from openlaserpi.materials import library
from openlaserpi.system.vault import assets

BASE = "/api/materials"
WOOD = {
    "version": 1,
    "personal": True,
    "name": "Holz · 4 mm",
    "thickness": 4,
    "category": "Holz",
    "settings": {"operation": "cut", "speed": 400, "power": 0, "profileId": "simulator"},
}


def edited(client, **options):
    first = client.post(BASE, json={**WOOD, **options}).json()
    path = BASE + "/" + first["id"]
    next_data = {
        **first["data"],
        "name": "Wood",
        "status": "untested",
        "settings": {**first["data"]["settings"], "speed": 420, "passes": 3},
    }
    result = client.put(path + "?revision=1", json=next_data)
    assert result.status_code == 200
    return path, first, result.json()


def restore(client, path, **changes):
    return client.post(
        path + "/restore", json={"source": 1, "revision": 2, "confirm": True, **changes}
    )


def login(client, role):
    credentials = {"name": "Author", "password": secrets.token_urlsafe(18)}
    assert client.post("/api/users", json={**credentials, "role": role}).status_code == 200
    client.cookies.clear()
    assert client.post("/api/login", json=credentials).status_code == 200


def test_restore_keeps_stars_and_records_untested_new_revision(client):
    path, first, second = edited(client, status="tested", notes="Old observation")
    assert client.put(path + "/favorite", json={"favorite": True}).status_code == 200
    status = client.get("/api/status").json()
    summary = client.get(path + "/history").json()
    assert summary["current"]["data"]["favorite"]
    assert summary["previous"] == [{k: first[k] for k in ("revision", "updated", "data")}]
    reply = restore(client, path)
    assert reply.status_code == 200
    value = reply.json()
    assert value["revision"] == 3 and value["id"] == first["id"]
    assert value["data"] == {**first["data"], "status": "untested", "favorite": True}
    summary = client.get(path + "/history").json()
    assert summary["current"] == value
    assert [r["data"] for r in summary["previous"]] == [second["data"], first["data"]]
    now = client.get("/api/status").json()
    assert now["materialsRevision"] == status["materialsRevision"] + 1
    assert now["machine"]["epoch"] == status["machine"]["epoch"]
    assert client.post("/api/system/backups").is_success


@pytest.mark.parametrize("role", ["operator", "admin"])
def test_other_users_cannot_view_or_restore_private_history(client, role):
    path, _, _ = edited(client, notes="Private note")
    login(client, role)
    read = client.get(path + "/history")
    assert read.status_code == 404 and "Private note" not in read.text
    assert restore(client, path).status_code == 404


def test_observers_cannot_access_workshop_history(client):
    path, _, _ = edited(client, personal=False)
    login(client, "monitor")
    assert client.get(path + "/history").status_code == 403
    assert restore(client, path).status_code == 403


def test_workshop_members_share_versions_but_keep_their_own_stars(client, setup_data):
    path, _, second = edited(client, personal=False, favorite=True)
    login(client, "operator")
    value = client.get(path + "/history").json()
    assert not value["current"]["data"]["favorite"]
    assert not value["previous"][0]["data"]["favorite"]
    assert not restore(client, path).json()["data"]["favorite"]
    client.cookies.clear()
    client.post("/api/login", json={k: setup_data[k] for k in ("name", "password")})
    data = client.get(path + "/history").json()["current"]
    assert data["data"]["favorite"] and not data["data"]["personal"]
    assert data["owner"] == second["owner"]


@pytest.mark.parametrize(
    "change",
    [
        {"confirm": False},
        {"confirm": "yes"},
        {"confirm": 1},
        {"revision": 3},
        {"revision": "2"},
        {"source": 2},
        {"source": 1.1},
        {"source": 0},
        {"source": True},
        {"speed": 33},
    ],
)
def test_bad_request_does_not_change_history_or_notify(client, change):
    path, _, _ = edited(client)
    before = client.get(path + "/history").json()
    stamp = client.get("/api/status").json()["materialsRevision"]
    assert restore(client, path, **change).status_code in (400, 409, 422)
    assert client.get(path + "/history").json() == before
    assert client.get("/api/status").json()["materialsRevision"] == stamp


def test_an_edit_and_restore_have_one_winner(client):
    path, _, current = edited(client)

    def perform(replace):
        if replace:
            return restore(client, path)
        return client.put(path + "?revision=2", json={**current["data"], "notes": "New"})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(perform, [True, False]))
    assert sorted(r.status_code for r in results) == [200, 409]
    summary = client.get(path + "/history").json()
    assert summary["current"]["revision"] == 3
    assert [v["revision"] for v in summary["previous"]] == [2, 1]


def test_bounded_history_and_cascading_removal(client, tmp_path):
    path, _, entry = edited(client)
    for n in range(HISTORY_LIMIT + 3):
        data = {**entry["data"], "variant": str(n)}
        entry = client.put(path + f"?revision={entry['revision']}", json=data).json()
    result = client.get(path + "/history").json()
    assert len(result["previous"]) == HISTORY_LIMIT
    assert result["previous"][-1]["revision"] == entry["revision"] - HISTORY_LIMIT
    assert restore(client, path, revision=entry["revision"]).status_code == 404
    assert client.delete(
        "/api/studio/materials/" + entry["id"] + f"?revision={entry['revision']}"
    ).is_success
    assert client.get(path + "/history").status_code == 404
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db:
        assert db.execute("SELECT COUNT(*) FROM record_history").fetchone() == (0,)


@pytest.mark.parametrize("cause", ["digest", "visibility", "content"])
def test_damaged_or_inconsistent_history_prevents_restore_and_backup(client, tmp_path, cause):
    path, _, _ = edited(client)
    old = compact_json({**WOOD, "personal": cause != "visibility"}) if cause != "content" else "{}"
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db, db:
        db.execute(
            "UPDATE record_history SET data=?,checksum=?",
            (old, digest(old) if cause != "digest" else "0" * 64),
        )
    assert client.get(path + "/history").json()["code"] == "integrity"
    assert restore(client, path).json()["code"] == "integrity"
    assert client.post("/api/system/backups").json()["code"] == "integrity"
    assert not client.get("/api/system/backups").json()


def test_restore_revalidates_current_profile_and_limits(client):
    simulator = next(
        p["data"] for p in client.get("/api/profiles").json() if p["id"] == "simulator"
    )
    profile = client.post("/api/profiles", json={**simulator, "name": "Test"}).json()
    key = profile["id"]
    path, _, _ = edited(client, settings={**WOOD["settings"], "profileId": key})
    assert client.put(
        "/api/profiles/" + key + "?revision=1", json={**profile["data"], "maxFeed": 300}
    ).is_success
    assert restore(client, path).json()["code"] == "profileRecheck"
    assert client.get(path + "/history").json()["current"]["revision"] == 2
    assert client.delete("/api/profiles/" + key + "?revision=2").is_success
    assert restore(client, path).status_code == 404


def test_stored_profile_edits_migrate_without_changing_original_bytes(tmp_path):
    base = {"version": 1, "name": "Local", "manufacturer": "Test", "model": "X", "protocol": "grbl"}
    previous = compact_json(base)
    current = compact_json({**base, "variant": "changed"})
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db, db:
        db.create_function("olp_digest", 1, digest, deterministic=True)
        for script in sorted(MIGRATIONS.glob("*.sql"))[:7]:
            db.executescript(script.read_text())
        db.execute("PRAGMA user_version=7")
        db.execute(
            "INSERT INTO records VALUES('m','materials','Holz',?,4,100,'a',0)",
            (compact_json(WOOD),),
        )
        db.execute("INSERT INTO records VALUES('p','profiles','Local',?,2,103,'a',0)", (current,))
        db.execute(
            "INSERT INTO profile_history VALUES('p',1,101,?,?)", (previous, digest(previous))
        )
        assert assets(db, previous_schema=True) == {}
    store = Store(tmp_path)
    try:
        archived = profiles.history(store, "p")["previous"][0]
        assert archived["data"] == Profile.model_validate(base).model_dump()
        assert store.get("SELECT data FROM record_history WHERE record_id='p'")["data"] == previous
        assert library.history(store, "a", "m")["previous"] == []
        with pytest.raises(Problem):
            library.history(store, "b", "m")
    finally:
        store.close()
