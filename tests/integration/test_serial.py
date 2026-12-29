"""Exercise the actual PySerial adapter against a PTY, never an attached device."""

import errno
import os
import threading
from collections import deque

import pytest
import serial
from openlaserpi.controllers.grbl import Grbl
from openlaserpi.core import Problem
from openlaserpi.transport.serial import acquiring_port, inspect


@pytest.mark.skipif(os.name != "posix", reason="POSIX pseudo-terminal")
def test_read_only_probe():
    import pty

    master, slave = pty.openpty()
    requests = []
    with serial.Serial(os.ttyname(slave), 115200, timeout=0.3, exclusive=True) as link:

        def reply():
            for answer in (
                b"<Idle|MPos:0,2,3|WCO:0,0,0>\r\n",
                b"[VER:1.1h.20190825:]\r\n[OPT:V,15,128]\r\nok\r\n",
                b"$30=1000\n$32=1\n$13=0\n$999=33\nok\n",
                b"[GC:G0 G54 G17 G21 G90 M5]\nok\n",
            ):
                requests.append(os.read(master, 128))
                os.write(master, answer)

        worker = threading.Thread(target=reply, daemon=True)
        worker.start()
        report = inspect(link, Grbl())
        worker.join(timeout=1)
    os.close(master)
    os.close(slave)
    assert requests == [b"?", b"$I\n", b"$$\n", b"$G\n"]
    assert report["settings"] == {30: 1000, 32: 1, 13: 0}
    assert report["status"]["machine"] == (0, 2, 3)
    assert report["units"] == "mm"


class FakeSerial:
    def __init__(self, *lines):
        self.lines = deque(lines)
        self.sent = []

    def write(self, cmd):
        self.sent.append(cmd)
        return len(cmd)

    def readline(self, size):
        return self.lines.popleft() if self.lines else b""

    def close(self):
        pass


@pytest.mark.parametrize(
    "raw,reason",
    [
        (b"ALARM:2\n", "alarm"),
        (b"[MSG:'$H'|'$X' to unlock]\r\n", "alarm"),
        (b"[MSG:Reset to continue]\r\n", "alarm"),
        (b"[MSG:Check Limits]\r\n", "alarm"),
        (b"[MSG:Check Door]\r\n", "door"),
        (b"[MSG:Sleeping]\n", "unsafeState"),
        (b"[MSG:Caution: Unlocked]\n", "unsafeState"),
        (b"[MSG:Restoring defaults]\n", "unsafeState"),
        (b"[MSG:Restoring spindle]\n", "unsafeState"),
        (b"[MSG:Enabled]\n", "unsafeState"),
        (b"[MSG:Disabled]\n", "unsafeState"),
        (b"[MSG:Unrecognized feedback]\n", "badFrame"),
        (b"<Run|MPos:0,0,0>\n", "unsafeState"),
        (b"<Idle|Pn:D|MPos:0,0,0>\n", "unsafeState"),
        (b"Grbl 1.1h\n", "reset"),
        (b"broken", "badFrame"),
        (b"", "timeout"),
    ],
)
def test_never_write_after_fault(raw, reason):
    link = FakeSerial(raw)
    with pytest.raises(Problem, match=reason):
        inspect(link, Grbl())
    assert link.sent == [b"?"]


@pytest.mark.parametrize("extra", [b"FS:0,100", b"F:35", b"A:S", b"A:F"])
def test_idle_with_activity_does_not_authorize_additional_queries(extra):
    link = FakeSerial(b"<Idle|MPos:0,0,0|" + extra + b">\n")
    with pytest.raises(Problem, match="unsafeState"):
        inspect(link, Grbl())
    assert link.sent == [b"?"]


def test_reject_out_of_range_numeric_reply():
    with pytest.raises(Problem, match="badFrame"):
        Grbl().parse(b"$30=" + b"9" * 450)
    with pytest.raises(Problem, match="badFrame"):
        Grbl().parse(b"<Idle|MPos:0,0,0|FS:0,0|F:2>")


DEVICE = {"path": "/dev/serial/by-id/fake", "serial": "test", "device": "/dev/test"}


def test_inspection_requires_fresh_isolation_review(tmp_path, setup_data, monkeypatch):
    from fastapi.testclient import TestClient
    from openlaserpi.core import Config
    from openlaserpi.main import create_app

    log = []

    def fake_probe(p, dev):
        log.append((p.port, dev))
        return {"protocol": p.protocol}

    monkeypatch.setattr("openlaserpi.api.machine.ports", lambda: [DEVICE])
    monkeypatch.setattr("openlaserpi.machine.diagnostics.probe", fake_probe)
    server = create_app(Config(tmp_path, tmp_path / "web", serial_enabled=True))
    with TestClient(server, headers={"x-openlaserpi": "1"}) as client:
        assert client.post("/api/setup", json=setup_data).status_code == 200
        assert not client.get("/api/machine/ports?epoch=2").json()["ticket"]
        from openlaserpi.configuration.profiles import builtin_profiles

        base = builtin_profiles()["grbl"].model_dump()
        profile = client.post(
            "/api/profiles", json={**base, "name": "Fixture", "port": DEVICE["path"]}
        ).json()
        path = "/api/profiles/" + profile["id"] + "/select"

        def select():
            return client.post(path).json()["machine"]["epoch"]

        def review(epoch):
            return client.get(f"/api/machine/ports?epoch={epoch}").json()["ticket"]

        def submit(ticket, isolated=True):
            return client.post(
                "/api/machine/inspect", json={"isolated": isolated, "ticket": ticket}
            )

        previous = select()
        stale = review(previous)
        assert stale
        epoch = select()
        assert review(previous) is None
        assert submit(stale).json()["code"] == "serialReview"
        current = review(epoch)
        assert submit(current, False).status_code == 403
        assert log == []
        assert submit(current).json() == {"protocol": "grbl"}
        assert submit(current).status_code == 409
        assert log == [(DEVICE["path"], DEVICE)]
        assert client.get("/api/status").json()["machine"]["state"] == "disconnected"


def test_recheck_device_before_open(monkeypatch):
    from openlaserpi.configuration.profiles import builtin_profiles
    from openlaserpi.transport.serial import probe

    monkeypatch.setattr(
        "openlaserpi.transport.serial.ports", lambda: [{**DEVICE, "serial": "replacement"}]
    )
    monkeypatch.setattr("serial.Serial", lambda *a, **k: pytest.fail("Unexpected port access"))
    profile = builtin_profiles()["grbl"].model_copy(update={"port": DEVICE["path"]})
    with pytest.raises(Problem, match="serialReview"):
        probe(profile, DEVICE)


async def test_http_cancellation_cannot_release_an_open_port(monkeypatch):
    import asyncio

    from openlaserpi.configuration.profiles import builtin_profiles
    from openlaserpi.machine.diagnostics import Diagnostics

    entered = threading.Event()
    release = threading.Event()

    def probe(*args):
        entered.set()
        release.wait(5)
        return {}

    owner = Diagnostics()
    p = builtin_profiles()["grbl"]
    monkeypatch.setattr("openlaserpi.machine.diagnostics.probe", probe)

    def start():
        return owner.begin(owner.review("admin", 3, DEVICE), "admin", 3, p)

    try:
        waiting = asyncio.shield(start())
        assert await asyncio.to_thread(entered.wait, 2)
        waiting.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiting
        assert owner.busy
        with pytest.raises(Problem, match="unsafeState"):
            start()
    finally:
        release.set()
        await owner.close()
    assert not owner.busy


async def test_stale_review_and_different_session_cannot_open(monkeypatch):
    from dataclasses import replace

    from openlaserpi.configuration.profiles import builtin_profiles
    from openlaserpi.machine.diagnostics import Diagnostics

    monkeypatch.setattr(
        "openlaserpi.machine.diagnostics.probe", lambda *a: pytest.fail("Unexpected port access")
    )
    owner = Diagnostics()
    profile = builtin_profiles()["grbl"]
    other = owner.review("one", 1, DEVICE)
    with pytest.raises(Problem, match="serialReview"):
        owner.begin(other, "two", 1, profile)
    key = owner.review("one", 1, DEVICE)
    owner.reviews[key] = replace(owner.reviews[key], expires=0)
    with pytest.raises(Problem, match="serialReview"):
        owner.begin(key, "one", 1, profile)
    assert not owner.busy


def test_fragmented_readonly_reply():
    link = FakeSerial(
        b"<Idle|MP",
        b"",
        b"os:1,2,0|FS:0,0>\r",
        b"\n",
        b"[VER:1.1h.",
        b"20190825:]\n",
        b"ok\n",
        b"$13=0\n",
        b"ok\n",
        b"ok\n",
    )
    assert inspect(link, Grbl())["status"]["machine"] == (1, 2, 0)
    assert link.sent == [b"?", b"$I\n", b"$$\n", b"$G\n"]


@pytest.mark.parametrize(
    "suffix,expected",
    [
        (b"Grbl 1.1h ['$' for help]\r\n", None),
        (b"", "badFrame"),
        (b"ok\n", "badFrame"),
        (b"ALARM:1\n", "alarm"),
        (b"Grbl 1.1h\nGrbl 1.1h\n", "reset"),
    ],
)
def test_bounded_rom_opening_only(suffix, expected):
    from openlaserpi.transport.grbl_channel import Channel

    class Boot:
        data = (
            b"ets Jun  8 2016 00:22:57\r\nrst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\nmode:DIO, clock div:2\nload:0x3fff0030,len:1184\nentry 0x400805f0\n"
            + suffix
        )

        @property
        def in_waiting(self):
            return min(7, len(self.data))

        def read(self, n):
            raw, self.data = self.data[:n], self.data[n:]
            return raw

    wire = Channel(Boot(), lambda: None, lambda _: None)
    if expected:
        with pytest.raises(Problem, match=expected):
            wire._boot(0.03)
    else:
        wire._boot(0.03)
        assert wire.received_banner
        with pytest.raises(Problem, match="badFrame"):
            wire._event(b"entry 0x400805f0\n")


def test_minimal_usb_check_sends_one_status_only():
    from openlaserpi.transport.grbl_channel import Channel

    class Device:
        data = b""
        sent = []

        @property
        def in_waiting(self):
            return min(5, len(self.data))

        def write(self, cmd):
            self.sent.append(cmd)
            self.data = b"<Alarm|WPos:0,1,2|F:0>\r\n"
            return len(cmd)

        def read(self, n):
            raw, self.data = self.data[:n], self.data[n:]
            return raw

    link = Device()
    state, shape = Channel(link, lambda: None, lambda _: None).read_only_status(0)
    assert state == "Alarm"
    assert shape.greeting == "none"
    assert link.sent == [b"?"]


@pytest.mark.skipif(os.name != "posix", reason="POSIX advisory locking")
def test_exclusive_port_contention_identifies_other_sender_without_writing():
    import pty
    import select

    master, slave = pty.openpty()
    try:
        path = os.ttyname(slave)
        with serial.Serial(path, 115200, timeout=0.1, exclusive=True):
            with pytest.raises(Problem, match="serialInUse"), acquiring_port():
                with serial.Serial(path, 115200, timeout=0.1, exclusive=True):
                    pytest.fail("The second sender acquired an exclusive port")
            assert not select.select([master], [], [], 0)[0]
    finally:
        os.close(slave)
        os.close(master)


@pytest.mark.parametrize(
    "reason,code", [(errno.ENOENT, "serialGone"), (errno.EACCES, "serialDenied")]
)
def test_acquisition_error_does_not_disclose_a_path(reason, code):
    with pytest.raises(Problem) as issue, acquiring_port():
        raise serial.SerialException(reason, "private device path")
    assert str(issue.value) == code
