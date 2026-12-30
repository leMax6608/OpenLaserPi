"""Read-only session tests using synthetic replies and a private pseudo-terminal."""

import os
import select
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from openlaserpi.controllers.fluidnc import FluidNC
from openlaserpi.controllers.grbl import Grbl
from openlaserpi.controllers.grblhal import GrblHAL
from openlaserpi.core import Config, Problem
from openlaserpi.main import create_app
from openlaserpi.transport import observation
from openlaserpi.transport.observation import Observation
from openlaserpi.transport.serial import inspect

STATUS = b"<Idle|MPos:4.000,5,0|WCO:1,2,0|FS:0,0|Other:private>\r\n"
ID = b"[VER:1.1h.20190825:private]\r\n[OPT:V,15,128]\r\nok\r\n"
SETTINGS = b"$30=1000\n$13=0\n$31=0\n$32=1\nok\n"
MODES = b"[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0]\nok\n"
HANDSHAKE = [STATUS, ID, SETTINGS, MODES]
REQUESTS = [b"?", b"$I\n", b"$$\n", b"$G\n"]


class Script:
    def __init__(self, *responses):
        self.data = deque(b"".join(responses).splitlines(keepends=True))
        self.tx = []

    def write(self, message):
        self.tx.append(message)
        return len(message)

    def readline(self, size):
        return self.data.popleft()[:size] if self.data else b""

    def close(self):
        pass


@pytest.mark.parametrize(
    "reply,code",
    [
        (STATUS.replace(b"4.000", b"4.001"), "positionChange"),
        (STATUS.replace(b"WCO:1", b"WCO:2"), "positionChange"),
        (b"<Idle|MPos:4,5,0|Pn:D|FS:0,0>\n", "unsafeState"),
        (b"<Idle|MPos:4,5,0|FS:0,2>\n", "unsafeState"),
        (b"<Idle|MPos:4,5,0|A:F|FS:0,0>\n", "unsafeState"),
        (b"<Idle|MPos:4,5,0>\n", "reportIncomplete"),
        (b"<Run|MPos:4,5,0|FS:0,0>\n", "unsafeState"),
        (b"ALARM:5\n", "alarm"),
        (b"error:12\n", "controllerError"),
        (b"Grbl 1.1h [startup]\n", "reset"),
        (b"[MSG:'$H'|'$X' to unlock]\r\n", "alarm"),
        (b"[MSG:Check Limits]\r\n", "alarm"),
        (b"[MSG:Check Door]\r\n", "door"),
        (b"[MSG:Sleeping]\r\n", "unsafeState"),
        (b"ok\n", "badFrame"),
        (b"<Idle|", "badFrame"),
        (b"", "timeout"),
    ],
)
def test_one_query_then_stop(reply, code, monkeypatch):
    monkeypatch.setattr(observation, "INTERVAL", 0.001)
    port = Script(*HANDSHAKE, reply)
    obs = Observation()
    with pytest.raises(Problem, match=code):
        inspect(port, Grbl(), observe=obs)
    assert port.tx == REQUESTS + [b"?"]
    assert obs.snapshot()["samples"] == 1
    assert "private" not in repr(obs.snapshot())


@pytest.mark.parametrize(
    ("which", "value", "code"),
    [
        (0, b"<Idle|MPos:4,5,0>\n", "reportIncomplete"),
        (1, b"[VER:1.1h.20190825:]\n[VER:1.1h.20190825:]\nok\n", "badFrame"),
        (1, b"[VER:1.1h.20190825:]\n$30=100\nok\n", "badFrame"),
        (1, b"[MSG:custom firmware]\nok\n", "badFrame"),
        (1, b"[VER:1.1h.20190825:]\n[FIRMWARE:grblHAL]\nok\n", "firmware"),
        (1, STATUS.replace(b"4.000", b"4.1") + ID, "positionChange"),
        (2, b"$13=2\nok\n", "reportIncomplete"),
        (2, b"$13=1\n$13=0\nok\n", "badFrame"),
        (3, b"[GC:G0 M9 M3]\nok\n", "reportIncomplete"),
        (3, b"[GC:G0 M5 M8 M9]\nok\n", "reportIncomplete"),
        (3, b"ok\n", "reportIncomplete"),
    ],
)
def test_ambiguous_handshake_never_starts_monitoring(which, value, code):
    responses = HANDSHAKE.copy()
    responses[which] = value
    port = Script(*responses)
    with pytest.raises(Problem, match=code):
        inspect(port, Grbl(), observe=Observation())
    assert port.tx == REQUESTS[: len(port.tx)]


def test_snapshot_discards_unused_fields_and_settings_and_cannot_reconfigure():
    port = Script(*HANDSHAKE)
    report = inspect(port, Grbl())
    assert report["identity"][1] == "[VER:1.1h.20190825]"
    assert "private" not in repr(report)
    assert report["status"]["work"] == (3, 3, 0)
    assert port.tx == REQUESTS


@pytest.mark.parametrize("adapter", [GrblHAL(), FluidNC()])
def test_extra_queries_are_only_for_grbl(adapter):
    port = Script()
    with pytest.raises(Problem, match="capability"):
        inspect(port, adapter, observe=Observation())
    assert not port.tx


def test_expiration_stale_and_cancel():
    status = Grbl().parse(STATUS).value
    watch = Observation()
    watch.sample(status, "in", taken=time.monotonic() - 2.1)
    assert not watch.snapshot()["status"]
    port = Script()
    record = {"units": "in"}
    watch.follow(port, Grbl(), record, time.monotonic() - 30)
    assert not port.tx and record == {"units": "in", "samples": 1, "stopped": False}
    watch.sample(status, "in")
    assert watch.snapshot()["status"]["state"] == "Idle"
    watch.stop.set()
    watch.follow(port, Grbl(), record, time.monotonic())
    assert not port.tx and record["stopped"] and not watch.snapshot()["status"]


@pytest.mark.skipif(os.name != "posix", reason="POSIX pseudo-terminal")
@pytest.mark.parametrize("end", ["stop", "logout", "disconnect", "alarm"])
def test_opt_in_pty_owns_and_closes_port(tmp_path, setup_data, monkeypatch, end):
    import pty

    master, slave = pty.openpty()
    path = os.ttyname(slave)
    device = {"path": path, "device": path, "serial": "TEST"}
    monkeypatch.setattr("openlaserpi.api.machine.ports", lambda: [device])
    monkeypatch.setattr("openlaserpi.transport.serial.ports", lambda: [device])
    outgoing = []
    observed = threading.Event()
    lost = threading.Event()
    closed = threading.Event()

    def controller():
        try:
            while not closed.is_set():
                ready, _, _ = select.select([master], [], [], 0.1)
                if not ready:
                    continue
                cmd = os.read(master, 128)
                outgoing.append((cmd, time.monotonic()))
                n = len(outgoing)
                if n <= 4:
                    os.write(master, HANDSHAKE[n - 1])
                elif n == 5:
                    if end == "disconnect":
                        os.close(master)
                        lost.set()
                        return
                    os.write(master, b"ALARM:1\r\n" if end == "alarm" else STATUS)
                    observed.set()
        finally:
            observed.set()

    thread = threading.Thread(target=controller, daemon=True)
    thread.start()
    try:
        app = create_app(Config(tmp_path, tmp_path / "web", serial_enabled=True))
        with (
            TestClient(app, headers={"x-openlaserpi": "1"}) as client,
            ThreadPoolExecutor(max_workers=1) as pool,
        ):
            assert client.post("/api/setup", json=setup_data).is_success
            from openlaserpi.configuration.profiles import builtin_profiles

            base = builtin_profiles()["grbl"].model_dump()
            profile = client.post(
                "/api/profiles", json={**base, "port": path, "name": "Loopback"}
            ).json()
            state = client.post("/api/profiles/" + profile["id"] + "/select").json()
            epoch = state["machine"]["epoch"]
            ticket = client.get("/api/machine/ports?epoch=" + str(epoch)).json()["ticket"]
            assert ticket and not outgoing
            body = {"ticket": ticket, "watch": True, "isolated": True}
            request = pool.submit(client.post, "/api/machine/inspect", json=body)
            assert observed.wait(8)
            if end in ("stop", "logout"):
                expires = time.monotonic() + 3
                while time.monotonic() < expires:
                    machine = client.get("/api/status").json()["machine"]
                    active = machine["observation"]
                    if active and active["samples"] >= 2:
                        break
                    time.sleep(0.01)
                assert active["samples"] == 2
                assert machine["state"] == "disconnected" and not machine["connected"]
                assert not machine["position"] and active["status"]["machine"] == [4, 5, 0]
                assert "private" not in repr(active)
                assert client.post("/api/profiles/simulator/select").status_code == 409
                assert client.post("/api/machine/inspect", json=body).status_code == 409
                if end == "stop":
                    assert client.delete("/api/machine/observation/stale").status_code == 409
                    assert client.delete("/api/machine/observation/" + active["id"]).is_success
                else:
                    assert client.post("/api/logout").is_success
            response = request.result(timeout=5)
            if end == "stop":
                assert response.is_success and response.json()["stopped"]
                assert response.json()["samples"] == 2 and "private" not in response.text
                assert not client.get("/api/status").json()["machine"]["observation"]
                assert client.post("/api/machine/inspect", json=body).status_code == 409
            else:
                assert (
                    response.json()["code"]
                    == {"logout": "unauthorized", "disconnect": "linkLost", "alarm": "alarm"}[end]
                )
            assert [cmd for cmd, _ in outgoing] == REQUESTS + [b"?"]
            assert outgoing[4][1] - outgoing[3][1] >= 0.97
            assert not app.state.service.machine.wire
        assert not app.state.service.machine.diagnostics.busy
    finally:
        closed.set()
        thread.join(timeout=1)
        if not lost.is_set():
            os.close(master)
        os.close(slave)


def test_follow_assembles_partial_status_and_split_alarm(monkeypatch):
    from openlaserpi.transport.readback import Readback

    monkeypatch.setattr(observation, "INTERVAL", 0.001)
    port = Script(*HANDSHAKE)
    port.data.extend([STATUS[:6], b"", STATUS[6:-1], b"\n", b"ALA", b"RM:5\r\n"])
    obs = Observation()
    report = Readback(115200)
    with pytest.raises(Problem, match="alarm"):
        inspect(port, Grbl(), observe=obs, readback=report)
    assert port.tx == REQUESTS + [b"?", b"?"]
    assert obs.snapshot()["samples"] == 2
    assert report.reply == ("alarm", 5)
    assert report.pending == 0


def test_stop_during_read_does_not_publish_another_sample(monkeypatch):
    monkeypatch.setattr(observation, "INTERVAL", 0.001)
    obs = Observation()

    class Cancel(Script):
        def readline(self, size):
            if len(self.tx) > len(REQUESTS):
                obs.stop.set()
            return super().readline(size)

    port = Cancel(*HANDSHAKE, STATUS)
    result = inspect(port, Grbl(), observe=obs)
    assert result["stopped"] and result["samples"] == 1
    assert obs.snapshot()["status"] is None

    obs = Observation()
    with pytest.raises(Problem, match="alarm"):
        inspect(Cancel(*HANDSHAKE, b"ALARM:5\n"), Grbl(), observe=obs)
