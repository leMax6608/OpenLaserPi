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
from openlaserpi.transport.readback import Readback, StatusShape, classify, status_reply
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
    label, shape = wire.read_only_status(0.04)
    assert label == "Idle"
    assert shape == StatusShape("esp32", "MPos", "FS", True, False, False, False)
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
        "answered": ["status"],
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
    assert post().json() == {
        "state": "Idle",
        "shape": {
            "greeting": "esp32",
            "position": "MPos",
            "rates": "FS",
            "offset": True,
            "activity": False,
            "inputs": False,
            "locked": False,
        },
    }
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


@pytest.mark.parametrize(
    ("payload", "shape"),
    [
        (b"<Idle|WPos:0,1,2|F:0>", StatusShape("none", "WPos", "F", False, False, False, False)),
        (
            b"<Idle|MPos:42,18,0|Pn:XYZ|WCO:2,3,0>",
            StatusShape("none", "MPos", "none", True, False, True, False),
        ),
        (
            b"<Idle|MPos:42,18,0|FS:0,400>",
            StatusShape("none", "MPos", "FS", False, True, False, False),
        ),
        (
            b"<Idle|MPos:42,18,0|FS:50,0>",
            StatusShape("none", "MPos", "FS", False, True, False, False),
        ),
        (
            b"<Idle|MPos:42,18,0|FS:0,0|A:S>",
            StatusShape("none", "MPos", "FS", False, True, False, False),
        ),
        (
            b"<Idle|MPos:42,18,0|FS:0,0|A:|Custom:secret>",
            StatusShape("none", "MPos", "FS", False, False, False, False),
        ),
    ],
)
def test_one_query_exposes_only_field_presence_and_warns_about_activity(payload, shape):
    wire = Wire(reply=payload + b"\r\n")
    state, result = Channel(wire, lambda: None, lambda _: None).read_only_status(0)
    assert state == "Idle" and result == shape
    public = status_reply({"state": state, "shape": result, "other": "secret"})
    assert public == {"state": "Idle", "shape": asdict(shape)}
    assert "secret" not in json.dumps(public)
    assert wire.sent == [b"?"]


def test_survey_status_marks_lock_and_does_not_read_identity_or_keep_device_text(monkeypatch):
    link = Wire(BANNER + b"[MSG:'$H'|'$X' to unlock]\r\n", reply=b"<Alarm|MPos:0,0,0|FS:0,0>\r\n")
    fast_open(monkeypatch)
    monkeypatch.setattr(enrollment.commission, "lease", nullcontext)
    monkeypatch.setattr(enrollment, "attach", lambda *args: link)
    monkeypatch.setattr(enrollment, "ports", lambda: [PORT])
    result = enrollment.measure(PROFILE, PORT, status_only=True)
    assert status_reply(result) == {
        "state": "Alarm",
        "shape": asdict(StatusShape("grbl", "MPos", "FS", False, False, False, True)),
    }
    assert link.sent == [b"?"] and link.closed
    assert status_reply({"state": "Alarm", "shape": {"greeting": "omitted"}}) == {"state": "Alarm"}
    with pytest.raises(Problem, match="badFrame"):
        status_reply({"state": "unsupported"})


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        (b"<secret|MPos:1,2,3>", "state"),
        (b"<Idle:secret|MPos:1,2,3>", "state"),
        (b"<Idle|MPos:1,2,3|MPos:secret>", "field"),
        (b"<Idle|secret|MPos:1,2,3>", "field"),
        (b"<Idle|MPos:1,2,3|WPos:secret>", "position"),
        (b"<Idle|Extra:secret>", "position"),
        (b"<Idle|MPos:1,2>", "axes"),
        (b"<Idle|WPos:1,2,3,4>", "axes"),
        (b"<Idle|MPos:1,secret,3>", "coordinates"),
        (b"<Idle|WPos:1,2,3|WCO:1,2>", "offset"),
        (b"<Idle|WPos:1,2,3|WCO:1,2,secret>", "offset"),
        (b"<Idle|MPos:1,2,3|FS:0>", "rates"),
        (b"<Idle|MPos:1,2,3|FS:0,secret>", "rates"),
        (b"<Idle|MPos:1,2,3|F:0|FS:0,0>", "rates"),
    ],
)
def test_invalid_status_exposes_category_only_without_a_second_query(
    diagnostic_client, monkeypatch, payload, field
):
    client, body = diagnostic_client
    link = Wire(reply=payload + b"\r\n")
    monkeypatch.setattr(serial.serial, "Serial", lambda **kw: link)
    response = client.post("/api/machine/inspect", json=body)
    assert response.json() == {
        "code": "badFrame",
        "usb": dict(
            field=field, baud=115200, stage="status", kind="status", lines=1, bytes=len(payload) + 2
        ),
    }
    assert link.sent == [b"?"] and link.closed
    assert client.post("/api/machine/inspect", json=body).json()["code"] == "serialReview"


@pytest.mark.parametrize(
    ("payload", "field", "code"),
    [
        (b"<Idle|WPos:1,2,3|FS:0,0>\n", "machine", "reportIncomplete"),
        (b"<Idle|MPos:1,2,3|F:0>\n", "output", "reportIncomplete"),
        (b"<Idle|MPos:1,2,3|FS:0,0|Mystery:secret>\n", "extension", "usbFirstStatus"),
    ],
)
def test_status_only_and_qualification_have_separate_requirements(
    monkeypatch, payload, field, code
):
    fast_open(monkeypatch)
    monkeypatch.setattr(enrollment.commission, "lease", nullcontext)
    monkeypatch.setattr(enrollment, "ports", lambda: [PORT])
    link = Wire(reply=payload)
    monkeypatch.setattr(enrollment, "attach", lambda *args: link)
    summary = status_reply(enrollment.measure(PROFILE, PORT, status_only=True))
    assert summary["state"] == "Idle" and "secret" not in repr(summary)
    assert link.closed and link.sent == [b"?"]
    link = Wire(reply=payload)
    with pytest.raises(Problem) as ex:
        enrollment.measure(PROFILE, PORT)
    assert ex.value.code == code
    assert ex.value.context["usb"]["field"] == field
    assert "secret" not in repr(ex.value.context)
    assert link.closed and link.sent == [b"?"]


def test_partial_results_never_export_identity_or_issue_an_extra_command(
    diagnostic_client, monkeypatch
):
    client, body = diagnostic_client
    link = Wire()
    link.responses.update(
        {
            b"$I\n": b"[VER:1.1h.20190825:private-build]\r\n[OPT:V,15,128]\r\nok\n",
            b"$$\n": b"$13=0\n$30=secret\n",
        }
    )
    monkeypatch.setattr(serial.serial, "Serial", lambda **kw: link)
    report = client.post("/api/machine/inspect", json=body).json()
    assert report["code"] == "badFrame"
    assert report["usb"] == dict(
        stage="settings",
        answered=["status", "identity"],
        kind="setting",
        baud=115200,
        lines=2,
        bytes=len(link.responses[b"$$\n"]),
    )
    assert link.sent == [b"?", b"$I\n", b"$$\n"]
    assert link.closed


@pytest.mark.parametrize(
    ("payload", "cause", "kind", "number"),
    [
        (b"ALARM:2\r\n", "alarm", "alarm", 2),
        (b"error:9\n", "controllerError", "error", 9),
        (b"error:65535\r\n", "controllerError", "error", 65535),
    ],
)
def test_diagnostics_present_a_numeric_reply_without_guessing_a_dialect(
    diagnostic_client, monkeypatch, payload, cause, kind, number
):
    client, body = diagnostic_client
    link = Wire(reply=payload)
    monkeypatch.setattr(serial.serial, "Serial", lambda **kw: link)
    response = client.post("/api/machine/inspect", json=body)
    detail = response.json()
    assert detail["code"] == cause
    assert detail["usb"] == dict(
        stage="status",
        kind="response",
        reply={"kind": kind, "number": number},
        baud=115200,
        lines=1,
        bytes=len(payload),
    )
    assert link.sent == [b"?"] and link.closed


@pytest.mark.parametrize(
    "invalid",
    [
        b"error:9 private\n",
        b"error:123456\n",
        b"error:09\nsecret\n",
        b"error:9",
        b"error:9\r\r\n",
        b"ALARM:-1\n",
        b"ok\n",
        b"error: secret\n",
    ],
)
def test_arbitrary_replies_never_become_shareable_numbers(invalid):
    record = Readback(115200)
    record.begin(b"[secret]\n")
    record.received(invalid)
    record.complete(invalid)
    for reason in ("controllerError", "alarm", "badFrame"):
        summary = record.issue(Problem(reason)).context["usb"]
        assert "channel" not in summary and "reply" not in summary
    assert "secret" not in repr(asdict(record))


def test_only_the_requested_extension_is_named_and_evidence_resets():
    record = Readback(115200)
    record.begin(b"[Laser/FullPower]\n")
    line = b"$Radio/Mode=private\n"
    record.received(line)
    record.complete(line)
    summary = record.issue(Problem("espReport")).context["usb"]
    assert summary["stage"] == "named" and summary["channel"] == "Laser/FullPower"
    assert "private" not in repr(asdict(record))
    record.begin(b"[Radio/Mode]\n")
    record.received(b"error:10\n")
    record.complete(b"error:10\n")
    assert record.issue(Problem("controllerError")).context["usb"]["reply"]["number"] == 10
    assert "reply" not in record.issue(Problem("alarm")).context["usb"]
    record.begin(b"$I\n")
    record.received(b"ok\n")
    record.complete(b"ok\n")
    summary = record.issue(Problem("controllerError")).context["usb"]
    assert "channel" not in summary and "reply" not in summary


@pytest.mark.parametrize(
    ("version", "options", "reason"),
    [
        (b"other", b"V,15,128", "version"),
        (b"1.1h.20190825", b"V,15,128]\r\n[VER:other:private", "version"),
        (b"1.1h.20190825", b"V,15,128]\r\n[FIRMWARE:grblHAL", "controller"),
        (b"1.1h.20190825", b"V", "options"),
        (b"1.1h.20190825", b"L,15,128", "variable"),
        (b"1.1h.20190825", b"V,0,20", "capacity"),
        (b"1.1h.20220925", b"V,15,128", "espBuild"),
    ],
)
def test_incompatible_build_shares_only_a_reason_and_stops_before_settings(
    monkeypatch, version, options, reason
):
    link = Wire()
    link.responses[b"$I\n"] = b"[VER:" + version + b":private]\r\n[OPT:" + options + b"]\r\nok\r\n"
    fast_open(monkeypatch)
    monkeypatch.setattr(enrollment.commission, "lease", nullcontext)
    monkeypatch.setattr(enrollment, "attach", lambda *args: link)
    monkeypatch.setattr(enrollment, "ports", lambda: [PORT])
    with pytest.raises(Problem) as failure:
        enrollment.measure(PROFILE, PORT)
    safe = failure.value.context["usb"]
    assert safe["stage"] == "identity" and safe["identityIssue"] == reason
    assert "private" not in json.dumps(safe)
    assert link.sent == [b"?", b"$I\n"] and link.closed


# Synthetic ROM transcript. The ninth line precedes another segment and the
# last serial read may already include part of the tenth line.
ROM_LOADS = (
    b"ets Jul 29 2019 12:21:46\r\n\r\n"
    b"rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n"
    b"configsip: 0, SPIWP:0xee\r\n"
    b"clk_drv:0x00,q_drv:0x00,d_drv:0x00,cs0_drv:0x00,hd_drv:0x00,wp_drv:0x00\r\n"
    b"mode:DIO, clock div:2\r\n"
    b"load:0x3fff0030,len:1184\r\nload:0x40078000,len:13260\r\n"
)
ALIGNMENT = b"ho 0 tail 12 room 4\r\n"
ROM_END = b"load:0x40080400,len:3028\r\nentry 0x400805e4\r\n"


@pytest.mark.parametrize("diagnostic", [False, True])
def test_esp32_segment_alignment_is_not_a_controller_response(diagnostic):
    class Burst(Wire):
        @property
        def in_waiting(self):
            return min(288, len(self.data))

    link = Burst(ROM_LOADS + ALIGNMENT + ROM_END + BANNER)
    wire = Channel(link, lambda: None, lambda _: None)
    wire.readback = Readback(115200)
    if diagnostic:
        assert wire.read_only_status(0.04)[0] == "Idle"
        assert link.sent == [b"?"]
    else:
        assert wire._boot(0.04) == "grbl"
        assert link.sent == []
    with pytest.raises(Problem, match="badFrame"):
        wire._event(ALIGNMENT)


@pytest.mark.parametrize(
    "prefix,reason",
    [
        (ALIGNMENT + BANNER, "badFrame"),
        (ROM_LOADS + ALIGNMENT + BANNER, "reset"),
        (ROM_LOADS + ALIGNMENT + ALIGNMENT + ROM_END + BANNER, "badFrame"),
        (ROM_LOADS + b"ho 0 tail 12 room 5\n" + ROM_END + BANNER, "badFrame"),
        (ROM_LOADS + ALIGNMENT + b"ALARM:1\n" + ROM_END + BANNER, "alarm"),
        (ROM_LOADS + ALIGNMENT + ROM_END + BANNER + BANNER, "reset"),
    ],
)
def test_alignment_never_masks_protocol_failures(prefix, reason):
    link = Wire(prefix)
    with pytest.raises(Problem, match=reason):
        Channel(link, lambda: None, lambda _: None).read_only_status(0.04)
    assert not link.sent


def test_unknown_boot_text_keeps_only_validated_progress():
    link = Wire(ROM_LOADS + b"private\n")
    wire = Channel(link, lambda: None, lambda _: None)
    wire.readback = Readback(115200)
    with pytest.raises(Problem) as failure:
        wire.read_only_status(0.04)
    report = wire.readback.summary(failure.value)
    assert report["rom"] == "load" and report["frameBytes"] == 8
    assert report["lines"] == 9 and "private" not in repr(report)
    assert not link.sent


def test_s30_boot_to_full_read_only_identification_on_pty():
    from usb_lab import ESP_NAMED, Lab, esp32_peer

    lab = Lab()
    try:
        esp32_peer(lab.peer)
        lab.peer.send(*(ROM_LOADS + ALIGNMENT + ROM_END + BANNER).decode("ascii").splitlines())
        wire = Channel(lab.link, lambda: None, lambda _: None)
        wire.readback = Readback(115200)
        result = wire.identify(settle=0.15)
        assert result.firmware == "1.1h.20220925"
        assert result.named == ESP_NAMED
        assert set(lab.peer.events) == {
            "?",
            "$I",
            "$N",
            "$$",
            "$G",
            "$#",
            *(f"[{k}]" for k in ESP_NAMED),
        }
    finally:
        lab.dispose()


@pytest.mark.parametrize(
    "suffix, failure", [(b"", None), (b"ALARM:2\r\n", "alarm"), (BANNER, "reset")]
)
def test_split_greeting_at_deadline_finishes_before_status(monkeypatch, suffix, failure):
    from types import SimpleNamespace

    clock = SimpleNamespace(now=0.0, monotonic_ns=lambda: 2010000000)
    clock.monotonic = lambda: clock.now
    monkeypatch.setattr("openlaserpi.transport.grbl_channel.time", clock)

    class LateWire(Wire):
        def read(self, n):
            clock.now = 2.01
            return super().read(n)

    link = LateWire(BANNER + suffix)
    wire = Channel(link, lambda: None, lambda _: None)
    if failure:
        with pytest.raises(Problem, match=failure):
            wire.read_only_status()
        assert not link.sent
    else:
        assert wire.read_only_status()[1].greeting == "grbl"
        assert link.sent == [b"?"]


def test_unfinished_greeting_times_out_without_polling(monkeypatch):
    from types import SimpleNamespace

    clock = SimpleNamespace(now=0.0)
    clock.monotonic = lambda: clock.now
    monkeypatch.setattr("openlaserpi.transport.grbl_channel.time", clock)

    class Truncated(Wire):
        def read(self, n):
            clock.now += 0.25
            return super().read(n)

    link = Truncated(b"Grbl 1.")
    wire = Channel(link, lambda: None, lambda _: None)
    wire.readback = Readback(115200)
    with pytest.raises(Problem, match="timeout") as failure:
        wire.read_only_status()
    assert wire.readback.summary(failure.value)["kind"] == "partial"
    assert clock.now <= 2.6
    assert not link.sent


def test_late_query_ack_does_not_complete_identification(monkeypatch):
    from types import SimpleNamespace

    clock = SimpleNamespace(now=0.0)
    clock.monotonic = lambda: clock.now
    monkeypatch.setattr("openlaserpi.transport.grbl_channel.time", clock)

    class Delayed(Wire):
        def read(self, n):
            clock.now += 2.6
            return super().read(n)

    link = Delayed()
    link.responses[b"$I\n"] = b"ok\r\n"
    with pytest.raises(Problem, match="timeout"):
        Channel(link, lambda: None, lambda _: None)._query("$I")
    assert link.sent == [b"$I\n"]


@pytest.mark.parametrize("reply, reason", [(BANNER, "reset"), (b"[MSG:Check Door]\n", "door")])
def test_named_settings_preserve_fault_type(reply, reason):
    link = Wire()
    link.responses[b"[Air]\n"] = reply
    with pytest.raises(Problem, match=reason):
        Channel(link, lambda: None, lambda _: None)._named("Air")
    assert link.sent == [b"[Air]\n"]


@pytest.mark.parametrize(
    "mode,command,reply,error",
    [
        ("survey", "[Air]", "error:3", None),
        ("skip", "[Air]", "error:3", None),
        ("required", "[Air]", "error:3", "controllerError"),
        ("survey", "[Air]", "error:5", "controllerError"),
        ("survey", "[Air]", "ALARM:3", "alarm"),
        ("survey", "[Laser/FullPower]", "error:3", "controllerError"),
    ],
)
def test_air_query_is_optional_only_for_survey(mode, command, reply, error):
    from openlaserpi.controllers import esp32
    from usb_lab import Lab, esp32_peer

    lab = Lab()
    try:
        esp32_peer(lab.peer)
        lab.peer.overrides[command] = [reply]
        wire = Channel(lab.link, lambda: None, lambda _: None)
        if error:
            with pytest.raises(Problem, match=error):
                wire.identify(settle=0, air_setting=mode)
            assert lab.peer.events[-1] == command
        else:
            result = wire.identify(settle=0, air_setting=mode)
            assert ("[Air]" in lab.peer.events) == (mode == "survey")
            assert "Air" not in result.named
            esp32.validate(result.named, result.settings, air=False)
            with pytest.raises(Problem, match="espAir"):
                esp32.validate(result.named, result.settings, air=True)
            assert lab.peer.events[-3:] == ["$G", "$#", "?"]
    finally:
        lab.dispose()


@pytest.mark.parametrize("survey", [True, False])
def test_s30_only_explicit_control_setup_stops_radio(monkeypatch, survey):
    from usb_lab import ESP_PROFILE, Lab, esp32_peer

    lab = Lab()
    try:
        fast_open(monkeypatch)
        monkeypatch.setattr(enrollment.commission, "lease", nullcontext)
        monkeypatch.setattr(enrollment, "attach", lambda *args: lab.link)
        monkeypatch.setattr(enrollment, "ports", lambda: [PORT])
        esp32_peer(
            lab.peer, {"Radio/Mode": "BT", "Radio/State": "ON", "Spindle/PWM/Frequency": "3000.000"}
        )

        def shutdown():
            lab.peer.overrides["[Radio/State]"] = ["OFF", "ok"]
            return ["[MSG: Radio is Off]", "ok"]

        lab.peer.overrides["[Radio/State]OFF"] = shutdown
        profile = ESP_PROFILE.model_copy(
            update={"capabilities": ESP_PROFILE.capabilities.model_copy(update={"air": False})}
        )
        result = enrollment.measure(profile, PORT, survey=survey)
        assert result["named"]["Radio/State"] == ("ON" if survey else "OFF")
        assert lab.peer.events.count("[Radio/State]OFF") == (0 if survey else 1)
        assert lab.peer.events.count("$I") == (1 if survey else 2)
        assert not any("=" in x or x.startswith(("G", "M", "$H")) for x in lab.peer.events)
    finally:
        lab.dispose()
