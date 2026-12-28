"""Exercise the actual PySerial adapter against a PTY, never an attached device."""

import os
import threading
from collections import deque

import pytest
import serial
from openlaserpi.controllers.grbl import Grbl
from openlaserpi.core import Problem
from openlaserpi.transport.serial import inspect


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
