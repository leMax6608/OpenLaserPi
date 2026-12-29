"""Offline observations stay private and never authorize a device operation."""

import json
import secrets
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest
from openlaserpi.configuration import evidence
from openlaserpi.core import MIGRATIONS, compact_json, digest
from openlaserpi.database.revisions import HISTORY_LIMIT
from openlaserpi.database.store import Store
from openlaserpi.system import measurements
from openlaserpi.system.vault import assets

S30 = "/api/profiles/sculpfun-s30/validation"
SIM = "/api/profiles/simulator/validation"
MATCH = {"profileRevision": 1, "revision": 0}
NOTES = {
    "variant": "my private variant",
    "board": "private board",
    "module": "private diode",
    "frame": "private fixture",
    "width": 377.4,
    "height": 383,
    "source": "private manual",
    "observations": "private reviewer\nretained locally",
    "checks": {"manuals": "recorded", "isolation": "attention"},
}
EDIT = {**MATCH, "notes": NOTES}
REPORT = "[VER:1.1h.20190825:private-device-tag]\n[OPT:V,15,128]\nok\n$30=1000\n$32=1\n$130=120.5\n$100=5\nok"
END = "/summary?profileRevision=1&revision="
PROFILE = {
    "name": "Private machine",
    "version": 1,
    "manufacturer": "Local",
    "model": "Private model",
    "notes": "Private comment",
    "port": "/dev/private-port",
    "protocol": "grbl",
}


def profile(client):
    return "/api/profiles/" + client.post("/api/profiles", json=PROFILE).json()["id"]


@pytest.mark.usefixtures("example_profiles")
def test_observations_are_separate_from_profiles_and_permissions(client, monkeypatch, tmp_path):
    def forbidden(*args, **kwargs):
        pytest.fail("A hardware log must never perform device operations")

    monkeypatch.setattr("openlaserpi.api.machine.ports", forbidden)
    monkeypatch.setattr("serial.Serial", forbidden)
    status = client.get("/api/status").json()["machine"]
    initial = client.get("/api/profiles").json()
    view = client.get(S30).json()
    checks = view["data"]["notes"]["checks"]
    assert view["revision"] == 0 and not view["updated"] and len(view["frames"]) == 3
    assert len(checks) == 16 and set(checks.values()) == {"notRun"}
    assert view["data"]["samples"] == {} and view["data"]["firmware"] is None
    assert client.get(S30 + END + "1").status_code == 409
    updated = client.put(S30, json=EDIT).json()
    assert updated["revision"] == 1 and updated["updated"]
    assert updated["data"]["notes"]["checks"]["isolation"] == "attention"
    response = client.post(S30 + "/report", json={**MATCH, "text": REPORT, "revision": 1})
    assert response.status_code == 200 and "private-device-tag" not in response.text
    data = response.json()["data"]
    assert data["firmware"] == {
        "protocol": "grbl",
        "version": "1.1h.20190825",
        "settings": {"30": 1000, "32": 1, "130": 120.5},
    }
    assert client.put(S30, json=EDIT).status_code == 409
    assert client.get(S30 + END + "1").status_code == 409
    share = client.get(S30 + END + "2")
    assert (
        share.status_code == 200
        and "private" not in share.text
        and "sculpfun" not in share.text.lower()
    )
    assert share.json()["physicalControl"] is False
    assert share.json()["areaMm"] == {"x": 377.4, "y": 383.0}
    assert set(share.json()) == {
        "version",
        "generatedBy",
        "scope",
        "protocol",
        "physicalControl",
        "areaMm",
        "checks",
        "firmware",
        "measurements",
    }
    assert client.get("/api/status").json()["machine"] == status
    assert client.get("/api/profiles").json() == initial
    assert "private" not in client.get("/api/system/diagnostics").text
    for p in tmp_path.glob("state.sqlite*"):
        assert b"private-device-tag" not in p.read_bytes()
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db:
        events = list(
            db.execute("SELECT event,target,result FROM audit WHERE event LIKE 'hardware.%'")
        )
        assert len(events) == 2 and "private" not in repr(events)


@pytest.mark.parametrize("role", ["monitor", "operator", "read", "operate"])
@pytest.mark.usefixtures("example_profiles")
def test_observations_require_admin_session(client, role):
    assert client.put(S30, json=EDIT).is_success
    headers = {}
    if role in ("read", "operate"):
        token = client.post("/api/tokens", json={"name": "Test", "scope": role}).json()["token"]
        headers["Authorization"] = "Bearer " + token
    else:
        account = {"name": "Owner2", "password": secrets.token_urlsafe(17)}
        assert client.post("/api/users", json={**account, "role": role}).is_success
        assert client.post("/api/logout").is_success
        assert client.post("/api/login", json=account).is_success
    request = {**MATCH, "revision": 1}
    for verb, path, body in [
        ("GET", "", None),
        ("PUT", "", {**EDIT, **request}),
        ("POST", "/host", request),
        ("POST", "/report", {**request, "text": REPORT}),
        ("GET", END + "1", None),
        ("DELETE", "?profileRevision=1&revision=1", None),
    ]:
        result = client.request(verb, S30 + path, json=body, headers=headers)
        assert result.status_code == 403 and "private" not in result.text


@pytest.mark.parametrize(
    "patch",
    [
        {"checks": {"motion": "recorded"}},
        {"checks": {"labels": "verified"}},
        {"checks": {"manuals": True}},
        {"width": True},
        {"height": 5001},
        {"width": 0},
        {"height": "2"},
        {"references": ["photo"]},
        {"board": "a\nb"},
        {"observations": "a" * 2401},
        {"enabled": True},
    ],
)
@pytest.mark.usefixtures("example_profiles")
def test_bad_notes(client, patch):
    assert client.put(S30, json={**EDIT, "notes": patch}).status_code == 422
    assert client.get(S30).json()["revision"] == 0


@pytest.mark.usefixtures("example_profiles")
def test_invalid_or_unrelated_reports_and_forged_samples_never_stored(client):
    assert client.get(SIM).status_code == 409
    assert client.put(SIM, json=EDIT).status_code == 409
    assert client.post(SIM + "/host", json=MATCH).status_code == 409
    for text, code in [
        (REPORT + "\n$H", "reportFormat"),
        ("[VER:3.7.0:FluidNC]\nok", "profileMismatch"),
        ("FIRMWARE_NAME:Marlin 2.1.0", "profileMismatch"),
        ("$21=1", "reportFormat"),
    ]:
        result = client.post(S30 + "/report", json={**MATCH, "text": text})
        assert result.json()["code"] == code
    assert client.post(S30 + "/host", json={**MATCH, "cpu": 5}).status_code == 422
    assert client.put(S30, json={**EDIT, "firmware": {"enabled": True}}).status_code == 422
    assert not client.get(S30).json()["updated"]


@pytest.mark.usefixtures("example_profiles")
def test_profile_history_begins_empty_and_expires_in_step(client, tmp_path):
    url = profile(client)
    path = url + "/validation"
    assert client.put(path, json=EDIT).is_success
    for n in range(1, HISTORY_LIMIT + 2):
        changed = client.put(url + f"?revision={n}", json={**PROFILE, "name": f"Next {n}"})
        assert changed.status_code == 200
        assert client.put(path, json={**EDIT, "profileRevision": n}).status_code == 409
        fresh = client.get(path).json()
        assert (
            fresh["revision"] == 0
            and not fresh["updated"]
            and fresh["data"]["notes"]["variant"] == ""
        )
        assert len(fresh["previous"]) == min(n, HISTORY_LIMIT)
        previous = client.get(path + "?profileRevision=1")
        if n <= HISTORY_LIMIT:
            assert previous.json()["data"]["notes"]["variant"] == NOTES["variant"]
            assert previous.json()["current"] == n + 1
        else:
            assert previous.status_code == 409
        assert client.put(path, json={**EDIT, "profileRevision": n + 1}).is_success
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db:
        assert db.execute("SELECT count(*) FROM hardware_logs").fetchone() == (HISTORY_LIMIT + 1,)
        assert client.delete(url + f"?revision={HISTORY_LIMIT + 2}").is_success
        assert db.execute("SELECT count(*) FROM hardware_logs").fetchone() == (0,)


@pytest.mark.usefixtures("example_profiles")
def test_tombstone_stops_old_drafts_and_prior_revision_can_be_erased(client):
    url = profile(client)
    path = url + "/validation"
    assert client.put(path, json=EDIT).is_success
    assert client.delete(path + "?profileRevision=1&revision=3").status_code == 409
    reset = client.delete(path + "?profileRevision=1&revision=1")
    assert reset.json()["revision"] == 2 and not reset.json()["updated"]
    assert client.put(path, json=EDIT).status_code == 409
    assert client.get(path + END + "2").status_code == 409
    assert client.put(path, json={**EDIT, "revision": 2}).is_success
    assert client.put(url + "?revision=1", json={**PROFILE, "variant": "another"}).is_success
    assert client.get(path).json()["previous"] == [1]
    assert client.delete(path + "?profileRevision=1&revision=3").json() == {"cleared": True}
    assert client.get(path + "?profileRevision=1").status_code == 404
    assert client.get(path).json()["previous"] == []


@pytest.mark.usefixtures("example_profiles")
def test_backup_and_restoration_keep_notes_private_and_revoke_sessions(
    client, setup_data, tmp_path
):
    assert client.put(S30, json=EDIT).is_success
    backup = client.post("/api/system/backups").json()
    url = "/api/system/backups/" + backup["id"]
    assert all(
        b"private reviewer" not in p.read_bytes()
        for p in (tmp_path / "backups").glob("*")
        if p.is_file()
    )
    assert client.delete(S30 + "?profileRevision=1&revision=1").is_success
    assert client.post(
        url + "/restore",
        json={
            "confirmation": "RESTORE",
            "password": setup_data["password"],
            "sha256": backup["sha256"],
        },
    ).is_success
    assert client.get(S30).status_code == 401
    assert client.post(
        "/api/login", json={k: setup_data[k] for k in ("name", "password")}
    ).is_success
    assert client.get(S30).json()["data"]["notes"]["observations"] == NOTES["observations"]


@pytest.mark.parametrize("change", ["checksum", "payload", "profile", "revision"])
@pytest.mark.usefixtures("example_profiles")
def test_backup_rejects_misbound_observations(client, tmp_path, change):
    assert client.put(S30, json=EDIT).is_success
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db, db:
        row = db.execute("SELECT data FROM hardware_logs").fetchone()
        if change == "checksum":
            db.execute("UPDATE hardware_logs SET checksum='wrong'")
        elif change == "payload":
            value = json.loads(row[0])
            value["content"]["samples"] = {"idle": {"board": "secret-serial"}}
            body = compact_json(value)
            db.execute("UPDATE hardware_logs SET data=?,checksum=?", (body, digest(body)))
        elif change == "profile":
            db.execute("UPDATE hardware_logs SET profile_id='grbl'")
        else:
            db.execute("UPDATE hardware_logs SET revision=3")
    assert client.post("/api/system/backups").json()["code"] == "integrity"
    assert client.get("/api/system/backups").json() == []


def test_upgrade_from_eight_keeps_existing_profiles(tmp_path):
    with closing(sqlite3.connect(tmp_path / "state.sqlite")) as db, db:
        db.create_function("olp_digest", 1, digest, deterministic=True)
        for migration in sorted(MIGRATIONS.glob("*.sql"))[:8]:
            db.executescript(migration.read_text())
        db.execute("PRAGMA user_version=8")
        db.execute(
            "INSERT INTO records VALUES('custom','profiles','My machine',?,2,103,'a',0)",
            (compact_json(PROFILE),),
        )
        old = compact_json({**PROFILE, "name": "Old version"})
        db.execute("INSERT INTO record_history VALUES('custom',1,102,?,?)", (old, digest(old)))
        assert assets(db, previous_schema=True) == {}
    with closing(Store(tmp_path)) as store:
        assert store.record("profiles", "custom")["data"] == PROFILE
        assert evidence.read(store, "custom")["revision"] == 0
        assert store.get("SELECT data FROM record_history")["data"] == old
        assert assets(store.db) == {}


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        (b"Raspberry Pi Zero 2 W Rev 1.0\0", "Raspberry Pi Zero 2 W Rev 1.0"),
        (b"Raspberry Pi 3 Model B+ Rev 1.3\0", "Raspberry Pi 3 Model B+ Rev 1.3"),
        (b"Raspberry Pi Compute Module 4 Rev 1.1", "Raspberry Pi Compute Module 4 Rev 1.1"),
        (b"Raspberry Pi 5 Model B Rev 1.0\n", "Raspberry Pi 5 Model B Rev 1.0"),
        (b"Raspberry Pi 5 Model B at secret-address", ""),
        (b"private-board-name", ""),
        (b"\xff", ""),
        (b"Raspberry Pi 4\0secret", ""),
    ],
)
def test_board_label_allowlist(name, expected, monkeypatch, tmp_path):
    file = tmp_path / "model"
    monkeypatch.setattr(measurements.sys, "platform", "linux")
    monkeypatch.setattr(measurements, "PI_MODEL", file)
    assert measurements.board_name() == ""
    file.write_bytes(name)
    assert measurements.board_name() == expected


@pytest.mark.usefixtures("example_profiles")
def test_bounded_sampling_and_sanitized_summary(client, monkeypatch):
    monkeypatch.setattr(measurements, "INTERVAL", 0.005)
    before = client.get("/api/status").json()["machine"]
    result = client.post(S30 + "/host", json=MATCH)
    assert result.status_code == 200, result.text
    captured = result.json()["data"]["samples"]["idle"]
    assert captured["samples"] == 10 and captured["seconds"] > 0
    assert 0 <= captured["cpuMean"] <= captured["cpuPeak"] <= 100
    assert 0 < captured["servicePeak"] <= captured["ramTotal"]
    assert captured["diskFree"] >= 0
    share = client.get(S30 + END + "1").json()
    assert share["measurements"] == [
        {k: v for k, v in captured.items() if k not in ("timestamp", "diskFree")}
    ]
    assert client.post(S30 + "/host", json=MATCH).status_code == 409
    repeat = client.post(S30 + "/host", json={**MATCH, "revision": 1}).json()
    assert repeat["revision"] == 2 and list(repeat["data"]["samples"]) == ["idle"]
    assert before == client.get("/api/status").json()["machine"]


@pytest.mark.parametrize("concurrent", ["logout", "edited", "removed", "changed", "failure"])
@pytest.mark.usefixtures("example_profiles")
def test_observation_rechecks_access_and_revision_without_blocking_others(
    client, monkeypatch, concurrent
):
    machine = profile(client)
    path = machine + "/validation"
    started, release = threading.Event(), threading.Event()
    points = []

    def delayed(root):
        points.append(root)
        started.set()
        if not release.wait(5):
            pytest.fail("Sampler did not release event loop")
        if concurrent == "failure":
            raise OSError("permission on private host")
        # Separate scheduling and cancellation from host sensor latency. The
        # unpatched measurement path is exercised by the sampling test above.
        return {
            "cpu": 5,
            "memory": 5,
            "rss": 1024,
            "ramTotal": 2048,
            "free": 4096,
            "temperature": None,
        }

    monkeypatch.setattr(measurements, "point", delayed)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(client.post, path + "/host", json=MATCH)
        try:
            assert started.wait(3)
            assert client.get("/api/status").is_success
            assert client.post(S30 + "/host", json=MATCH).json()["code"] == "measureBusy"
            if concurrent == "logout":
                assert client.post("/api/logout").is_success
            if concurrent == "edited":
                assert client.put(path, json=EDIT).is_success
            if concurrent == "removed":
                assert client.delete(machine + "?revision=1").is_success
            if concurrent == "changed":
                assert client.put(
                    machine + "?revision=1", json={**PROFILE, "name": "Other"}
                ).is_success
        finally:
            release.set()
        result = pending.result(timeout=5)
    assert (
        result.status_code
        == {"logout": 401, "edited": 409, "removed": 404, "changed": 409, "failure": 503}[
            concurrent
        ]
    ), result.text
    assert "private" not in result.text
    assert len(points) == 1
    if concurrent not in {"logout", "removed"}:
        assert client.get(path).json()["data"]["samples"] == {}


async def test_mixed_and_simulated_workloads_are_not_reported_as_idle(monkeypatch, tmp_path):
    monkeypatch.setattr(measurements, "INTERVAL", 0.005)

    async def running():
        return "simulation"

    states = iter(["idle"] + ["simulation"] * 10)

    async def transition():
        return next(states)

    assert (await measurements.measure(tmp_path, running)).mode == "simulation"
    assert (await measurements.measure(tmp_path, transition)).mode == "mixed"


@pytest.mark.parametrize("duration,expected_wait", [(0.0, 1.0), (0.5, 0.5), (1.5, 0.0)])
def test_sensor_latency_counts_towards_cpu_interval(tmp_path, monkeypatch, duration, expected_wait):
    from types import SimpleNamespace

    readings = iter([0.0, 23.5])
    calls = []
    ticks = iter([90.0, 90.0 + duration])

    def percent(interval):
        assert interval is None
        calls.append("cpu")
        return next(readings)

    def sensors(root):
        assert root == tmp_path
        calls.append("sensor")
        return {"temperature": 42.0, "cpu": None}

    monkeypatch.setattr(
        measurements, "time", SimpleNamespace(monotonic=lambda: next(ticks), sleep=calls.append)
    )
    monkeypatch.setattr(measurements, "health", sensors)
    monkeypatch.setattr(measurements.psutil, "cpu_percent", percent)
    point = measurements.point(tmp_path)
    assert calls == ["cpu", "sensor", *([expected_wait] if expected_wait else []), "cpu"]
    assert point["cpu"] == 23.5 and point["temperature"] == 42 and point["rss"] > 0
