"""The persistent, read-only GRBL session owns only a disposable terminal pair."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import Config, Problem
from openlaserpi.machine import monitor
from openlaserpi.main import create_app
from openlaserpi.safety import commission, enrollment
from usb_lab import ESP_PROFILE, PORT, PROFILE, Lab, esp32_peer, wait

API = "/api/machine/usb/"
MONITOR = API + "monitor"


def ok(response):
    assert response.status_code == 200, response.text[:240]
    return response.json()


def state(c):
    return ok(c.get("/api/status"))["machine"]


def opening(c):
    current = ok(c.get("/api/status"))
    stamp = {"instance": current["instance"], "epoch": current["machine"]["epoch"]}
    inventory = ok(c.get(API + "inventory", params=stamp))
    saved = next(port for port in inventory["ports"] if port["saved"])
    return dict(**stamp, ticket=saved["ticket"], present=True, isolated=True)


def connected(c):
    value = state(c)
    if value.get("monitorError"):
        pytest.fail(str(value["monitorError"]))
    return value if value["connected"] else None


@pytest.fixture
def rig(tmp_path, monkeypatch, setup_data, request):
    selected = getattr(request, "param", PROFILE)
    lab = Lab()
    opened = []
    released = threading.Event()
    lab.released = released

    @contextmanager
    def acquire(profile, expected):
        assert expected == PORT and profile == selected and not opened
        opened.append(expected)
        try:
            yield lab.link
        finally:
            lab.link.close()
            released.set()

    def locked():
        raise Problem("physicalLocked", 403)

    stream = monitor.Monitor.stream
    monkeypatch.setattr(monitor, "acquire", acquire)
    monkeypatch.setattr(monitor, "ports", lambda: [PORT])
    monkeypatch.setattr(
        monitor.Monitor,
        "stream",
        lambda self, profile, expected: stream(self, profile, expected, settle=0),
    )
    monkeypatch.setattr(monitor, "INTERVAL", 0.06)
    monkeypatch.setattr(commission, "installed", locked)
    monkeypatch.setattr(enrollment, "available_keys", lambda: [])
    monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: [PORT])
    monkeypatch.setattr("openlaserpi.api.machine.ports", lambda: [PORT])
    cfg = Config(tmp_path, tmp_path / "web", serial_control=True, serial_enabled=True)
    try:
        with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as c:
            ok(c.post("/api/setup", json=setup_data))
            row = ok(c.post("/api/profiles", json=selected.model_dump()))
            ok(c.post("/api/profiles/" + row["id"] + "/select"))
            yield c, lab, opened
    finally:
        lab.dispose()


def test_monitor_owns_the_port_and_uses_no_control_commands(rig):
    c, lab, opened = rig
    request = opening(c)
    pending = ok(c.post(MONITOR, json=request))["machine"]
    assert pending["state"] == "connecting" and not pending["connected"]
    key = pending["monitor"]["id"]
    live = wait(lambda: connected(c))
    assert live["state"] == "monitoring" and live["inspection"]
    assert live["monitor"]["state"] == "Idle"
    assert live["monitor"]["machine"] == [-99, -99, 0] and live["monitor"]["units"] == "mm"
    assert live["position"] is None and not live["usb"]["active"]
    assert not c.portal.call(lambda: c.app.state.service.quiet)
    url = MONITOR + "/" + key
    result = ok(c.get(url))
    assert result["settings"]["30"] == 1000
    before = lab.peer.events.copy()
    wait(lambda: state(c)["monitor"]["samples"] >= 3)
    assert set(lab.peer.events[len(before) :]) == {"?"}
    assert opened == [PORT]
    assert c.post("/api/profiles/simulator/select").status_code == 409
    stamp = {"instance": request["instance"], "epoch": live["epoch"]}
    assert c.post(API + "open", json=dict(**stamp, present=True, isolated=True)).status_code == 409
    assert c.post(API + "plan", json=dict(**stamp, action="home")).status_code in (403, 409)
    assert c.post("/api/system/backups").status_code == 409
    assert c.delete(MONITOR + "/wrong").status_code == 409
    closing = ok(c.delete(url))["machine"]
    assert closing["state"] == "disconnecting" and not closing["connected"]
    wait(lambda: not state(c)["inspection"])
    assert lab.released.is_set() and c.portal.call(lambda: c.app.state.service.quiet)
    assert c.get(url).status_code == 409
    assert c.post(MONITOR, json=request).status_code == 409
    assert not state(c)["connected"] and state(c)["state"] == "disconnected"
    assert set(lab.peer.events) == {"?", "$G", "$I", "$#", "$N", "$$"}


def test_incompatible_s30_settings_are_visible_without_granting_control(rig):
    c, lab, _ = rig
    esp32_peer(
        lab.peer, {"Radio/Mode": "BT", "Radio/State": "ON", "Spindle/PWM/Frequency": "5000.000"}
    )
    ok(c.post(MONITOR, json=opening(c)))
    current = wait(lambda: connected(c))
    url = MONITOR + "/" + current["monitor"]["id"]
    details = ok(c.get(url))
    assert details["firmware"] == "1.1h.20220925" and details["named"]["Radio/State"] == "ON"
    assert details["controlIssues"]["espScale"] == ["Spindle/PWM/Frequency"]
    assert details["powerTargets"]["Spindle/PWM/Frequency"] == "1000 / 3000"
    assert current["monitor"]["checks"] == ["bluetooth", "pwm"]
    assert not current["usb"]["active"]
    assert ok(c.get(url)) == details
    ok(c.delete(url))
    wait(lambda: lab.released.is_set())
    assert lab.peer.events.count("[Radio/State]") == 1
    assert all(
        line in {"?", "$I", "$G", "$#", "$N", "$$"}
        or (line.startswith("[") and line.endswith("]") and "=" not in line)
        for line in lab.peer.events
    )


@pytest.mark.parametrize("event", ["drop", "motion", "alarm", "reset", "timeout", "door"])
def test_failed_monitor_drops_live_data_and_never_resumes(rig, event):
    c, lab, opened = rig
    ok(c.post(MONITOR, json=opening(c)))
    live = wait(lambda: connected(c))
    url = MONITOR + "/" + live["monitor"]["id"]
    if event == "drop":
        lab.unplug()
    elif event == "motion":
        lab.peer.position = (-98, -99, 0)
    elif event == "alarm":
        lab.peer.state = "Alarm"
    elif event == "reset":
        lab.peer.overrides["?"] = ["Grbl 1.1h ['$' for help]"]
    elif event == "timeout":
        lab.peer.overrides["?"] = []
    elif event == "door":
        lab.peer.extras = "|Pn:D"
    wait(lambda: not state(c)["inspection"])
    stopped = state(c)
    assert stopped["monitorError"]["code"] in (
        "alarm",
        "positionChange",
        "reset",
        "linkLost",
        "timeout",
        "door",
    )
    assert not stopped["connected"] and "monitor" not in stopped
    assert c.get(url).status_code == 409 and lab.released.is_set()
    assert state(c)["state"] == "disconnected" and opened == [PORT]


def test_monitor_requires_an_explicit_unspent_review_and_a_matching_profile(rig, monkeypatch):
    c, lab, opened = rig
    request = opening(c)
    for check in ("present", "isolated"):
        assert c.post(MONITOR, json={**request, check: False}).status_code == 409
    assert c.post(MONITOR, json={**request, "port": "/dev/ttyUSB0"}).is_error
    assert c.post(MONITOR, json={**request, "epoch": 0}).status_code == 409
    ticket = ok(c.get("/api/machine/ports", params={"epoch": request["epoch"]}))["ticket"]
    assert c.post(MONITOR, json={**request, "ticket": ticket}).status_code == 409
    other = {**PORT, "path": "/dev/ttyUSB6", "device": "/dev/ttyUSB6", "usb": "42:43:2-1.6"}
    monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: [other])
    listing = ok(c.get(API + "inventory", params={k: request[k] for k in ("instance", "epoch")}))
    assert (
        c.post(MONITOR, json={**request, "ticket": listing["ports"][0]["ticket"]}).status_code
        == 409
    )
    assert not opened and not lab.peer.events


def test_competing_tabs_and_logout_release_one_descriptor(rig):
    c, lab, opened = rig
    requests = [opening(c), opening(c)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda body: c.post(MONITOR, json=body), requests))
    assert sorted(result.status_code for result in results) == [200, 409]
    wait(lambda: connected(c))
    ok(c.post("/api/logout"))
    assert lab.released.wait(3)
    wait(lambda: not c.app.state.service.machine.busy)
    assert opened == [PORT]


@pytest.mark.parametrize("swapped", [False, True])
def test_review_closes_before_reusing_readings_and_never_issues_a_permit(rig, monkeypatch, swapped):
    c, lab, opened = rig
    request = opening(c)
    ok(c.post(MONITOR, json=request))
    live = wait(lambda: connected(c))
    key = live["monitor"]["id"]
    url = MONITOR + "/" + key
    old = {"instance": request["instance"], "epoch": request["epoch"]}
    assert c.post(url + "/review", json=old).status_code == 409
    stamp = dict(old, epoch=live["epoch"])
    assert c.post(MONITOR + "/stale/review", json=stamp).status_code == 409
    report = ok(c.get(url))
    if swapped:
        monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: [dict(PORT, serial="other")])
    response = c.post(url + "/review", json=stamp)
    assert lab.released.is_set() and opened == [PORT]
    after = state(c)
    assert after["state"] == "disconnected" and not after["inspection"]
    assert after["profile"] == live["profile"] and after["revision"] == live["revision"]
    assert lab.peer.events.count("$$") == 1
    if swapped:
        assert response.status_code == 409 and response.json()["code"] == "serialReview"
        return
    proposal = ok(response)
    assert proposal["epoch"] == after["epoch"] and proposal["report"] == report
    assert proposal["inventory"]["ports"][0]["saved"]
    stale = dict(request, epoch=after["epoch"], ticket=proposal["ticket"])
    assert c.post(MONITOR, json=stale).status_code == 409
    assert c.post(url + "/review", json=stamp).status_code == 409
    assert opened == [PORT]


def test_existing_alarm_without_banner_is_visible_only_for_monitoring(rig):
    c, lab, opened = rig
    lab.peer.state = "Alarm"
    request = opening(c)
    ok(c.post(MONITOR, json=request))
    live = wait(lambda: connected(c))
    assert live["state"] == "alarm" and live["monitor"]["state"] == "Alarm"
    assert not live["usb"]["active"] and not live["position"]
    stamp = {
        "instance": request["instance"],
        "epoch": live["epoch"],
        "isolated": True,
        "present": True,
    }
    assert c.post(API + "open", json=stamp).status_code == 409
    route = MONITOR + "/" + live["monitor"]["id"] + "/prepare"
    error = c.post(route, json={"instance": stamp["instance"], "epoch": stamp["epoch"]})
    assert error.status_code == 409 and error.json()["code"] == "alarm"
    assert state(c)["connected"]
    lab.peer.state = "Idle"
    wait(lambda: not state(c)["inspection"])
    assert state(c)["monitorError"]["code"] == "unexpectedActivity"
    assert not state(c)["connected"] and lab.released.is_set() and opened == [PORT]
    assert set(lab.peer.events) == {"?", "$I", "$G", "$#", "$N", "$$"}


def test_monitor_endpoints_reject_bearer_tokens_even_for_an_administrator(rig):
    c, lab, opened = rig
    token = ok(c.post("/api/tokens", json={"name": "Test", "scope": "operate"}))["token"]
    headers = {"authorization": "Bearer " + token}
    proposal = opening(c)
    assert c.post(MONITOR, json=proposal, headers=headers).status_code == 403
    assert opened == []
    ok(c.post(MONITOR, json=proposal))
    live = wait(lambda: connected(c))
    url = MONITOR + "/" + live["monitor"]["id"]
    stamp = {"instance": proposal["instance"], "epoch": live["epoch"]}
    assert c.get(url, headers=headers).status_code == 403
    assert c.delete(url, headers=headers).status_code == 403
    assert c.post(url + "/review", json=stamp, headers=headers).status_code == 403
    assert c.post(url + "/prepare", json=stamp, headers=headers).status_code == 403
    assert state(c)["connected"] and opened == [PORT]
    ok(c.delete(url))
    assert lab.released.wait(3)


def motion_prepare(c, monkeypatch):
    local = "f" * 64
    monkeypatch.setattr(
        enrollment, "available_keys", lambda: [{"id": local, "name": "Virtual", "event": "event1"}]
    )
    request = opening(c)
    ok(c.post(MONITOR, json=request))
    live = wait(lambda: connected(c))
    route = MONITOR + "/" + live["monitor"]["id"] + "/prepare"
    stamp = {"instance": request["instance"], "epoch": live["epoch"]}
    info = ok(c.post(route, json=stamp))
    assert info["epoch"] == live["epoch"] + 1 and not info["stage"]
    assert c.post(route, json=stamp).status_code == 409
    assert "prepared" not in ok(c.get(API + "configuration"))
    return info["prepared"], dict(
        request,
        epoch=info["epoch"],
        ticket=info["prepared"]["ticket"],
        measured=True,
        stage="motion",
        reviewed=True,
        minX=-100,
        minY=-100,
        localKey=local,
    )


def test_motion_proposal_uses_one_read_and_never_approves_control(rig, monkeypatch):
    c, lab, opened = rig
    draft, data = motion_prepare(c, monkeypatch)
    assert draft["limits"] == [[-100, -100], [-100, -100]]
    assert time.time() < draft["expires"] <= time.time() + 300
    assert lab.released.is_set() and not state(c)["connected"]
    assert c.post(API + "enroll", json=dict(data, stage="laser")).json()["code"] == "motionReview"
    assert c.post(API + "enroll", json=dict(data, reviewed=False)).json()["code"] == "isolateFirst"
    saved = ok(c.post(API + "enroll", json=data))
    assert saved["stage"] == "motion" and saved["settings"]["30"] == 1000
    assert c.post(API + "enroll", json=data).json()["code"] == "serialReview"
    assert not ok(c.get(API + "configuration"))["stage"]
    link = {k: data[k] for k in ("instance", "epoch", "present", "isolated")}
    assert c.post(API + "open", json=link).status_code == 403
    assert not state(c)["usb"]["active"]
    assert opened == [PORT] and lab.peer.events.count("$$") == 1
    assert set(lab.peer.events) == {"?", "$$", "$N", "$G", "$#", "$I"}


@pytest.mark.parametrize(
    "reason", ["reuse", "swapped", "window", "expired", "other-session", "profile"]
)
def test_passive_proposal_cannot_be_repurposed(rig, monkeypatch, reason):
    c, lab, opened = rig
    _, data = motion_prepare(c, monkeypatch)
    if reason == "reuse":
        data["measured"] = False
    if reason == "swapped":
        monkeypatch.setattr("openlaserpi.api.usb.ports", lambda: [dict(PORT, serial="other")])
    if reason == "window":
        data["minX"] += 1
    if reason == "profile":
        ok(c.post("/api/profiles/simulator/select"))
    if reason in ("expired", "other-session"):
        from dataclasses import replace

        def expire():
            reviews = c.app.state.service.machine.diagnostics.reviews
            ticket = data["ticket"]
            edits = {"expires": 0} if reason == "expired" else {"session": "different"}
            reviews[ticket] = replace(reviews[ticket], **edits)

        c.portal.call(expire)
    failed = c.post(API + "enroll", json=data)
    assert failed.status_code == 409, failed.text
    if reason not in ("window", "profile"):
        assert failed.json()["code"] == "serialReview"
    assert not (c.app.state.service.cfg.root / "private" / enrollment.PENDING).exists()
    assert opened == [PORT] and lab.peer.events.count("$$") == 1


@pytest.mark.parametrize("rig", [ESP_PROFILE], indirect=True)
@pytest.mark.parametrize(
    "fields,code",
    [
        ({"Radio/Mode": "BT", "Radio/State": "ON"}, "espRadio"),
        ({"Spindle/PWM/Frequency": "5000.000"}, "espScale"),
    ],
)
def test_s30_conflicts_remain_connected_before_setup(rig, fields, code):
    c, lab, opened = rig
    esp32_peer(lab.peer, fields)
    request = opening(c)
    ok(c.post(MONITOR, json=request))
    live = wait(lambda: connected(c))
    url = MONITOR + "/" + live["monitor"]["id"]
    result = c.post(url + "/prepare", json=dict(instance=request["instance"], epoch=live["epoch"]))
    assert result.status_code == 409 and result.json()["code"] == code
    assert state(c)["connected"] and opened == [PORT]
    assert lab.peer.events.count("$$") == 1
    ok(c.delete(url))


@pytest.mark.parametrize(
    "rig",
    [
        ESP_PROFILE.model_copy(
            update={"capabilities": ESP_PROFILE.capabilities.model_copy(update={"air": False})}
        )
    ],
    indirect=True,
)
def test_supported_s30_review_uses_homing_bounds_and_omits_unused_air(rig, monkeypatch):
    c, lab, opened = rig
    esp32_peer(lab.peer, {"Radio/Mode": "BT", "Radio/State": "OFF"})
    draft, data = motion_prepare(c, monkeypatch)
    assert draft["limits"] == [[-2, 0], [-2, 0]]
    saved = ok(c.post(API + "enroll", json=dict(data, minX=0, minY=0)))
    assert saved["named"]["Radio/State"] == "OFF" and "Air" not in saved["named"]
    assert opened == [PORT] and lab.peer.events.count("[Radio/State]") == 1


def test_monitor_without_local_input_stays_live_and_never_uses_an_old_review(rig, monkeypatch):
    c, lab, opened = rig
    request = opening(c)
    ok(c.post(MONITOR, json=request))
    live = wait(lambda: connected(c))
    url = MONITOR + "/" + live["monitor"]["id"] + "/prepare"
    stamp = dict(instance=request["instance"], epoch=live["epoch"])
    assert c.post(url, json=stamp).json()["code"] == "usbLocalInput"
    frame = state(c)
    assert frame["connected"] and frame["monitor"]["id"] == live["monitor"]["id"]
    assert not frame["usb"]["active"]
    monkeypatch.setattr(
        enrollment,
        "available_keys",
        lambda: [{"id": "f" * 64, "event": "event1", "name": "Virtual"}],
    )
    c.portal.call(
        lambda: setattr(c.app.state.service.machine.diagnostics.monitor, "review_until", 0)
    )
    assert c.post(url, json=stamp).json()["code"] == "usbReviewExpired"
    assert state(c)["connected"] and not state(c)["monitor"]["recent"]
    assert opened == [PORT] and lab.peer.events.count("$$") == 1


def test_monitor_without_keyboard_can_explicitly_request_panel_review(rig):
    c, lab, opened = rig
    request = opening(c)
    ok(c.post(MONITOR, json=request))
    live = wait(lambda: connected(c))
    url = MONITOR + "/" + live["monitor"]["id"] + "/prepare"
    stamp = dict(instance=request["instance"], epoch=live["epoch"], panel=True)
    data = ok(c.post(url, json=stamp))
    assert data["panelAvailable"] and data["prepared"]["panel"]
    assert not state(c)["connected"] and not state(c)["usb"]["active"]
    assert opened == [PORT] and lab.peer.events.count("$$") == 1
