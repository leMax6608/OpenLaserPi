"""From authenticated requests through the real scheduler and a private terminal pair."""

import secrets
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import Config
from openlaserpi.machine import usb
from openlaserpi.main import create_app
from openlaserpi.safety import commission
from usb_lab import MIXED, PROFILE, Lab, installation, wait

pytestmark = pytest.mark.usefixtures("collect_before_usb")

USB = "/api/machine/usb/"
RAW_JOB = MIXED.split(b"\n", 1)[1]
POWERED = "G1X7Y6F600S300"


def ok(response):
    assert response.status_code == 200, response.text[:300]
    return response.json()


class Station:
    def __init__(self, client, lab):
        self.client, self.lab, self.peer = client, lab, lab.peer

    def state(self):
        return ok(self.client.get("/api/status"))["machine"]

    def stamp(self, **payload):
        status = ok(self.client.get("/api/status"))
        return dict(instance=status["instance"], epoch=status["machine"]["epoch"], **payload)

    def call(self, route, **payload):
        return self.client.post(USB + route, json=self.stamp(**payload))

    def until(self, state):
        def read():
            m = self.state()
            if m["fault"] and state in ("idle", "unreferenced", "paused"):
                raise AssertionError(m["fault"])
            return m if m["state"] == state else None

        return wait(read)

    def open(self):
        ok(self.call("open", isolated=True, present=True))
        return self.until("unreferenced")

    def confirm(self, action, **kw):
        review = ok(self.call("plan", action=action, **kw))
        self.lab.keys.click()

        def confirmed():
            current = self.state()
            usb_state = current["usb"]
            assert not current["fault"], (
                current["fault"],
                usb_state["phase"],
                self.peer.events[-8:] if self.peer else (),
            )
            assert usb_state["requestId"] == review["requestId"]
            return usb_state["confirmed"]

        wait(confirmed)
        return review["token"]

    def execute(self, token):
        return self.call("execute", token=token, present=True, protections=True)

    def perform(self, action, **kw):
        token = self.confirm(action, **kw)
        ok(self.execute(token))
        return self.until("idle")

    def ready(self):
        self.open()
        return self.perform("home")

    def queue(self, content=RAW_JOB, name="custom.nc"):
        file = ok(self.client.post("/api/files", files={"file": (name, content)}))
        return ok(self.client.post("/api/jobs", json={"file": file["id"]}))["id"]

    def preflight(self, key):
        return ok(self.client.post(f"/api/jobs/{key}/preflight"))["approval"]

    def start(self, key, approval, token, op="start", protections=True):
        return self.client.post(
            f"/api/jobs/{key}/{op}",
            json=dict(approval=approval, present=True, protections=protections, localToken=token),
        )

    def run(self, key, op="start"):
        approval = self.preflight(key)
        token = self.confirm(op, job=key, approval=approval)
        result = self.start(key, approval, token, op)
        if result.status_code != 200:
            owner = self.client.app.state.service.machine
            box = owner.usb.box
            raise AssertionError(
                (result.status_code, result.json()["code"], owner.fault, box and box.failure)
            )

    def job(self, key):
        return ok(self.client.get(f"/api/jobs/{key}"))

    def interrupt(self, action):
        return self.client.post("/api/machine/control", json={"action": action})


@pytest.fixture
def station(tmp_path, setup_data, monkeypatch, request):
    cfg = Config(tmp_path, tmp_path / "web", serial_control=True, serial_enabled=True)
    with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as client:
        ok(client.post("/api/setup", json=setup_data))
        data = ok(client.post("/api/profiles", json=PROFILE.model_dump()))
        key = data["id"]
        ok(client.post(f"/api/profiles/{key}/select"))
        record = installation(getattr(request, "param", "laser"), key=key)
        lab = Lab(record)
        if record.stage == "laser":
            client.portal.call(client.app.state.service.db.set, "usbMotion", record.binding())

        def run(box, chosen, profile):
            assert profile == PROFILE and chosen == record
            usb.serve(box, chosen, profile, lab, settle=0.0)

        monkeypatch.setattr(commission, "installed", lambda: record)
        monkeypatch.setattr(usb, "run_usb", run)
        try:
            yield Station(client, lab)
        finally:
            m = client.app.state.service.machine
            if m.usb.active:
                if (
                    m.run
                    or m.state not in ("idle", "unreferenced")
                    or client.portal.call(m.snapshot)["air"]
                ):
                    client.post("/api/machine/control", json={"action": "abort"})
                else:
                    client.post(USB + "close", json=Station(client, lab).stamp())
                wait(lambda: not m.usb.active)
            lab.dispose()


@pytest.mark.parametrize(
    "content",
    [MIXED, b"; Test\r\n  ; openlaserpi v1 / Simulation / test\r\n" + RAW_JOB],
)
def test_uploaded_studio_simulation_is_refused_before_usb_approval(station, content):
    station.ready()
    key = station.queue(content)
    result = station.client.post(f"/api/jobs/{key}/preflight")
    assert result.status_code == 400 and result.json()["code"] == "simulationArtifact"
    assert station.job(key)["error"] == "simulationArtifact"
    assert station.job(key)["state"] == "queued"
    assert station.client.get(f"/api/jobs/{key}/download").content == content
    assert "M4S0" not in station.peer.events and not station.state()["usb"]["confirmed"]


def test_link_needs_explicit_review_and_reference(station):
    s = station
    assert s.state()["usb"]["enabled"] and not s.state()["simulation"]
    assert s.call("open", isolated=False, present=True).status_code == 409
    assert s.call("open", isolated=True, present=False).status_code == 409
    assert not s.peer.events
    state = s.open()
    assert state["usb"]["raw"] == [-99, -99, 0] and state["position"] is None
    assert state["usb"]["levels"] is None and state["usb"]["method"] == "key"
    assert s.call("plan", action="jog", delta=1).status_code == 409
    assert s.client.post("/api/profiles/simulator/select").status_code == 409
    assert s.client.post("/api/machine/inspect", json={"isolated": True}).status_code == 409
    assert s.client.post("/api/machine/console", json={"command": "$H"}).status_code == 403
    assert s.interrupt("home").status_code == 403
    assert "$H" not in s.peer.events
    state = s.perform("home")
    assert s.peer.events.count("$H") == 1
    assert state["position"] == [1, 1, 0] and state["air"] is False
    state = s.perform("jog", axis="Y", delta=3.5, speed=200)
    assert state["work"] == [1, 4.5, 0] and state["usb"]["raw"] == [-99, -95.5, 0]
    assert s.call("plan", action="jog", axis="X", delta=-2).status_code >= 400
    assert s.perform("origin")["work"] == [0, 0, 0]
    s.perform("jog", delta=2)
    assert s.perform("return")["position"] == [1, 4.5, 0]
    assert s.perform("air", enabled=True)["air"]
    assert s.call("plan", action="home").status_code == 409
    assert s.call("close").status_code == 409
    assert not s.perform("air", enabled=False)["air"]
    ok(s.call("close"))
    assert not s.until("disconnected")["usb"]["uncertain"]
    assert not s.client.portal.call(s.client.app.state.service.db.setting, "usbActive")
    assert all(not cmd.startswith(("M3", "M4")) for cmd in s.peer.events)
    assert ok(s.client.post("/api/profiles/simulator/select"))["machine"]["simulation"]


def test_preexisting_key_review_substitution_replay_and_race(station):
    s = station
    s.open()
    s.lab.keys.click()
    token = ok(s.call("plan", action="home"))["token"]
    assert s.execute(token).json()["code"] == "localConfirm"
    s.lab.keys.click()
    wait(lambda: s.state()["usb"]["confirmed"])
    assert token not in s.client.get("/api/status").text
    ok(s.client.delete(USB + "plan?reference=" + s.state()["usb"]["requestId"]))
    assert s.execute(token).status_code == 409
    fresh = s.confirm("home")
    assert s.execute(token).status_code == 409
    assert s.call("execute", token=fresh, present=True, protections=False).status_code == 400
    cmd = s.stamp(token=fresh, present=True, protections=True)
    with ThreadPoolExecutor(2) as pool:
        results = list(
            pool.map(lambda _: s.client.post(USB + "execute", json=cmd).status_code, range(2))
        )
    assert sorted(results) == [200, 409]
    s.until("idle")
    assert s.peer.events.count("$H") == 1
    assert s.execute(fresh).status_code == 409


def test_token_and_other_sessions_cannot_control_but_operator_can_stop(station, setup_data):
    s = station
    token = ok(s.client.post("/api/tokens", json={"name": "Test", "scope": "operate"}))["token"]
    headers = {"authorization": "Bearer " + token}
    assert s.client.get(USB + "trace", params=s.stamp(), headers=headers).status_code == 403
    assert (
        s.client.post(
            USB + "open", json=s.stamp(isolated=True, present=True), headers=headers
        ).status_code
        == 403
    )
    s.open()
    review = s.confirm("home")
    owner = s.state()["usb"]
    assert owner["owned"] and 0 < owner["sessionSeconds"] <= 28800
    assert 0 < owner["confirmationMs"] <= 15_000 < owner["reviewMs"] <= 60_000
    assert owner["confirmed"] and owner["requestId"] and owner["request"] == "home"
    for channel in (
        ok(s.client.get("/api/status", headers=headers))["machine"]["usb"],
        s.client.portal.call(s.client.app.state.service.snapshot)["machine"]["usb"],
    ):
        assert channel["active"] and not channel["owned"] and not channel["confirmed"]
        assert channel["request"] is None and channel["requestId"] is None
        assert channel["sessionSeconds"] is None and channel["confirmationMs"] == 0
    s.client.cookies.clear()
    ok(s.client.post("/api/login", json={k: setup_data[k] for k in ("name", "password")}))
    with s.client.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as ws:
        channel = ws.receive_json()["machine"]["usb"]
        assert not channel["owned"] and not channel["confirmed"]
        assert channel["requestId"] is None and channel["reviewMs"] == 0
    assert s.execute(review).status_code == 403
    assert s.call("plan", action="home").status_code == 403
    ok(s.interrupt("abort"))
    assert s.until("fault")["usb"]["uncertain"]
    assert "$H" not in s.peer.events
    assert s.client.post("/api/profiles/simulator/select").status_code == 409
    assert s.call("recover", isolated=False, present=True).status_code == 409
    ok(s.call("recover", isolated=True, present=True))
    assert s.state()["state"] == "disconnected" and not s.state()["connected"]


def test_monitor_has_no_plan_stop_or_approval(station):
    s = station
    data = dict(name="read", password=secrets.token_urlsafe(15))
    ok(s.client.post("/api/users", json={**data, "role": "monitor"}))
    ok(s.client.post("/api/login", json=data))
    assert s.call("open", isolated=True, present=True).status_code == 403
    assert s.client.get(USB + "trace", params=s.stamp()).status_code == 403
    assert s.call("plan", action="home").status_code == 403
    assert s.interrupt("abort").status_code == 403
    assert not s.peer.events


@pytest.mark.parametrize("operation", ["start", "frame"])
def test_local_plan_describes_the_checked_job_without_transmitting_it(station, operation):
    s = station
    s.ready()
    key = s.queue()
    row = s.job(key)
    proof = ok(s.client.post(f"/api/jobs/{key}/preflight"))
    preview = proof["preview"]
    args = dict(action=operation, job=key, approval=proof["approval"])
    assert s.call("plan", **args, jobSummary={"maxPower": 0}).status_code == 422
    reply = ok(s.call("plan", **args))
    assert preview["maxPower"] > 0
    assert reply["emitting"] is (operation == "start")
    assert reply["jobSummary"] == {
        "id": key,
        "name": row["name"],
        "material": row["metadata"]["material"],
        "hash": row["hash"],
        "frameBounds": preview["frameBounds"],
        "maxPower": preview["maxPower"] if operation == "start" else 0,
        "ceiling": row["profile"]["data"]["maxPower"],
        "seconds": preview["seconds"] if operation == "start" else None,
    }
    assert s.job(key)["state"] == "queued" and s.state()["state"] == "idle"
    assert "M4S0" not in s.peer.events


def test_job_uses_two_distinct_single_use_permissions_and_verified_history(station):
    s = station
    s.ready()
    key = s.queue()
    s.run(key, "frame")
    s.until("idle")
    assert s.job(key)["state"] == "queued" and "M4S0" not in s.peer.events
    approval = s.preflight(key)
    assert s.start(key, approval, "").status_code == 409
    token = s.confirm("start", job=key, approval=approval)
    assert s.execute(token).status_code == 409
    assert s.start(key, approval, token, "frame").status_code == 409
    assert s.start(key, approval, token, protections=False).status_code == 400
    assert "M4S0" not in s.peer.events
    s.peer.skip = "G4 P0.01"
    ok(s.start(key, approval, token))
    wait(lambda: s.peer.pending)
    wait(lambda: s.state()["job"]["draining"])
    job = s.state()["job"]
    assert job["accepted"] == 16 and job["executed"] == 0 and job["progress"] < 100
    assert s.job(key)["state"] == "running"
    s.peer.release.set()
    s.until("idle")
    job = s.job(key)
    assert job["executed"] == 16 and job["state"] == "completed"
    meta = job["metadata"]
    assert meta["simulationRate"] is None and meta["resolution"]["min_x"] == -100
    assert meta["commission"]["settings"] == s.lab.record.settingsDigest
    assert s.start(key, approval, token).status_code == 409
    ok(s.call("close"))
    s.until("disconnected")
    assert ok(s.client.get(f"/api/jobs/{key}/preview"))["total"] == 16
    assert s.client.get(f"/api/jobs/{key}/download").content == RAW_JOB


@pytest.mark.parametrize("station", ["motion"], indirect=True)
def test_motion_review_rejects_emission_and_allows_frame(station):
    s = station
    s.ready()
    key = s.queue()
    approval = s.preflight(key)
    assert s.call("plan", action="start", job=key, approval=approval).json()["code"] == "motionOnly"
    s.run(key, "frame")
    s.until("idle")
    assert all(not line.startswith("M4") for line in s.peer.events)


def test_completed_frame_rechecks_once_without_reusing_usb_permission(station):
    s = station
    s.ready()
    key = s.queue()
    url = f"/api/jobs/{key}/preflight"
    old = ok(s.client.post(url))
    assert old["canRecheck"]
    token = s.confirm("frame", job=key, approval=old["approval"])
    active = ok(s.start(key, old["approval"], token, "frame"))["machine"]
    assert active["job"]["frameRef"] == old["frameRef"]
    assert active["completedFrame"] is None
    idle = s.until("idle")
    assert idle["completedFrame"] == old["frameRef"]
    after = s.stamp(afterFrame=old["frameRef"])
    new = ok(s.client.post(url, json=after))
    assert new["approval"] != old["approval"]
    assert new["preview"]["frameBounds"] == old["preview"]["frameBounds"]
    assert s.client.post(url, json=after).status_code == 409
    assert s.start(key, new["approval"], token).status_code == 409
    assert s.start(key, new["approval"], "").status_code == 409
    assert s.job(key)["state"] == "queued" and s.state()["state"] == "idle"
    assert all(not line.startswith("M4") for line in s.peer.events)


def test_normal_pause_needs_report_and_a_new_local_confirmation(station):
    s = station
    s.ready()
    s.peer.skip = POWERED
    key = s.queue()
    s.run(key)
    wait(lambda: s.peer.pending)
    wait(lambda: s.state()["usb"]["phase"] == "running")
    ok(s.interrupt("pause"))
    held = s.until("paused")
    assert held["usb"]["controller"] == "Hold" and held["usb"]["resume"]
    assert s.job(key)["state"] == "paused"
    plan = ok(s.call("plan", action="resume"))
    assert s.execute(plan["token"]).status_code == 409
    assert s.interrupt("resume").status_code == 403
    assert "~" not in s.peer.events
    ok(s.execute(s.confirm("resume")))
    wait(lambda: "~" in s.peer.events)
    s.peer.release.set()
    s.until("idle")
    assert s.job(key)["state"] == "completed" and s.peer.events.count("~") == 1


@pytest.mark.parametrize(
    ("cause", "fault"),
    [
        ("unplug", "linkLost"),
        ("stop", "abortRequested"),
        ("alarm", "alarm"),
        ("key", "keyLost"),
        ("reset", "reset"),
    ],
)
def test_failure_never_marks_complete_or_advances_queue(station, cause, fault):
    s = station
    s.ready()
    s.peer.skip = POWERED
    key = s.queue()
    following = ok(s.client.post("/api/jobs", json={"file": s.job(key)["file_id"]}))["id"]
    s.run(key)
    wait(lambda: s.peer.pending)
    if cause == "unplug":
        s.lab.unplug()
    elif cause == "key":
        s.lab.keys.close()
    elif cause == "stop":
        ok(s.interrupt("abort"))
    elif cause == "alarm":
        s.peer.send("ALARM:1")
    else:
        s.peer.send("Grbl 1.1h [test]")
    wait(lambda: s.state()["fault"])
    state = s.state()
    assert state["usb"]["uncertain"] and state["fault"] == fault
    assert not state["connected"] and state["position"] is None and state["pwm"] is None
    assert s.job(key)["state"] == "failed" and s.job(key)["error"] == fault
    assert s.job(following)["state"] == "queued" and s.peer.events.count(POWERED) == 1
    assert s.client.portal.call(s.client.app.state.service.db.setting, "usbActive")
    if cause != "unplug":
        wait(lambda: s.peer.events[-2:] == ["!", "\x18"])
    ok(s.call("recover", present=True, isolated=True))
    assert s.client.portal.call(s.client.app.state.service.db.setting, "usbMotion") is None
    assert s.call("open", isolated=True, present=True).json()["code"] == "motionReview"
    assert "~" not in s.peer.events


@pytest.mark.parametrize("old", [None, "0" * 64])
def test_local_laser_review_needs_local_frame_after_restore(station, old):
    s = station
    s.client.portal.call(s.client.app.state.service.db.set, "usbMotion", old)
    assert s.call("open", isolated=True, present=True).json()["code"] == "motionReview"
    assert not s.peer.events
    assert not s.state()["connected"]


def test_crash_latch_prevents_reconnect_or_profile_switch(tmp_path, setup_data, monkeypatch):
    cfg = Config(tmp_path, tmp_path / "web", serial_control=True)
    monkeypatch.setattr(usb, "run_usb", lambda *_: pytest.fail("Unexpected device open"))
    with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as c:
        ok(c.post("/api/setup", json=setup_data))
        record = ok(c.post("/api/profiles", json=PROFILE.model_dump()))
        ok(c.post(f"/api/profiles/{record['id']}/select"))
        c.portal.call(
            c.app.state.service.db.set, "usbActive", {"profile": record["id"], "revision": 1}
        )
    with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as c:
        ok(c.post("/api/login", json={k: setup_data[k] for k in ("name", "password")}))
        status = ok(c.get("/api/status"))
        assert status["machine"]["state"] == "unknown"
        assert status["machine"]["usb"]["uncertain"]
        assert c.post("/api/profiles/simulator/select").status_code == 409
        assert (
            c.post(
                USB + "open",
                json=dict(
                    instance=status["instance"],
                    epoch=status["machine"]["epoch"],
                    present=True,
                    isolated=True,
                ),
            ).status_code
            == 409
        )
        assert (
            c.post(
                USB + "recover",
                json=dict(
                    instance=status["instance"],
                    epoch=status["machine"]["epoch"],
                    present=True,
                    isolated=True,
                ),
            ).status_code
            == 200
        )


def studio_program(machine):
    return {
        "version": 1,
        "machineId": machine["profileId"],
        "machineBinding": {
            "profileDigest": machine["profileDigest"],
            "revision": machine["revision"],
        },
        "name": "Reviewed program",
        "layers": [
            {
                "id": "l",
                "name": "Frame",
                "cut": {"operation": "cut", "speed": 400, "power": 0},
                "engrave": {"operation": "line", "speed": 1500, "power": 8},
            }
        ],
        "objects": [
            {
                "id": "o",
                "name": "Test rectangle",
                "kind": "rect",
                "layer": "l",
                "width": 4,
                "height": 3,
                "x": 5,
                "y": 6,
            }
        ],
    }


def test_physical_design_cannot_reuse_stale_or_missing_machine_evidence(station):
    m = station.ready()
    project = studio_program(m)
    original = project["machineBinding"]
    client = station.client
    for binding in (
        None,
        {**original, "revision": original["revision"] + 1},
        {**original, "profileDigest": "1" * 64},
    ):
        body = {**project, "machineBinding": binding}
        response = client.post("/api/studio/preview", json=body)
        assert response.status_code == 409 and response.json()["code"] == "projectRecheck"
    response = client.post("/api/studio/generate", json={"project": project})
    assert response.status_code == 409 and response.json()["code"] == "projectReview"
    review = ok(client.post("/api/studio/preview", json=project))["review"]
    project["layers"][0]["engrave"]["power"] = 9
    response = client.post("/api/studio/generate", json={"project": project, "review": review})
    assert response.status_code == 409 and response.json()["code"] == "conflict"
    project["layers"][0]["engrave"]["power"] = 0.0001
    response = client.post("/api/studio/preview", json=project)
    assert response.status_code == 400 and response.json()["code"] == "powerResolution"
    assert "M4S0" not in station.peer.events


def test_supervised_export_reimport_checks_usb_target_before_any_output(station):
    m = station.ready()
    project = studio_program(m)
    c = station.client
    report = ok(c.post("/api/studio/preview", json=project))
    result = ok(
        c.post("/api/studio/generate", json={"project": project, "review": report["review"]})
    )
    data = c.get("/api/files/" + result["file"]["id"] + "/download").content
    first, tag, program = data.split(b"\n", 2)
    assert b"supervised USB" in first and tag.startswith(b"; OLP-TARGET v1 ")
    assert len(tag.split()[-1]) == 64 and b"/dev" not in data
    for invalid in (
        first + b"\n" + program,
        data.replace(tag, tag + b"x"),
        data.replace(tag, b"; OLP-TARGET v1 " + b"1" * 64),
        first + b"\n" + tag + b"\n" + tag + b"\n" + program,
        program + tag + b"\n",
    ):
        key = station.queue(invalid, secrets.token_hex(5) + ".nc")
        response = c.post(f"/api/jobs/{key}/preflight")
        assert response.status_code == 400 and response.json()["code"] == "programTarget"
        assert not station.state()["usb"]["confirmed"]
    key = station.queue(data)
    station.preflight(key)
    assert "M4S0" not in station.peer.events
    station.run(key)
    station.until("idle")
    assert station.job(key)["state"] == "completed"
    assert not any("TARGET" in line for line in station.peer.events)
    ok(station.call("close"))
    station.until("disconnected")
    assert ok(c.get(f"/api/jobs/{key}/preview"))["bounds"] == report["bounds"]


def independent_login(s, setup_data):
    s.client.cookies.clear()
    ok(s.client.post("/api/login", json={k: setup_data[k] for k in ("name", "password")}))


def test_checked_settings_are_private_bound_and_never_request_more_serial_data(station):
    s = station
    client = s.client
    assert client.get(USB + "evidence", params=s.stamp()).status_code == 403
    s.open()
    stamp = s.stamp()
    initial_reads = [v for v in s.peer.events if v != "?"]
    payload = ok(client.get(USB + "evidence", params=stamp))
    assert payload["firmware"] == PROFILE.firmware
    assert payload["settings"]["30"] == 1000 and payload["settings"]["100"] == 250
    assert payload["origin"] == [-100, -100, 0]
    assert payload["minX"] == payload["minY"] == -100 and payload["feed"] == PROFILE.maxFeed
    assert payload["named"] == {} and set(payload) == {
        "captured",
        "firmware",
        "settings",
        "named",
        "origin",
        "minX",
        "minY",
        "feed",
    }
    assert payload == ok(client.get(USB + "evidence", params=stamp))
    assert client.get(USB + "evidence", params=dict(stamp, instance="f" * 32)).status_code == 409
    assert [v for v in s.peer.events if v != "?"] == initial_reads
    s.perform("home")
    assert client.get(USB + "evidence", params=stamp).status_code == 409
    queued = s.queue()
    user = dict(name="op", password=secrets.token_urlsafe(15))
    ok(client.post("/api/users", json=dict(user, role="operator")))
    client.cookies.clear()
    ok(client.post("/api/login", json=user))
    assert client.get(USB + "evidence", params=s.stamp()).status_code == 403
    assert s.state()["usb"]["sampleMs"] is not None
    assert client.post(f"/api/jobs/{queued}/preflight").json()["code"] == "usbOwner"
    assert s.job(queued)["error"] is None
    ok(s.call("close"))
    assert not s.until("disconnected")["usb"]["active"]


@pytest.mark.parametrize("event", ["logout", "expired", "revoke"])
def test_idle_link_released_without_movement_when_session_ends(station, setup_data, event):
    s = station
    s.open()
    receipt = s.confirm("home")
    machine = s.client.app.state.service.machine
    if event == "logout":
        ok(s.client.post("/api/logout"))
    if event == "expired":
        s.client.portal.call(lambda: machine.db.execute("UPDATE credentials SET expires=0"))
    independent_login(s, setup_data)
    if event == "revoke":
        assert ok(s.client.delete("/api/me/sessions"))["revoked"] == 1
    state = s.until("disconnected")
    assert not state["fault"] and not state["usb"]["active"]
    assert s.execute(receipt).status_code == 403
    assert not {"$H", "!", "\x18"}.intersection(s.peer.events)
    assert s.client.portal.call(machine.db.setting, "usbActive") is None


def test_idle_setup_time_does_not_consume_first_local_sample(station):
    from openlaserpi.safety.gate import MAX_GAP_NS

    # A slow test runner may park the station before it grants the worker
    # ownership. The local input belongs to the worker only after open.
    time.sleep(MAX_GAP_NS / 1e9 + 0.05)
    assert station.open()["state"] == "unreferenced"
    assert not any(line.startswith(("G", "M", "$H")) for line in station.peer.events)


@pytest.mark.parametrize("action", ["job", "paused", "air"])
def test_active_logout_requests_stop_and_latches_uncertainty(station, setup_data, action):
    s = station
    s.ready()
    if action == "air":
        s.perform("air", enabled=True)
        assert s.state()["air"]
    else:
        s.peer.skip = POWERED
        job = s.queue()
        s.run(job)
        wait(lambda: s.peer.pending)
        if action == "paused":
            ok(s.interrupt("pause"))
            s.until("paused")
            s.confirm("resume")
    ok(s.client.post("/api/logout"))
    independent_login(s, setup_data)
    state = s.until("fault")
    assert state["fault"] == "usbSessionEnded" and state["usb"]["uncertain"]
    wait(lambda: s.peer.events[-2:] == ["!", "\x18"])
    assert "~" not in s.peer.events
    if action != "air":
        assert s.job(job)["state"] == "failed" and s.job(job)["error"] == "usbSessionEnded"
    assert s.client.portal.call(s.client.app.state.service.db.setting, "usbActive")


def test_only_the_owner_can_release_a_hold_requested_by_a_second_operator(station, setup_data):
    s = station
    s.ready()
    s.peer.skip = POWERED
    job = s.queue()
    s.run(job)
    wait(lambda: s.peer.pending)
    saved = dict(s.client.cookies)
    independent_login(s, setup_data)
    ok(s.interrupt("pause"))
    assert not s.until("paused")["usb"]["resume"]
    assert s.call("plan", action="resume").status_code == 403
    s.client.cookies.clear()
    s.client.cookies.update(saved)
    assert s.state()["usb"]["resume"]
    with s.client.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as ws:
        assert ws.receive_json()["machine"]["usb"]["owned"]
    ok(s.execute(s.confirm("resume")))
    wait(lambda: "~" in s.peer.events)
    s.peer.release.set()
    s.until("idle")
    assert s.job(job)["state"] == "completed" and s.peer.events.count("~") == 1


@pytest.mark.parametrize("station", ["motion"], indirect=True)
def test_user_position_and_isolated_frame_use_local_confirmation_and_exact_work_space(station):
    s = station
    ready = s.ready()
    assert ready["work"] == [1, 1, 0]
    starts = len(s.peer.events)
    wrong = s.call("plan", action="dryFrame", target={"x": 2, "y": 1, "width": 99, "height": 3})
    assert wrong.json()["code"] == "bounds"
    assert s.call("plan", action="moveTo").json()["code"] == "invalid"
    assert s.call("plan", action="moveTo", target={"x": 4, "y": 1, "power": 12}).status_code >= 400
    assert (
        s.call("plan", action="jog", target={"x": 4, "y": 1}, delta=1).json()["code"] == "invalid"
    )
    assert s.call("plan", action="moveTo", target={"x": 1.001, "y": 1}).json()["code"] == "usbStep"
    move = dict(action="moveTo", target={"x": 12, "y": 8.5}, speed=400)
    assert s.client.post("/api/machine/control", json=s.stamp(**move)).status_code == 403
    plan = ok(s.call("plan", **move))
    assert not plan["emitting"] and s.execute(plan["token"]).json()["code"] == "localConfirm"
    assert [v for v in s.peer.events[starts:] if v != "?"] == []
    state = s.perform(**move)
    assert state["position"] == [12, 8.5, 0]
    assert s.execute(plan["token"]).status_code == 409
    s.perform("origin")
    assert s.state()["offset"] == [12, 8.5, 0]
    before = len(s.peer.events)
    state = s.perform("dryFrame", target={"x": -2, "y": -1.25, "width": 10, "height": 5}, speed=300)
    assert state["position"] == [10, 7.25, 0] and state["work"] == [-2, -1.25, 0]
    assert [v for v in s.peer.events[before:] if v.startswith("G1")] == [
        "G1X-2Y-1.25F300S0",
        "G1X8Y-1.25F300S0",
        "G1X8Y3.75F300S0",
        "G1X-2Y3.75F300S0",
        "G1X-2Y-1.25F300S0",
    ]
    assert not [v for v in s.peer.events[starts:] if v.startswith(("G0", "M3", "M4"))]
    assert (
        s.client.portal.call(s.client.app.state.service.db.setting, "usbMotion")
        == s.lab.record.binding()
    )
    assert state["pwm"] == 0 and not state["air"]


@pytest.mark.parametrize(
    ("response", "failure", "kind", "number"),
    [
        ("ALARM:1", "alarm", "alarm", 1),
        ("ALARM:10", "alarm", "alarm", 10),
        ("error:20", "controllerError", "error", 20),
        ("error:99999", "controllerError", "error", 99999),
        ("error:123456", "badFrame", None, None),
        ("Grbl 1.1h [test]", "reset", None, None),
    ],
)
def test_reported_controller_failure_preserves_counters_and_source_line_without_raw_data(
    station, response, failure, kind, number
):
    s = station
    s.ready()
    s.peer.skip = POWERED
    key = s.queue()
    s.run(key)
    wait(lambda: s.peer.pending)
    s.peer.send(response)
    state = s.until("alarm" if failure == "alarm" else "fault")
    assert state["fault"] == failure
    info = state["usb"]["incident"]
    assert info["kind"] == kind and info["number"] == number
    assert info["dialect"] == "grbl" and info["phase"] == "running"
    assert info["at"] > 0
    assert set(info) == {
        "at",
        "phase",
        "dialect",
        "kind",
        "number",
        "line",
        "sent",
        "accepted",
        "executed",
    }
    assert info["line"] == 6 and RAW_JOB.splitlines()[5].replace(b" ", b"").decode() == POWERED
    detail = s.job(key)
    assert detail["state"] == "failed" and detail["metadata"]["incident"] == info
    assert detail["sent"] == info["sent"] == 5
    assert detail["accepted"] == info["accepted"] == 4 and detail["executed"] == 0
    assert info["executed"] == 0
    wait(lambda: s.peer.events[-2:] == ["!", "\x18"])
    assert "G1X7Y10F600S300" not in s.peer.events
    trace = ok(s.client.get(USB + "trace", params=s.stamp()))
    assert [row["command"] for row in trace[-2:]] == ["!", "Ctrl-X"]
    (last,) = [r for r in trace if r["command"] == POWERED]
    assert last["line"] == 6 and last["atMs"] > 0
    assert last["reply"] == (response if kind == "error" else "noReply")
    if kind == "alarm":
        assert trace[-3]["reply"] == response and not trace[-3]["command"]
    if not kind:
        assert all(
            response not in value for row in trace for value in (row["reply"], row["command"])
        )
    ok(s.call("recover", isolated=True, present=True))
    assert ok(s.client.get(USB + "trace", params=s.stamp())) == []
    assert s.state()["usb"]["incident"] is None
    assert s.job(key)["metadata"]["incident"] == info


def test_homing_alarm_never_claims_a_job_line(station):
    s = station
    s.open()
    s.peer.overrides["$H"] = ["ALARM:8"]
    ok(s.execute(s.confirm("home")))
    state = s.until("alarm")
    incident = state["usb"]["incident"]
    assert (incident["kind"], incident["number"], incident["phase"]) == ("alarm", 8, "homing")
    assert incident["line"] is None and not incident["sent"] and not incident["executed"]
    assert state["usb"]["uncertain"]
    assert state["position"] is None and "$X" not in s.peer.events


def test_alarm_before_identity_keeps_the_number_without_claiming_a_dialect(station):
    s = station
    s.peer.overrides["$I"] = ["ALARM:2"]
    ok(s.call("open", present=True, isolated=True))
    current = s.until("alarm")
    info = current["usb"]["incident"]
    assert info["line"] is None and info["kind"] == "alarm"
    assert info["dialect"] == "unknown" and info["number"] == 2
    assert s.peer.events == ["?", "$I"]


def test_operator_trace_uses_normalized_commands_without_feedback_or_polling(station):
    s = station
    s.ready()
    key = s.queue(RAW_JOB.replace(b"OLP-LAYER 1 A", b"PRIVATE-X"))
    s.run(key)
    s.until("idle")
    before = [v for v in s.peer.events if v != "?"]
    original = s.stamp()
    result = s.client.get(USB + "trace", params=original)
    log = ok(result)
    assert 8 < len(log) <= 96 and "PRIVATE-X" not in result.text
    assert [v for v in s.peer.events if v != "?"] == before
    assert "$I" in [entry["command"] for entry in log]
    (move,) = [r for r in log if r["command"] == POWERED]
    assert move["line"] == 6 and move["reply"] == "ok"
    assert 0 <= move["durationUs"] < 3_000_000
    assert all(r["reply"] in ("Idle", "Run", "ok") for r in log)
    assert "[VER:" not in result.text
    assert s.client.get(USB + "trace", params=dict(original, instance="f" * 32)).status_code == 409
    ok(s.call("close"))
    s.until("disconnected")
    assert s.client.get(USB + "trace", params=original).status_code == 409
    assert ok(s.client.get(USB + "trace", params=s.stamp())) == []


def test_ack_then_external_alarm_preserves_acceptance_without_execution(station):
    s = station
    s.ready()
    s.peer.skip = POWERED
    key = s.queue()
    s.run(key)
    wait(lambda: s.peer.pending)
    s.peer.send("ok", "ALARM:1")
    info = s.until("alarm")["usb"]["incident"]
    assert info["number"] == 1 and info["line"] == 6
    assert (info["sent"], info["accepted"], info["executed"]) == (5, 5, 0)
    assert s.job(key)["state"] == "failed"
    assert "G1X7Y10F600S300" not in s.peer.events


def test_file_corruption_after_key_never_reaches_usb(station, tmp_path):
    s = station
    s.ready()
    key = s.queue()
    approval = s.preflight(key)
    token = s.confirm("start", job=key, approval=approval)
    (tmp_path / "blobs" / s.job(key)["hash"]).write_bytes(RAW_JOB.replace(b"S300", b"S305"))
    result = s.start(key, approval, token)
    assert result.status_code == 400 and result.json()["code"] == "integrity"
    assert s.job(key)["state"] == "queued" and s.state()["state"] == "idle"
    assert "G21G90G17G94G54" not in s.peer.events
    assert s.start(key, approval, token).status_code == 409


def test_preflight_validates_the_whole_program_only_once_before_local_confirmation(
    station, monkeypatch
):
    from openlaserpi.jobs import scheduler
    from openlaserpi.machine.operations import Operation

    s = station
    s.ready()
    observations = []
    check = scheduler.physical_check
    blocks = Operation.blocks

    def monitor(*args):
        program, report = check(*args)
        observations.append(("checked", program.count))
        return program, report

    def observe(op, pulse):
        observations.append(("stream", op.count))
        assert op.program and op.program.checksum == op.checksum
        yield from blocks(op, pulse)

    monkeypatch.setattr(scheduler, "physical_check", monitor)
    monkeypatch.setattr(Operation, "blocks", observe)
    key = s.queue()
    approval = s.preflight(key)
    assert observations == [("checked", 16)]
    assert not s.state()["usb"]["confirmed"] and not s.state()["usb"]["request"]
    token = s.confirm("start", job=key, approval=approval)
    assert observations == [("checked", 16)] and "M4S0" not in s.peer.events
    ok(s.start(key, approval, token))
    s.until("idle")
    assert s.job(key)["executed"] == 16
    assert observations == [("checked", 16), ("stream", 16)]


def test_invalid_tail_prevents_any_local_request_or_controller_output(station):
    s = station
    s.ready()
    key = s.queue(RAW_JOB + b"\nG1 X4 Y2 S200\n")
    result = s.client.post(f"/api/jobs/{key}/preflight")
    assert result.status_code == 400 and result.json()["code"] == "afterEnd"
    assert not s.state()["usb"]["request"]
    assert s.call("plan", action="start", job=key, approval="a" * 43).status_code == 409
    assert "G21G90G17G94G54" not in s.peer.events
    assert s.job(key)["state"] == "queued"


def test_replacing_local_request_during_camera_capture_invalidates_start(station):
    s = station
    s.ready()
    key = s.queue()
    approval = s.preflight(key)
    token = s.confirm("start", job=key, approval=approval)
    svc = s.client.app.state.service

    async def cancel(_key):
        assert _key == key
        svc.machine.usb.clear()

    svc.jobs.before_start = cancel
    response = s.start(key, approval, token)
    assert response.status_code == 409 and response.json()["code"] == "usbReviewExpired"
    assert "G21G90G17G94G54" not in s.peer.events
    assert s.job(key)["state"] == "queued"


def test_nested_cut_review_matches_every_command_on_private_serial_link(station):
    s = station
    project = studio_program(s.ready())
    layer = project["layers"][0]
    layer.update(process="cut", insideFirst=True)
    layer["cut"].update(passes=2, power=7)
    project["objects"].append(
        dict(project["objects"][0], id="opening", name="Hole", width=2, height=1, x=6, y=7)
    )
    report = ok(s.client.post("/api/studio/preview", json=project))
    assert [(entry["object"], entry["depth"]) for entry in report["cutSequence"]] == [
        ("opening", 1),
        ("o", 0),
    ]
    body = {"project": project, "review": report["review"]}
    layer.update(insideFirst=False)
    assert s.client.post("/api/studio/generate", json=body).status_code == 409
    layer.update(insideFirst=True)
    result = ok(s.client.post("/api/studio/generate", json=body))
    asset = result["file"]["id"]
    key = ok(s.client.post("/api/jobs", json={"file": asset}))["id"]
    data = s.client.get(f"/api/files/{asset}/download").text
    expected = [
        line.replace(" ", "") for line in data.splitlines() if line and not line.startswith(";")
    ]
    assert len(expected) == report["total"]
    before = len(s.peer.events)
    s.run(key)
    s.until("idle")
    assert s.job(key)["state"] == "completed"
    wire = [event for event in s.peer.events[before:] if event != "?"]
    assert wire[:5] == ["$I", "$N", "$$", "$G", "$#"]
    assert wire[-4:] == ["M5S0", "G4 P0.01", "$G", "$#"]
    # Optional synchronization can only follow an emission-off boundary.
    for index, line in enumerate(wire[5:-4], 5):
        if line == "G4 P0.01":
            assert wire[index - 1] == "M5S0"
    commands = [event for event in wire[5:-4] if event != "G4 P0.01"]
    assert commands == expected
    for target, step in zip(("G0X6Y7S0", "G0X5Y6S0"), report["cutSequence"], strict=True):
        moves = commands[step["first"] - 1 : step["last"]]
        assert [x for x in moves if x.startswith("G0")] == [target, target]
        assert len([x for x in moves if x.startswith("G1") and x.endswith("F400S70")]) == 8


@pytest.mark.parametrize(
    ("command", "payload", "stage", "kind", "answered"),
    [
        ("?", "<Idle,MPos:1,2,3>", "status", "comma", []),
        ("?", "<Idle|MPos:1,2|FS:0,0>", "status", "status", []),
        ("$I", "USER-PRIVATE-IDENTITY", "identity", "text", ["status"]),
        ("$N", "$N0=USER-PRIVATE-BLOCK", "startup", "setting", ["status", "identity"]),
        (
            "$$",
            "$30=USER-PRIVATE-SETTING",
            "settings",
            "setting",
            ["status", "identity", "startup"],
        ),
    ],
)
def test_open_readback_marks_only_the_interrupted_query(
    station, command, payload, stage, kind, answered
):
    s = station
    s.peer.overrides[command] = [payload, "ok"] if command == "$N" else [payload]
    ok(s.call("open", present=True, isolated=True))
    wait(lambda: s.state()["fault"])
    state = s.state()
    assert state["usb"]["uncertain"] and not state["connected"] and state["position"] is None
    summary = state["usb"]["readback"]
    assert summary["stage"] == stage and summary["kind"] == kind
    assert (
        summary["baud"] == PROFILE.baud
        and summary["lines"] >= 1
        and summary["bytes"] >= len(payload)
    )
    assert summary.get("answered", []) == answered
    assert set(summary) <= {"stage", "kind", "bytes", "lines", "baud", "field", "answered"}
    assert "USER-PRIVATE" not in s.client.get("/api/status").text
    assert command == s.peer.events[-1] and set(s.peer.events) <= {"?", "$I", "$N", "$$"}
    assert s.call("open", present=True, isolated=True).status_code == 409
    ok(s.call("recover", present=True, isolated=True))
    assert s.state()["usb"]["readback"] is None and not s.state()["connected"]


def test_open_readback_is_private_to_operator_sessions(station):
    s = station
    secret = ok(s.client.post("/api/tokens", json={"name": "Test", "scope": "operate"}))["token"]
    s.peer.overrides["?"] = ["<Idle,MPos:1,2,3>"]
    ok(s.call("open", present=True, isolated=True))
    wait(lambda: s.state()["fault"])
    assert s.state()["usb"]["readback"]["kind"] == "comma"
    result = ok(s.client.get("/api/status", headers={"authorization": "Bearer " + secret}))
    assert result["machine"]["usb"]["readback"] is None
    app = s.client.app.state.service
    assert s.client.portal.call(app.snapshot)["machine"]["usb"]["readback"] is None
    accounts = {
        role: dict(name=role + "View", password=secrets.token_urlsafe(15))
        for role in ["operator", "monitor"]
    }
    for role, account in accounts.items():
        ok(s.client.post("/api/users", json={**account, "role": role}))
    for role, account in accounts.items():
        ok(s.client.post("/api/login", json=account))
        assert bool(s.state()["usb"]["readback"]) is (role == "operator")


def test_second_identification_failure_precedes_motion_and_preserves_stop_order(station):
    s = station
    s.ready()
    assert s.state()["usb"]["readback"] is None
    s.peer.overrides["$I"] = ["PRIVATE-MESSAGE"]
    ok(s.execute(s.confirm("jog", axis="X", delta=3)))
    wait(lambda: s.state()["fault"])
    summary = s.state()["usb"]["readback"]
    assert summary["stage"] == "identity" and summary["answered"] == ["status"]
    assert summary["kind"] == "text" and summary["bytes"] == len("PRIVATE-MESSAGE\r\n")
    assert s.peer.events[-3:] == ["$I", "!", "\x18"]
    assert "PRIVATE-MESSAGE" not in s.client.get("/api/status").text


def test_profile_conflicts_are_specific_private_read_only_and_clear_on_recovery(station):
    s = station
    s.peer.settings.update({30: 255, 130: 80, 110: 7000})
    ok(s.call("open", present=True, isolated=True))
    wait(lambda: s.state()["fault"])
    state = s.state()
    assert state["fault"] == "usbSettings"
    assert state["usb"]["settingIssues"] == {
        "profileScale": [30],
        "profileWidth": [130],
        "profileFeed": [110, 111],
    }
    assert set(s.peer.events) <= {"?", "$I", "$N", "$$", "$G", "$#"}
    assert not state["connected"] and state["usb"]["readback"] is None
    app = s.client.app.state.service
    assert s.client.portal.call(app.snapshot)["machine"]["usb"]["settingIssues"] is None
    ok(s.call("recover", present=True, isolated=True))
    assert s.state()["usb"]["settingIssues"] is None
