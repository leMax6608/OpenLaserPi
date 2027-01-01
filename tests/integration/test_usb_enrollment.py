"""Exercise the administrator review boundary without device or root access."""

import importlib.util
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from openlaserpi.api.usb import panel_issue
from openlaserpi.core import Config, Problem, digest
from openlaserpi.database.store import now
from openlaserpi.main import create_app
from openlaserpi.safety import commission, enrollment
from usb_lab import PORT, PROFILE, SETTINGS, installation

SCRIPT = Path(__file__).resolve().parents[2] / "deployment/raspberry-pi/usb_setup.py"
API = "/api/machine/usb/"
KEY = "f" * 64
REAL_INSTALLED = commission.installed


@pytest.fixture
def local(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("local_review", SCRIPT)
    command = importlib.util.module_from_spec(spec)
    prior = list(sys.path)
    try:
        spec.loader.exec_module(command)
    finally:
        sys.path[:] = prior
    monkeypatch.setattr(command, "DATA", tmp_path)
    monkeypatch.setattr(commission, "LOCATION", tmp_path / "commission.json")
    monkeypatch.setattr(command, "ports", lambda: [PORT])
    monkeypatch.setattr(command.local_key, "devices", lambda: {})
    monkeypatch.setattr(command, "assign_key", lambda *_a, **_kw: pytest.fail("No real ACL"))
    monkeypatch.setattr(command, "write_record", lambda *_a: pytest.fail("No real configuration"))
    monkeypatch.setattr(commission, "installed", lambda: installation("motion"))
    (tmp_path / "private").mkdir()
    return command


def test_old_keyboard_must_be_removed_before_switching(local, monkeypatch, capsys):
    commission.LOCATION.touch()
    previous = installation("motion").model_copy(update={"localKey": "7" * 64})
    monkeypatch.setattr(commission, "installed", lambda: previous)
    with pytest.raises(Problem, match="keyUnavailable"):
        local.apply(candidate(), 998, True)
    assert "usb_setup.py remove" in capsys.readouterr().err
    assert commission.LOCATION.exists()


def test_key_grant_is_rolled_back_if_record_cannot_be_saved(local, monkeypatch):
    log = []
    monkeypatch.setattr(local, "display_key", lambda *_args: None)
    monkeypatch.setattr(local.local_key, "devices", lambda: {KEY: Path("virtual")})
    monkeypatch.setattr("builtins.input", lambda _prompt: "MOTION")
    monkeypatch.setattr(
        local, "assign_key", lambda key, remove=False, **kw: log.append((key, remove))
    )

    def fail_write(*_args):
        raise OSError("read-only storage")

    monkeypatch.setattr(local, "write_record", fail_write)
    with pytest.raises(OSError):
        local.apply(candidate(), 998, False)
    assert log == [(KEY, False), (KEY, True)] and not commission.LOCATION.exists()


def test_removing_permission_requires_confirmation_and_retries_revoke(local, monkeypatch):
    commission.LOCATION.touch()
    monkeypatch.setattr(local.local_key, "devices", lambda: {KEY: Path("virtual")})
    monkeypatch.setattr("builtins.input", lambda _prompt: "")
    with pytest.raises(Problem, match="safety"):
        local.remove_permission(True)
    assert commission.LOCATION.exists()

    def failed(key, *, remove):
        assert remove and key == KEY
        raise OSError("device changed")

    monkeypatch.setattr("builtins.input", lambda _prompt: "REMOVE")
    monkeypatch.setattr(local, "assign_key", failed)
    with pytest.raises(OSError):
        local.remove_permission(False)
    assert commission.LOCATION.exists()
    log = []
    monkeypatch.setattr(local, "assign_key", lambda key, remove: log.append((key, remove)))
    local.remove_permission(True)
    assert log == [(KEY, True)] and not commission.LOCATION.exists()


def candidate(stage="motion"):
    return enrollment.Candidate(
        created=now(), record=installation(stage), profile=PROFILE, settings=SETTINGS
    )


@pytest.mark.parametrize("stage", ["motion", "laser"])
def test_review_is_a_private_single_file_and_cli_rechecks_before_install(local, monkeypatch, stage):
    item = candidate(stage)
    code = item.save(local.DATA)
    assert local.pending(code, os.getuid()) == item
    assert (local.DATA / "private" / local.PENDING).stat().st_mode & 0o777 == 0o600
    assert not commission.LOCATION.exists()
    calls = []
    monkeypatch.setattr(local, "display_key", lambda k, de: calls.append(("view", k, de)))
    monkeypatch.setattr(local, "assign_key", lambda k, de: calls.append(("access", k, de)))
    monkeypatch.setattr(
        local, "write_record", lambda record, gid: calls.append(("write", record, gid))
    )
    monkeypatch.setattr("builtins.input", lambda _prompt: "")
    with pytest.raises(Problem, match="safety"):
        local.apply(item, 998, True)
    assert calls == [("view", KEY, True)]
    calls.clear()
    monkeypatch.setattr("builtins.input", lambda _prompt: stage.upper())
    local.apply(item, 998, False)
    assert calls == [("view", KEY, False), ("access", KEY, False), ("write", item.record, 998)]


@pytest.mark.parametrize(
    "change",
    [
        "access",
        "links",
        "symlink",
        "empty",
        "large",
        "changed",
        "different",
        "owner",
        "new",
        "old",
        "mode",
        "directory",
    ],
)
def test_cli_refuses_untrusted_files(local, change):
    item = candidate()
    code = item.save(local.DATA)
    file = local.DATA / "private" / local.PENDING
    uid = os.getuid()
    if change == "access":
        file.chmod(0o644)
    elif change == "links":
        os.link(file, file.with_suffix(".dup"))
    elif change == "symlink":
        moved = file.rename(file.with_suffix(".other"))
        file.symlink_to(moved)
    elif change == "directory":
        moved = file.parent.rename(local.DATA / "other")
        file.parent.symlink_to(moved)
    elif change == "empty":
        file.write_bytes(b"")
    elif change == "large":
        file.write_bytes(b"x" * (local.MAX_BYTES + 1))
    elif change == "changed":
        file.write_bytes(file.read_bytes() + b"\n")
    elif change == "different":
        code = "0" * 64
    elif change == "owner":
        uid += 1
    else:
        if change == "mode":
            item.settings[32] = 0
        else:
            item.created += 100 if change == "new" else -1000
        data = item.model_dump_json()
        file.write_text(data)
        code = digest(data)
    with pytest.raises((Problem, OSError)):
        local.pending(code, uid)
    assert not commission.LOCATION.exists()


@pytest.mark.parametrize(
    "field,value",
    [
        ("profileId", "e" * 32),
        ("reviewId", "e" * 32),
        ("revision", 2),
        ("localKey", "a" * 64),
        ("minX", -99.0),
        ("usbDigest", "b" * 64),
        ("stage", "laser"),
    ],
)
def test_local_laser_review_must_match_previous_motion_review(local, monkeypatch, field, value):
    before = installation("motion").model_copy(update={field: value})
    monkeypatch.setattr(commission, "installed", lambda: before)
    with pytest.raises(Problem, match="motionReview"):
        candidate("laser").save(local.DATA)
    assert not (local.DATA / "private" / local.PENDING).exists()


@pytest.fixture
def station(monkeypatch, tmp_path, setup_data):
    cfg = Config(tmp_path, tmp_path / "web", serial_control=True, serial_enabled=True)
    records = []

    def no_device():
        raise Problem("physicalLocked", 403)

    def fake(profile, expected, *, survey=False):
        assert profile == PROFILE and expected == PORT
        records.append(profile)
        return dict(
            firmware=profile.firmware,
            settings=SETTINGS,
            settingsDigest=commission.settings_digest(SETTINGS),
            usbDigest=commission.usb(PORT),
            position=(-99, -99, 0),
            origin=(-100, -100, 0),
            state="Idle",
        )

    monkeypatch.setattr("openlaserpi.api.machine.ports", lambda: [PORT])
    monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: [PORT])
    monkeypatch.setattr(commission, "installed", no_device)
    monkeypatch.setattr(
        enrollment, "available_keys", lambda: [dict(id=KEY, event="event-test", name="Test")]
    )
    monkeypatch.setattr(enrollment.local_key, "check_access", lambda _: None)
    monkeypatch.setattr(enrollment, "measure", fake)
    monkeypatch.setattr(enrollment, "attach", lambda *_: pytest.fail("Unexpected port access"))
    with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as client:
        assert client.post("/api/setup", json=setup_data).status_code == 200
        key = client.post("/api/profiles", json=PROFILE.model_dump()).json()["id"]
        state = client.post(f"/api/profiles/{key}/select").json()
        stamp = dict(instance=state["instance"], epoch=state["machine"]["epoch"])
        ticket = client.get("/api/machine/ports", params={"epoch": stamp["epoch"]}).json()["ticket"]
        assert ticket
        payload = dict(
            **stamp,
            isolated=True,
            present=True,
            reviewed=True,
            ticket=ticket,
            stage="motion",
            minX=-100.0,
            minY=-100.0,
            localKey=KEY,
        )
        yield client, payload, records, key


def test_http_can_propose_only_once_and_cannot_create_a_local_record(station, tmp_path):
    c, payload, calls, _ = station
    file = tmp_path / "private" / enrollment.PENDING
    assert not file.exists()
    response = c.post(API + "enroll", json=payload)
    assert response.status_code == 200
    assert response.json()["code"] == digest(file.read_bytes())
    assert c.post(API + "enroll", json=payload).json()["code"] == "serialReview"
    assert c.get(API + "configuration").json()["stage"] is None
    assert (
        c.post(
            API + "open", json={k: payload[k] for k in ("instance", "epoch", "present", "isolated")}
        ).status_code
        == 403
    )
    assert calls == [PROFILE]


@pytest.mark.parametrize(
    "change",
    [
        {"isolated": False},
        {"present": False},
        {"reviewed": False},
        {"epoch": 1000},
        {"ticket": ""},
        {"localKey": None},
        {"localKey": "a" * 64},
        {"minX": "not a number"},
        {"execute": True},
        {"stage": "laser"},
    ],
)
def test_invalid_proposal_never_reaches_usb(station, tmp_path, change):
    c, payload, calls, _ = station
    assert 400 <= c.post(API + "enroll", json={**payload, **change}).status_code < 500
    assert not calls and not (tmp_path / "private" / enrollment.PENDING).exists()


def test_each_new_motion_review_invalidates_previous_frame(station, monkeypatch, tmp_path):
    c, payload, calls, key = station
    previous = installation("motion", key=key)
    c.portal.call(c.app.state.service.db.set, "usbMotion", previous.binding())
    monkeypatch.setattr(commission, "installed", lambda: previous)
    assert c.get(API + "configuration").json()["tested"]
    assert c.post(API + "enroll", json=payload).status_code == 200
    next_record = enrollment.Candidate.model_validate_json(
        (tmp_path / "private" / enrollment.PENDING).read_bytes()
    ).record
    assert next_record.reviewId != previous.reviewId
    assert next_record.model_copy(update={"reviewId": previous.reviewId}) == previous
    monkeypatch.setattr(commission, "installed", lambda: next_record)
    assert not c.get(API + "configuration").json()["tested"]
    assert (
        c.post(API + "enroll", json={**payload, "stage": "laser"}).json()["code"] == "motionReview"
    )
    assert calls == [PROFILE]


def test_a_profile_and_local_motion_record_do_not_prove_a_completed_frame(station, monkeypatch):
    c, payload, calls, key = station
    monkeypatch.setattr(commission, "installed", lambda: installation("motion", key=key))
    assert (
        c.post(API + "enroll", json={**payload, "stage": "laser"}).json()["code"] == "motionReview"
    )
    assert not calls


def test_revoking_the_session_during_measurement_prevents_enrollment(
    station, tmp_path, monkeypatch
):
    c, payload, calls, _ = station
    measure = enrollment.measure
    reading = threading.Event()
    release = threading.Event()

    def blocking(profile, device):
        reading.set()
        assert release.wait(5)
        return measure(profile, device)

    monkeypatch.setattr(enrollment, "measure", blocking)
    with ThreadPoolExecutor(1) as pool:
        result = pool.submit(c.post, API + "enroll", json=payload)
        try:
            assert reading.wait(5)
            assert c.post("/api/profiles/simulator/select").status_code == 409
            assert c.post("/api/logout").status_code == 200
        finally:
            release.set()
        assert result.result().status_code == 401
    assert calls == [PROFILE] and not (tmp_path / "private" / enrollment.PENDING).exists()


def catalog(client, payload):
    result = client.get(API + "inventory", params={k: payload[k] for k in ("instance", "epoch")})
    assert result.status_code == 200, result.text
    return result.json()


def inspect_data(payload):
    return {k: payload[k] for k in ("instance", "epoch", "present", "isolated")} | {"baud": 115200}


def test_read_only_survey_never_updates_settings_profile_or_enrollment(station, tmp_path):
    c, payload, calls, key = station
    before = c.get("/api/profiles").json()
    listing = catalog(c, payload)
    assert len(listing["ports"]) == 1 and not calls
    assert "serial" not in listing["ports"][0] and "usb" not in listing["ports"][0]
    assert all("=" not in k for k in listing["named"])
    request = inspect_data(payload) | {"ticket": listing["ports"][0]["ticket"]}
    assert c.post(API + "survey", json={**request, "present": False}).status_code == 409
    assert c.post(API + "survey", json={**request, "isolated": False}).status_code == 409
    assert c.post(API + "survey", json={**request, "port": "/dev/ttyUSB0"}).status_code >= 400
    assert not calls
    result = c.post(API + "survey", json=request)
    assert result.status_code == 200, result.text
    assert result.json()["settings"]["30"] == 1000
    assert result.json()["home"] is None
    assert result.json()["issue"] is None
    assert "settingsDigest" not in result.json()
    assert c.post(API + "survey", json=request).json()["code"] == "serialReview"
    assert c.get("/api/profiles").json() == before
    machine = c.get("/api/status").json()["machine"]
    assert machine["profileId"] == key and not machine["connected"]
    assert calls == [PROFILE] and not (tmp_path / "private" / enrollment.PENDING).exists()


def test_passive_unplug_retires_tickets_even_after_the_same_name_returns(station, monkeypatch):
    c, payload, calls, _ = station
    listing = catalog(c, payload)
    ticket = listing["ports"][0]["ticket"]
    check = c.get("/api/machine/ports").json()
    assert check["generation"] == listing["generation"] and check["ticket"] is None
    with monkeypatch.context() as local:
        local.setattr("openlaserpi.api.machine.ports", lambda: [])
        empty = c.get("/api/machine/ports").json()
        assert empty["ports"] == [] and empty["generation"] != check["generation"]
    restored = catalog(c, payload)
    assert restored["generation"] not in (empty["generation"], listing["generation"])
    assert (
        c.post(API + "survey", json=inspect_data(payload) | {"ticket": ticket}).json()["code"]
        == "serialReview"
    )
    assert c.post(API + "enroll", json=payload).json()["code"] == "serialReview"
    assert not calls
    assert c.post(
        API + "survey", json=inspect_data(payload) | {"ticket": restored["ports"][0]["ticket"]}
    ).is_success
    assert len(calls) == 1


def test_enrollment_and_survey_tickets_are_not_interchangeable(station):
    c, payload, calls, _ = station
    ticket = catalog(c, payload)["ports"][0]["ticket"]
    assert (
        c.post(API + "survey", json=inspect_data(payload) | {"ticket": payload["ticket"]}).json()[
            "code"
        ]
        == "serialReview"
    )
    assert (
        c.post(API + "enroll", json={**payload, "ticket": ticket}).json()["code"] == "serialReview"
    )
    assert not calls


def test_inventory_rejects_bad_or_ambiguous_devices_and_expired_selection(station, monkeypatch):
    c, payload, calls, _ = station
    for devices in ([PORT, PORT], [dict(PORT, usb="?")], [dict(PORT, device="/dev/not-serial")]):
        monkeypatch.setattr("openlaserpi.api.usb.ports", lambda items=devices: items)
        listing = catalog(c, payload)
        assert not listing["ports"]
        reason = "duplicate" if len(devices) == 2 else "unsupported"
        assert listing["exclusions"][reason] == len(devices)
        assert not any(d["path"] in str(listing) for d in devices)
    for change in ({"instance": "X" * 128}, {"epoch": -1}, {"epoch": 999}):
        resp = c.get(
            API + "inventory", params={k: payload[k] for k in ("instance", "epoch")} | change
        )
        assert 400 <= resp.status_code < 500
    assert not calls


@pytest.mark.parametrize("changed", ["radio", "mode", "scale", "combined", "mixed", "ok"])
def test_survey_separates_illustrative_dimensions_from_the_controller(
    station, monkeypatch, changed
):
    from usb_lab import ESP_NAMED, ESP_PROFILE, ESP_SETTINGS

    c, payload, calls, _ = station
    from openlaserpi.configuration.profiles import builtin_profiles

    pid = c.post("/api/profiles", json=builtin_profiles()["sculpfun-s30"].model_dump()).json()["id"]
    state = c.post(f"/api/profiles/{pid}/select").json()
    payload.update(epoch=state["machine"]["epoch"])
    listing = catalog(c, payload)
    frame = next(f for f in listing["frames"] if f["id"] == "s30-5")
    assert (frame["watts"], frame["width"], frame["height"]) == (5, 380, 385)

    def read(profile, expected, *, survey=False):
        assert survey
        assert profile.port == PORT["path"] and profile.baud == 115200 and expected == PORT
        assert profile.width is None and profile.firmware == ""
        calls.append(profile)
        return dict(
            firmware=ESP_PROFILE.firmware,
            position=(0, 0, 0),
            origin=(0, 0, 0),
            state="Idle",
            named=ESP_NAMED
            | ({"Radio/Mode": "BT"} if changed == "radio" else {})
            | (
                {
                    "Radio/Mode": "BT",
                    "Spindle/PWM/Frequency": "5000",
                    "Spindle/Type": "PWM",
                    "Homing/Cycle0": "XYZ",
                }
                if changed in ("combined", "mixed")
                else {}
            ),
            settings=ESP_SETTINGS
            | {"mode": {32: 0}, "mixed": {32: 0}, "scale": {30: 255}}.get(changed, {}),
        )

    monkeypatch.setattr(enrollment, "measure", read)
    data = c.post(
        API + "survey", json=inspect_data(payload) | {"ticket": listing["ports"][0]["ticket"]}
    ).json()
    if changed == "radio":
        assert data["named"]["Radio/Mode"] == "BT"
    assert data["settings"]["130"] == 400 and data["settings"]["131"] == 410
    assert data["home"] == ([0.0, 0.0] if changed in ("ok", "radio", "scale") else None)
    assert data.get("settingIssues") == ({"laser": [32]} if changed in ("mode", "mixed") else None)
    assert data["issue"] == ("usbSettings" if changed in ("mode", "mixed") else None)
    if changed in ("combined", "mixed"):
        assert data["controlIssues"]["espScale"] == ["Spindle/Type", "Spindle/PWM/Frequency"]
        assert "espHoming" in data["controlIssues"]
        assert data["powerTargets"] == {
            "Spindle/Type": "LASER",
            "Spindle/PWM/Frequency": "1000 / 3000",
        }
    elif changed == "scale":
        assert data["controlIssues"] == {"espFullPower": ["Laser/FullPower"]}
    else:
        assert not data["controlIssues"]
    assert len(calls) == 1 and c.get("/api/status").json()["machine"]["profile"]["width"] is None


@pytest.mark.parametrize(
    ("radio", "minimum", "first"),
    [("ON", 0, "espRadio"), ("OFF", 0, "espFullPower"), ("ON", 1, "usbSettings")],
)
def test_blocked_enrollment_explains_every_power_and_radio_conflict_from_one_read(
    station, monkeypatch, tmp_path, radio, minimum, first
):
    from usb_lab import ESP_NAMED, ESP_PROFILE, ESP_SETTINGS

    client, payload, calls, _ = station
    pid = client.post("/api/profiles", json=ESP_PROFILE.model_dump()).json()["id"]
    state = client.post(f"/api/profiles/{pid}/select").json()
    epoch = state["machine"]["epoch"]
    ticket = client.get("/api/machine/ports", params={"epoch": epoch}).json()["ticket"]
    named = ESP_NAMED | {
        "Radio/Mode": "BT",
        "Radio/State": radio,
        "Spindle/PWM/Frequency": "5000.000",
        "Laser/FullPower": "255",
    }
    settings = ESP_SETTINGS | {31: minimum}

    def read(profile, port):
        assert profile == ESP_PROFILE and port == PORT
        calls.append(profile)
        return {
            "firmware": profile.firmware,
            "settings": settings,
            "settingsDigest": commission.settings_digest(settings, named),
            "usbDigest": commission.usb(port),
            "named": named,
        }

    monkeypatch.setattr(enrollment, "measure", read)
    response = client.post(
        API + "enroll", json=payload | dict(ticket=ticket, epoch=epoch, minX=0, minY=0)
    )
    assert response.status_code == 409
    body = response.json()
    assert body["code"] == first
    check = body["controllerCheck"]
    assert check["settings"] == {"30": 1000, "31": minimum, "32": 1}
    assert check["named"]["Radio/State"] == radio
    assert check["controlIssues"] == {
        "espScale": ["Spindle/PWM/Frequency"],
        "espFullPower": ["Laser/FullPower"],
    }
    assert check["powerTargets"] == {"Spindle/PWM/Frequency": "1000 / 3000"}
    assert calls == [ESP_PROFILE] and not (tmp_path / "private" / enrollment.PENDING).exists()
    assert ticket not in response.text and PORT["path"] not in response.text
    assert "installation" not in body and KEY not in response.text


def test_enrollment_refuses_a_mismatched_firmware_even_after_a_survey(
    station, monkeypatch, tmp_path
):
    c, payload, calls, _ = station
    measure = enrollment.measure
    monkeypatch.setattr(
        enrollment, "measure", lambda *a: measure(*a) | {"firmware": "1.1h.20220925"}
    )
    assert c.post(API + "enroll", json=payload).json()["code"] == "firmware"
    assert calls == [PROFILE] and not (tmp_path / "private" / enrollment.PENDING).exists()


@pytest.mark.parametrize("reason", ["keyAccess", "keyUnavailable"])
def test_settings_explain_a_lost_key_without_any_serial_or_input_access(
    station, monkeypatch, reason
):
    c, _, calls, key = station
    local = installation("motion", key=key)
    monkeypatch.setattr(commission, "installed", lambda: local)

    def denied(fingerprint):
        assert fingerprint == local.localKey
        raise Problem(reason, 409)

    monkeypatch.setattr(enrollment.local_key, "check_access", denied)
    view = c.get(API + "configuration").json()
    assert view["issue"] == reason and view["stage"] is None and view["method"] == "key"
    assert not calls
    monkeypatch.setattr(enrollment.local_key, "check_access", lambda _: None)
    view = c.get(API + "configuration").json()
    assert view["issue"] is None and view["stage"] == "motion" and not calls


def test_new_selection_during_usb_inventory_cannot_label_a_different_profile(station, monkeypatch):
    c, _, calls, _ = station
    entered, finish = threading.Event(), threading.Event()

    def delayed():
        entered.set()
        assert finish.wait(3)
        return []

    monkeypatch.setattr(enrollment, "available_keys", delayed)
    with ThreadPoolExecutor(1) as pool:
        future = pool.submit(c.get, API + "configuration")
        try:
            assert entered.wait(3)
            assert c.post("/api/profiles/simulator/select").status_code == 200
        finally:
            finish.set()
        response = future.result()
        assert response.status_code == 409 and response.json()["code"] == "changedState"
    assert not calls


def test_status_is_separate_and_consumes_one_ticket(station, monkeypatch):
    client, payload, calls, _ = station

    def status(profile, expected, *, status_only):
        assert status_only and profile == PROFILE and expected == PORT
        calls.append(profile)
        return {"state": "Alarm", "secret": "omit"}

    monkeypatch.setattr(enrollment, "measure", status)
    data = inspect_data(payload) | {
        "ticket": catalog(client, payload)["ports"][0]["ticket"],
        "statusOnly": True,
    }
    assert client.post(API + "survey", json={**data, "isolated": False}).status_code == 409
    assert client.post(API + "survey", json=data).json() == {"state": "Alarm"}
    assert client.post(API + "survey", json=data).json()["code"] == "serialReview"
    assert calls == [PROFILE]
    assert not client.get("/api/status").json()["machine"]["connected"]


def follow_motion(station, monkeypatch):
    client, payload, _calls, key = station
    motion = installation("motion", key=key)
    client.portal.call(client.app.state.service.db.set, "usbMotion", motion.binding())
    monkeypatch.setattr(commission, "installed", lambda: motion)
    inputs = {k: v for k, v in payload.items() if k not in ("minX", "minY", "localKey")}
    return motion, dict(inputs, motion=motion.receipt(), stage="laser")


def test_promotion_reuses_only_an_opened_tested_local_record(station, monkeypatch, tmp_path):
    c, payload, calls, key = station
    previous, proposal = follow_motion(station, monkeypatch)
    config = c.get(API + "configuration").json()
    assert config["installation"] == previous.receipt()
    assert config["motion"] == dict(minX=-100, minY=-100, key=KEY, pins=None)
    response = c.post(API + "enroll", json=proposal)
    assert response.status_code == 200, response.text
    candidate = enrollment.Candidate.model_validate_json(
        (tmp_path / "private" / enrollment.PENDING).read_bytes()
    )
    assert candidate.record == previous.model_copy(update={"stage": "laser"})
    assert candidate.record.binding() == previous.binding()
    assert candidate.record.receipt() == response.json()["installation"] != previous.receipt()
    assert c.get(API + "configuration").json()["stage"] == "motion"
    assert c.get("/api/status").json()["machine"]["state"] == "disconnected"
    assert calls == [PROFILE]


@pytest.mark.parametrize(
    "change",
    [
        {"minX": 1.0},
        {"localKey": KEY},
        {"motion": "d" * 64},
        {"reviewed": False},
        {"isolated": False},
        {"stage": "motion"},
        {"pins": None},
        {"present": False},
    ],
)
def test_promotion_rejects_replaced_inputs_and_stale_review_before_probe(
    station, monkeypatch, change
):
    c, _, calls, _ = station
    _, proposal = follow_motion(station, monkeypatch)
    response = c.post(API + "enroll", json={**proposal, **change})
    assert 400 <= response.status_code < 500
    assert not calls


def test_promotion_and_open_reject_a_changed_local_record(station, monkeypatch):
    c, payload, calls, _ = station
    previous, proposal = follow_motion(station, monkeypatch)
    changed = previous.model_copy(update={"reviewId": "c" * 32})
    monkeypatch.setattr(commission, "installed", lambda: changed)
    c.portal.call(c.app.state.service.db.set, "usbMotion", changed.binding())
    assert c.post(API + "enroll", json=proposal).json()["code"] == "changedState"
    assert (
        c.post(API + "enroll", json={**payload, "stage": "laser", "minY": -50}).json()["code"]
        == "motionReview"
    )
    inputs = {k: payload[k] for k in ("instance", "epoch", "present", "isolated")}
    monkeypatch.setattr(
        "openlaserpi.machine.usb.run_usb", lambda *_: pytest.fail("Unexpected link access")
    )
    response = c.post(API + "open", json={**inputs, "installation": previous.receipt()})
    assert response.status_code == 409 and response.json()["code"] == "changedState"
    assert c.get("/api/status").json()["machine"]["state"] == "disconnected"
    assert not calls


def test_installation_receipt_is_local_admin_only_and_never_touches_devices(
    station, monkeypatch, setup_data
):
    c, payload, calls, _ = station
    url = API + "installation"
    params = {k: payload[k] for k in ("instance", "epoch")}
    assert c.get(url, params=params).json() == {"installation": None}
    assert c.get(url, params={**params, "instance": "f" * 64}).status_code == 400
    assert c.get(url, params={**params, "epoch": -1}).status_code == 400
    assert c.get(url, params={**params, "epoch": 1234567}).status_code == 409
    previous, _ = follow_motion(station, monkeypatch)
    with monkeypatch.context() as local:

        def forbidden(*args):
            pytest.fail("Unexpected inventory scan")

        local.setattr("openlaserpi.api.usb.ports", forbidden)
        local.setattr(enrollment, "available_keys", forbidden)
        local.setattr(enrollment.local_key, "check_access", forbidden)
        assert c.get(url, params=params).json() == {"installation": previous.receipt()}
        promote = previous.model_copy(update={"stage": "laser"})
        local.setattr(commission, "installed", lambda: promote)
        assert c.get(url, params=params).json() == {"installation": promote.receipt()}
        assert promote.receipt() != previous.receipt()
    account = {"name": "viewer2", "password": setup_data["password"]}
    assert c.post("/api/users", json={**account, "role": "operator"}).status_code == 200
    assert c.post("/api/login", json=account).status_code == 200
    assert c.get(url, params=params).status_code == 403
    result = c.get(API + "configuration")
    assert result.status_code == 200 and result.json()["motion"] is None
    assert KEY not in result.text
    assert not calls


def test_uncommissioned_port_presence_and_replug_are_passive(station, monkeypatch):
    client, payload, calls, _ = station
    devices = [PORT]
    monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: devices.copy())

    def configuration(state):
        response = client.get(API + "configuration")
        assert response.status_code == 200
        data = response.json()
        assert data["portState"] == state
        assert data["issue"] == "physicalLocked"
        assert data["installation"] is data["stage"] is None
        assert data["generation"] and "ticket" not in data
        assert PORT["path"] not in response.text
        return data["generation"]

    first = configuration("detected")
    devices.clear()
    missing = configuration("missing")
    assert first != missing
    devices.append({**PORT, "path": "/dev/serial/by-id/other", "device": "/dev/ttyUSB7"})
    configuration("missing")
    devices.append(PORT)
    configuration("ambiguous")
    devices[:] = [{**PORT, "usb": "unknown"}]
    configuration("unsupported")
    devices[:] = [PORT]
    assert configuration("detected") not in (first, missing)
    assert client.post(API + "enroll", json=payload).json()["code"] == "serialReview"
    assert not calls


def test_installed_config_does_not_authorize_a_different_device_at_the_same_path(
    station, monkeypatch
):
    client, _, calls, key = station
    reviewed = installation("motion", key=key)
    monkeypatch.setattr(commission, "installed", lambda: reviewed)
    monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: [{**PORT, "serial": "replacement"}])
    state = client.get(API + "configuration").json()
    assert state["portState"] == "detected"
    assert state["issue"] == "serialReview" and state["stage"] is None
    assert state["installation"] is None and not calls


@pytest.fixture
def alternate_port(station, monkeypatch):
    client, _, _, key = station
    alternate = "/dev/serial/by-id/alternative"
    devices = [{**PORT, "path": alternate, "description": "Replacement", "serial": "private"}]
    monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: devices)
    monkeypatch.setattr("openlaserpi.api.machine.ports", lambda: devices)
    config = client.get(API + "configuration").json()
    assert config["portState"] == "missing"
    assert config["alternatives"] == {
        "found": 1,
        "ports": [{"path": alternate, "description": "Replacement"}],
    }
    data = {field: config[field] for field in ("instance", "epoch", "generation")}
    return devices, f"/api/profiles/{key}/selected?revision=1", {**data, "port": alternate}


def test_replace_missing_port_only_updates_the_profile_and_invalidates_tickets(
    station, alternate_port
):
    client, payload, calls, key = station
    _, url, data = alternate_port
    before = client.get("/api/status").json()["machine"]
    response = client.put(url, json=data)
    assert response.status_code == 200
    after = response.json()["machine"]
    assert after["profile"] == {**before["profile"], "port": data["port"]}
    assert after["profileId"] == key and after["revision"] == before["revision"] + 1
    assert after["state"] == "disconnected" and not after["connected"]
    assert client.put(url, json=data).json()["code"] == "changedState"
    config = client.get(API + "configuration").json()
    assert config["alternatives"] is None and config["stage"] is None
    assert config["portState"] == "detected"
    assert client.post(API + "enroll", json=payload).status_code == 409
    assert not calls


@pytest.mark.parametrize(
    "change", ["unplug", "serial", "duplicate", "returned", "unknown", "spoof"]
)
def test_port_selection_rejects_stale_or_unreviewed_paths(station, alternate_port, change):
    client, _, calls, _ = station
    devices, url, data = alternate_port
    if change == "unplug":
        devices.clear()
    elif change == "serial":
        devices[0]["serial"] = "new-serial"
    elif change == "duplicate":
        devices.append({**devices[0], "device": "/dev/ttyACM3"})
    elif change == "returned":
        devices.append({**PORT, "device": "/dev/ttyACM3", "usb": "42:43:2-1.6"})
    elif change == "unknown":
        devices[0]["usb"] = "unknown"
    else:
        data["port"] = "/dev/ttyUSB99"
    assert client.put(url, json=data).json()["code"] == "serialReview"
    refreshed = client.get(API + "configuration").json()
    if change in ("duplicate", "unknown", "returned", "unplug"):
        assert not (refreshed["alternatives"] or {}).get("ports")
        # A fresh inventory cannot make a missing, ambiguous or stale path eligible.
        data["generation"] = refreshed["generation"]
        assert client.put(url, json=data).json()["code"] == "serialReview"
    machine = client.get("/api/status").json()["machine"]
    assert machine["revision"] == 1 and machine["profile"]["port"] == PORT["path"]
    assert not calls


def test_missing_port_choices_are_admin_only(station, alternate_port, setup_data):
    client, _, calls, _ = station
    _, url, data = alternate_port
    account = {"name": "operator2", "password": setup_data["password"]}
    assert client.post("/api/users", json={**account, "role": "operator"}).status_code == 200
    assert client.post("/api/login", json=account).status_code == 200
    config = client.get(API + "configuration").json()
    assert config["portState"] == "missing"
    assert config["alternatives"] is None and config["generation"] is None
    assert client.put(url, json=data).status_code == 403
    assert not calls


def test_port_selection_cannot_overwrite_a_concurrent_profile_edit(
    station, alternate_port, monkeypatch
):
    client, _, calls, _ = station
    devices, url, data = alternate_port
    scanning, resume = threading.Event(), threading.Event()

    def scan():
        scanning.set()
        assert resume.wait(5)
        return devices

    monkeypatch.setattr("openlaserpi.api.machine.ports", scan)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(client.put, url, json=data)
        assert scanning.wait(5)
        try:
            stamp = {key: data[key] for key in ("instance", "epoch")}
            edit = {**PROFILE.model_dump(), "name": "Other client"}
            assert client.put(url, json={**stamp, "profile": edit}).status_code == 200
        finally:
            resume.set()
        assert pending.result().json()["code"] == "changedState"
    machine = client.get("/api/status").json()["machine"]
    assert machine["revision"] == 2 and machine["profile"] == edit
    assert not calls


def test_passive_port_check_rejects_repeated_paths_and_ambiguous_usb_locations():
    assert commission.inspect_port("", [PORT]) == ("unselected", None)
    assert commission.inspect_port(PORT["device"], [PORT]) == ("detected", PORT)
    same_path = {**PORT, "device": "/dev/ttyACM6", "usb": "123:456:1-9"}
    same_device = {**PORT, "path": "/dev/serial/by-id/alias", "usb": "123:456:1-9"}
    for other in (
        same_device,
        same_path,
        {**same_path, "path": "/dev/ttyACM6", "usb": PORT["usb"]},
    ):
        assert commission.inspect_port(PORT["path"], [PORT, other]) == ("ambiguous", None)
        assert commission.replacement_ports([PORT, other]) == []
        with pytest.raises(Problem, match="serialReview"):
            commission.unique_device(PORT["path"], [PORT, other])


@pytest.mark.parametrize(
    "event,problem",
    [
        ("correct", None),
        ("wrong-device", "keyUnavailable"),
        ("release-only", "keyLost"),
        ("timeout", "keyTimeout"),
        ("esc", "localStop"),
        ("held", "keyTimeout"),
        ("too-short", "keyTimeout"),
        ("stale", "keyLost"),
    ],
)
def test_local_input_review_requires_a_real_press_from_the_same_node(
    local, monkeypatch, tmp_path, event, problem
):
    start = 1_000_000_000
    ticks = [start]

    def advance(delay):
        ticks[0] += int(delay * 1_000_000_000)

    clock = SimpleNamespace(monotonic_ns=lambda: ticks[0], sleep=advance)
    monkeypatch.setattr(local, "time", clock)
    monkeypatch.setattr(local.local_key, "time", clock)

    class Reader:
        def __init__(self):
            self.node = (tmp_path / "virtual-input").open("w+b")
            self.fd = self.node.fileno()
            self.reads = 0

        def events(self):
            self.reads += 1
            if self.reads == 2 and event != "timeout":
                code = 1 if event == "esc" else 66
                return local.local_key.EVENT.pack(
                    1, -1 if event == "stale" else 20000, 1, code, int(event != "release-only")
                )
            if self.reads == 7 and event not in ("held", "timeout"):
                return local.local_key.EVENT.pack(
                    1, 21000 if event == "too-short" else 120000, 1, 66, 0
                )
            return b""

        def close(self):
            self.node.close()

    reader = Reader()
    monkeypatch.setattr(local.local_key, "Keyboard", lambda k: reader)
    node = tmp_path.stat() if event == "wrong-device" else os.fstat(reader.fd)
    if problem:
        with pytest.raises(Problem, match=problem):
            local.check_keyboard(KEY, node, True)
    else:
        local.check_keyboard(KEY, node, False)
    assert reader.node.closed


def test_local_keyboard_failure_cannot_create_or_revoke_permissions(local, monkeypatch):
    operations = []
    monkeypatch.setattr(local, "display_key", lambda *args: None)
    monkeypatch.setattr(local.local_key, "devices", lambda: {KEY: Path("virtual")})
    monkeypatch.setattr("builtins.input", lambda _prompt: "MOTION")

    def denied(key, *, de=False, remove=False):
        operations.append((key, de, remove))
        raise Problem("keyTimeout")

    monkeypatch.setattr(local, "assign_key", denied)
    with pytest.raises(Problem, match="keyTimeout"):
        local.apply(candidate(), 998, True)
    assert operations == [(KEY, True, False)]
    assert not commission.LOCATION.exists()


def test_local_summary_keeps_full_escaped_values_available(local, monkeypatch, capsys):
    item = candidate()
    details = local.describe_review(item, dict(PORT, device="usb\n\x1b[2J"), True)
    summary = capsys.readouterr().out
    assert "Maschine prüfen" in summary and "X -100 … 0 mm" in summary
    assert "S0 … 1000" in summary and "settingsDigest" not in summary
    assert r"\x1b" in summary and chr(27) not in summary
    responses = iter(("?", "MOTION"))
    monkeypatch.setattr("builtins.input", lambda _prompt: next(responses))
    local.confirm(True, "MOTION", details)
    expanded = capsys.readouterr().out
    assert "settingsDigest" in expanded and chr(27) not in expanded


def test_panel_accepts_different_local_operators_without_pairing(
    station, monkeypatch, tmp_path, setup_data
):
    c, payload, calls, _ = station
    data = {**payload, "panel": True, "localKey": None}
    assert c.post(API + "enroll", json={**payload, "panel": True}).status_code == 400
    assert (
        c.post(API + "enroll", headers={"forwarded": "for=192.168.10.2"}, json=data).status_code
        == 403
    )
    assert not calls
    response = c.post(API + "enroll", json=data)
    assert response.status_code == 200
    assert "olp_panel" not in c.cookies
    record = enrollment.Candidate.model_validate_json(
        (tmp_path / "private" / enrollment.PENDING).read_bytes()
    ).record
    assert record.panel is True and "panelId" not in response.json()
    assert c.get(API + "configuration").json()["stage"] is None
    monkeypatch.setattr(commission, "installed", lambda: record)
    assert c.get(API + "configuration").json()["method"] == "panel"
    c.cookies.clear()
    assert c.get(API + "configuration").status_code == 401
    login = {k: setup_data[k] for k in ("name", "password")}
    assert c.post("/api/login", json=login).is_success
    assert c.get(API + "configuration").json()["installation"] == record.receipt()
    forwarded = c.get(API + "configuration", headers={"x-forwarded-for": "192.168.10.2"})
    assert forwarded.json()["issue"] == "usbPanelLocal"
    other = {**login, "name": "other"}
    assert c.post("/api/users", json={**other, "role": "operator"}).is_success
    viewer = {**login, "name": "observer"}
    assert c.post("/api/users", json={**viewer, "role": "monitor"}).is_success
    assert c.post("/api/login", json=other).is_success
    operator = c.get(API + "configuration").json()
    assert operator["installation"] == record.receipt()
    assert not operator["panelAvailable"] and operator["panelIssue"] is None
    opening = {k: payload[k] for k in ("instance", "epoch", "present", "isolated")}
    proxy = c.post(API + "open", json=opening, headers={"x-forwarded-for": "192.168.10.2"})
    assert proxy.status_code == 403 and proxy.json()["code"] == "usbPanelLocal"
    assert c.post("/api/login", json=viewer).is_success
    assert c.post(API + "open", json=opening).status_code == 403

    assert c.post("/api/login", json=login).is_success
    change = {"password": login["password"], "nameOnly": True}
    assert c.post("/api/me/password", json=change).is_success
    assert c.post("/api/login", json={"name": login["name"], "nameOnly": True}).is_success
    config = c.get(API + "configuration").json()
    assert (
        not config["panelAvailable"] and config["issue"] == config["panelIssue"] == "usbPanelLocal"
    )
    assert c.post(API + "open", json=opening).status_code == 403


def test_panel_uses_normal_machine_setup_without_pairing(local, monkeypatch, capsys):
    item = candidate()
    item.record = item.record.model_copy(update={"panel": True, "localKey": None})
    item.verify()
    writes = []
    monkeypatch.setattr(local, "write_record", lambda record, gid: writes.append(record))
    words = iter(("MOTION",))
    monkeypatch.setattr("builtins.input", lambda _: next(words))
    local.apply(item, 998, False)
    assert "All authenticated local operators" in capsys.readouterr().out
    assert writes == [item.record]


def test_local_remove_handles_only_verified_legacy_panel_format(local, monkeypatch, capsys):
    import json

    original = candidate().record.model_dump()
    legacy = dict(original, panel="c" * 64, localKey=None)
    monkeypatch.setattr(commission.sys, "platform", "linux")
    monkeypatch.setattr(commission, "_trusted", lambda *_: None)
    monkeypatch.setattr(commission, "installed", REAL_INSTALLED)
    commission.LOCATION.write_text(json.dumps({**legacy, "localKey": KEY}))
    with pytest.raises(Problem, match="commissionFile"):
        local.remove_permission(True)
    commission.LOCATION.write_text(json.dumps(legacy))
    with pytest.raises(Problem, match="legacyPanel"):
        commission.installed()
    monkeypatch.setattr("builtins.input", lambda _: "")
    with pytest.raises(Problem, match="safety"):
        local.remove_permission(True)
    assert commission.LOCATION.exists()
    monkeypatch.setattr("builtins.input", lambda _: "REMOVE")
    local.remove_permission(True)
    assert not commission.LOCATION.exists()
    assert "Alte Browser-Einrichtung" in capsys.readouterr().out


@pytest.mark.parametrize(("homing", "limits"), [(False, False), (False, True), (True, False)])
def test_browser_control_requires_measured_reference(homing, limits):
    assert panel_issue(True, homing, limits) == "usbPanelHoming"
    assert panel_issue(False, homing, limits) == "usbPanelLocal"


def test_browser_option_available_regardless_of_keyboard(station, monkeypatch):
    client, _, calls, _ = station
    for keys in (True, False):
        config = client.get(API + "configuration").json()
        assert bool(config["keys"]) is keys
        assert config["panelAvailable"] and config["panelIssue"] is None
        monkeypatch.setattr(enrollment, "available_keys", lambda: [])
    assert not calls
