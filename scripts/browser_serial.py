"""A private GRBL diagnostic peer for one native Chromium test server."""

import os
import select
import threading
from contextlib import contextmanager
from unittest.mock import patch


@contextmanager
def peer(*, comma=False, activity=False, bad_axes=False, bad_settings=False, rejected=False):
    import pty

    master, slave = pty.openpty()
    path = os.ttyname(slave)
    devices = [
        {
            "path": path,
            "device": path,
            "serial": "PTY specimen",
            "description": "Software test port",
            "usb": "test",
        }
    ]
    halt = threading.Event()
    unknown = []
    responses = {
        b"?": b"<Idle|MPos:42,18,0|FS:0,0|WCO:2,3,0>\r\n",
        b"$I\n": b"[VER:1.1h.20190825:hidden-test-identifier]\r\n[OPT:V,15,128]\r\nok\r\n",
        b"$$\n": b"$13=0\n$30=1000\n$31=0\n$32=1\nok\n",
        b"$G\n": b"[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0]\r\nok\r\n",
    }

    if rejected:
        responses = {b"?": responses[b"?"], b"$I\n": b"error:9\r\n"}
    elif bad_axes:
        responses = {b"?": b"<Idle|MPos:42,18|FS:0,0|Extra:private-fixture>\r\n"}
    elif bad_settings:
        responses[b"$$\n"] = b"$30=private-fixture\r\n"
    elif activity:
        responses = {b"?": b"<Idle|WPos:4,9,0|FS:0,100|Pn:X|A:S|Extra:private-fixture>\r\n"}
    elif comma:
        responses = {b"?": b"<Idle,MPos:42,18,0,WPos:40,15,0>\r\n"}

    def run():
        pending = b""
        while not halt.is_set():
            ready, _, _ = select.select([master], [], [], 0.1)
            if not ready:
                continue
            pending += os.read(master, 128)
            if pending in responses:
                os.write(master, responses[pending])
                pending = b""
            elif not any(wire.startswith(pending) for wire in responses):
                unknown.append(pending)
                return

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    try:
        # Even a manually submitted profile has to match this one unique PTY.
        with (
            patch("openlaserpi.api.machine.ports", return_value=devices),
            patch("openlaserpi.transport.serial.ports", return_value=devices),
        ):
            yield
    finally:
        halt.set()
        thread.join(timeout=1)
        os.close(slave)
        os.close(master)
        if unknown:
            raise RuntimeError("Unexpected output on the test-only serial port")
