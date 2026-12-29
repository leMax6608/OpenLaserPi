"""Read-only diagnostic exercises. All bytes originate from a private fixture."""

import json
from contextlib import nullcontext
from dataclasses import asdict

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import Config, Problem
from openlaserpi.main import create_app
from openlaserpi.safety import enrollment
from openlaserpi.transport import serial
from openlaserpi.transport.grbl_channel import Channel
from openlaserpi.transport.readback import Readback, classify
from usb_lab import PORT, PROFILE

VERSION = b"[MSG:Grbl_ESP32 Ver 1.1h Date 20220925]\r\n"
SDK = b"[MSG:Compiled with ESP32 SDK:v4.4.2-rc1]\r\n"
NAME = b"[MSG:Using machine:SculpFun]\r\n"
BANNER = b"Grbl 1.1h ['$' for help]\r\n"
STATUS = b"<Idle|MPos:4,3,0|FS:0,0|WCO:0,0,0>\r\n"


class Wire:
    def __init__(self, greeting=b"", reply=STATUS):
        self.data = greeting
        self.responses = {b"?": reply}
        self.sent = []
        self.closed = False
        self.port = None
        self.dtr = self.rts = True

    @property
    def in_waiting(self):
        return min(7, len(self.data))

    def open(self):
        assert self.port == PROFILE.port
        assert not self.rts and not self.dtr

    def write(self, payload):
        assert not self.closed
        self.data += self.responses[payload]
        self.sent.append(payload)
        return len(payload)

    def readline(self, limit):
        index = self.data.find(b"\n")
        return self.read(min(limit, self.in_waiting, index + 1 if index >= 0 else limit))

    def read(self, n):
        out, self.data = self.data[:n], self.data[n:]
        return out

    def close(self):
        self.closed = True


@pytest.mark.parametrize("machine", [b"", NAME])
def test_documented_info_precedes_only_status_test(machine):
    prefix = VERSION + SDK + machine + b"\r\n" + BANNER
    link = Wire(prefix)
    wire = Channel(link, lambda: None, lambda _: None)
    assert wire.read_only_status(0.04) == "Idle"
    assert link.sent == [b"?"]
    # The same informational build has no automatic enrollment or motion path.
    regular = Wire(prefix)
    with pytest.raises(Problem, match="badFrame"):
        Channel(regular, lambda: None, lambda _: None).identify(settle=0.04)
    assert regular.sent == []


@pytest.mark.parametrize(
    ("prefix", "reason"),
    [
        (VERSION + BANNER, "badFrame"),
        (VERSION + SDK, "badFrame"),
        (VERSION + SDK + NAME + b"Grbl 1.1f\n", "badFrame"),
        (SDK + VERSION + BANNER, "badFrame"),
        (VERSION + SDK + SDK + BANNER, "badFrame"),
        (VERSION + b"[MSG:Compiled with ESP32 SDK:1]\r\n" + BANNER, "badFrame"),
        (VERSION + b"ALARM:2\n" + BANNER, "alarm"),
        (VERSION + SDK + b"error:9\n", "controllerError"),
        (VERSION + SDK + BANNER + BANNER, "reset"),
        (BANNER + VERSION + SDK, "badFrame"),
        (VERSION + SDK + NAME + b"[MSG:Other]\n" + BANNER, "badFrame"),
        (VERSION + SDK + b"[MSG:Using machine:a?b]\n" + BANNER, "badFrame"),
        (b"\n" * 24 + VERSION + SDK + BANNER, "badFrame"),
    ],
)
def test_incomplete_or_unexpected_opening_never_writes(prefix, reason):
    link = Wire(prefix)
    with pytest.raises(Problem, match=reason):
        Channel(link, lambda: None, lambda _: None).read_only_status(0.05)
    assert not link.sent


@pytest.mark.parametrize(
    ("raw", "kind"),
    [
        (b"\r\n", "blank"),
        (b"\x00secret\n", "binary"),
        (b"secret\xff\x9f\n", "binary"),
        (b"secret\rsecret\r\n", "delimiter"),
        (b"secret" * 100 + b"\n", "oversize"),
        (b"<Idle,MPos:secret>\r\n", "comma"),
        (b"<Idle|MPos:secret>\n", "status"),
        (BANNER, "banner"),
        (VERSION, "espBoot"),
        (b"[MSG:secret]\n", "message"),
        (b"$N0=secret\n", "setting"),
        (b"error:12\n", "response"),
        (b"secret\n", "text"),
    ],
)
def test_allowlisted_record_never_keeps_input(raw, kind):
    record = Readback(115200)
    record.received(raw)
    record.complete(raw)
    assert classify(raw) == record.kind == kind
    assert "secret" not in repr(asdict(record))
    assert record.lines == 1
    assert record.size == len(raw)
    record.begin(b"$I\n")
    assert record.stage == "identity"
    assert record.lines == record.size == 0
    assert record.kind == "silent"
    assert record.issue(Problem("timeout")).context["usb"]["kind"] == "silent"


@pytest.mark.parametrize(("payload", "kind"), [(b"sec", "partial"), (b"x" * 512, "oversize")])
def test_incomplete_read_classification(payload, kind):
    record = Readback(115200)
    record.received(payload)
    assert record.issue(Problem("timeout")).context["usb"]["kind"] == kind


def fast_open(monkeypatch):
    original = Channel._boot
    monkeypatch.setattr(Channel, "_boot", lambda self, settle, **kw: original(self, 0.02, **kw))


def test_survey_diagnosis_keeps_phase_and_closes_without_followup(monkeypatch):
    link = Wire()
    link.responses[b"$I\n"] = b"secret:password\n"
    fast_open(monkeypatch)
    monkeypatch.setattr(enrollment.commission, "lease", nullcontext)
    monkeypatch.setattr(enrollment, "attach", lambda *args: link)
    monkeypatch.setattr(enrollment, "ports", lambda: [PORT])
    with pytest.raises(Problem, match="usbBuildReply") as failed:
        enrollment.measure(PROFILE, PORT)
    assert failed.value.context["usb"] == {
        "stage": "identity",
        "kind": "text",
        "bytes": 16,
        "lines": 1,
        "baud": 115200,
    }
    assert link.sent == [b"?", b"$I\n"]
    assert link.closed


@pytest.fixture
def diagnostic_client(tmp_path, setup_data, monkeypatch):
    server = create_app(Config(tmp_path, tmp_path / "web", serial_enabled=True))
    fast_open(monkeypatch)
    monkeypatch.setattr("openlaserpi.api.machine.ports", lambda: [PORT])
    monkeypatch.setattr(serial, "ports", lambda: [PORT])
    with TestClient(server, headers={"x-openlaserpi": "1"}) as client:
        assert client.post("/api/setup", json=setup_data).status_code == 200
        profile = client.post("/api/profiles", json=PROFILE.model_dump()).json()
        selected = client.post("/api/profiles/" + profile["id"] + "/select").json()
        epoch = selected["machine"]["epoch"]
        ticket = client.get(f"/api/machine/ports?epoch={epoch}").json()["ticket"]
        assert ticket
        yield client, dict(isolated=True, ticket=ticket)
        machine = client.get("/api/status").json()["machine"]
        assert machine["state"] == "disconnected" and not machine["connected"]


def test_status_button_cannot_begin_observation_or_reuse_ticket(diagnostic_client, monkeypatch):
    client, body = diagnostic_client
    link = Wire(VERSION + SDK + BANNER)
    monkeypatch.setattr(serial.serial, "Serial", lambda **kw: link)
    body["statusOnly"] = True

    def post(**extra):
        return client.post("/api/machine/inspect", json=body | extra)

    assert post(isolated=False).status_code == 403
    assert post(watch=True).json()["code"] == "capability"
    assert not link.sent
    assert post().json() == {"state": "Idle"}
    assert link.sent == [b"?"] and link.closed
    assert post().json()["code"] == "serialReview"


@pytest.mark.parametrize(
    ("payload", "kind"),
    [
        (b"<Idle,MPos:secret>\r\n", "comma"),
        (b"\x90secret\n", "binary"),
        (b"secret", "partial"),
        (b"[MSG:secret]\r\n", "message"),
    ],
)
def test_inspection_redacts_raw_port_and_device_data(diagnostic_client, monkeypatch, payload, kind):
    client, body = diagnostic_client
    link = Wire(reply=payload)
    monkeypatch.setattr(serial.serial, "Serial", lambda **kw: link)
    response = client.post("/api/machine/inspect", json=body)
    detail = response.json()
    assert detail["code"] == "badFrame"
    assert detail["usb"] == {
        "stage": "status",
        "kind": kind,
        "bytes": len(payload),
        "lines": int(payload.endswith(b"\n")),
        "baud": 115200,
    }
    for value in ("secret", "/dev/", PORT["serial"], PORT["usb"]):
        assert value not in json.dumps(detail)
    assert link.closed and link.sent == [b"?"]
