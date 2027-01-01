"""Disposable GRBL peer. Only an internal PTY pair is accepted, never a path."""

import os
import pty
import queue
import re
import select
import threading
import time
from pathlib import Path

import serial
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Problem
from openlaserpi.safety.commission import Installation, identity, settings_digest, usb
from openlaserpi.safety.local_key import EVENT, LocalKey

PORT = {
    "path": "/dev/serial/by-id/integration",
    "device": "/dev/ttyUSB0",
    "serial": "test",
    "usb": "42:43:2-1.3",
}
SETTINGS = {
    3: 0,
    10: 1,
    13: 0,
    20: 1,
    21: 1,
    22: 1,
    23: 3,
    27: 1,
    30: 1000,
    31: 0,
    32: 1,
    100: 250,
    101: 250,
    110: 6000,
    111: 6000,
    120: 100,
    121: 100,
    130: 100,
    131: 100,
}
PROFILE = Profile.model_validate_json(
    (Path(__file__).parent / "fixtures" / "usb-xy.json").read_bytes()
)
KEY = "d" * 32
MIXED = (Path(__file__).parent / "fixtures" / "mixed.gcode").read_bytes()


def installation(stage="laser", profile=PROFILE, key=KEY, revision=1):
    return Installation.model_validate(
        dict(
            version=1,
            stage=stage,
            reference="home",
            localKey="f" * 64,
            profileId=key,
            revision=revision,
            reviewId="a" * 32,
            profileDigest=identity(profile),
            usbDigest=usb(PORT),
            settingsDigest=settings_digest(SETTINGS),
            minX=-100.0,
            minY=-100.0,
        )
    )


def wait(until, seconds=4):
    deadline = time.monotonic() + seconds
    while not (value := until()):
        if time.monotonic() > deadline:
            raise TimeoutError("Expected fixture transition was not observed")
        time.sleep(0.005)
    return value


class Keys:
    def __init__(self):
        self.items = queue.Queue()
        self.closed = False

    def send(self, key, value):
        at = time.monotonic_ns()
        self.items.put(EVENT.pack(at // 1_000_000_000, at // 1000 % 1_000_000, 1, key, value))

    def click(self):
        time.sleep(0.005)  # Deliberately after review, even with microsecond event times.
        self.send(66, 1)
        time.sleep(0.09)
        self.send(66, 0)

    def events(self):
        if self.closed:
            raise Problem("keyLost")
        try:
            return self.items.get_nowait()
        except queue.Empty:
            return b""

    def close(self):
        self.closed = True


class Peer:
    """Small deterministic send-response model with independently delayed acknowledgments."""

    def __init__(self, master):
        self.master = master
        self.stopped = threading.Event()
        self.events = []
        self.settings = SETTINGS.copy()
        self.overrides = {}
        self.skip = None
        self.home = self.position = (-99.0, -99.0, 0.0)
        self.origin = (-100.0, -100.0, 0.0)
        self.state = "Idle"
        self.air = False
        self.error = None
        self.extras = ""
        self.release = threading.Event()
        self.pending = False
        self.shift = 0.0

    def send(self, *lines):
        os.write(self.master, ("\r\n".join(lines) + "\r\n").encode("ascii"))

    def coords(self, point):
        return ",".join(f"{n:.3f}" for n in point)

    def command(self, line):
        self.events.append(line)
        if line in self.overrides:
            reply = self.overrides[line]
            if callable(reply):
                reply = reply()
            if reply:
                self.send(*reply)
            return
        if line == "?":
            flags = "|A:F" if self.air else ""
            self.send(
                f"<{self.state}|MPos:{self.coords(self.position)}|FS:0,0|WCO:{self.coords(self.origin)}|Ov:100,100,100{flags}{self.extras}>"
            )
            return
        if line == "!":
            self.state = "Hold:0"
            return
        if line == "~":
            self.state = "Run" if self.pending else "Idle"
            return
        if line == "\x18":
            self.pending = False
            self.state = "Alarm"
            return
        if line == "$I":
            self.send("[VER:1.1h.20190825:]", "[OPT:V,15,128]", "ok")
            return
        if line == "$N":
            self.send("$N0=", "$N1=", "ok")
            return
        if line == "$$":
            self.send(*("$" + f"{k}={v}" for k, v in self.settings.items()), "ok")
            return
        if line == "$G":
            coolant = "M8" if self.air else "M9"
            self.send(f"[GC:G0 G54 G17 G21 G90 G94 M5 {coolant} T0 F0 S0]", "ok")
            return
        if line == "$#":
            self.send(
                "[G54:-100,-100,0]",
                f"[G92:{self.origin[0] + 100},{self.origin[1] + 100},0]",
                "[TLO:0]",
                "[PRB:0.000,0.000,0.000:0]",
                "ok",
            )
            return
        if line == "$H":
            self.state = "Idle"
            self.position = self.home
        elif line == "G92X0Y0":
            self.origin = self.position
        elif line in ("M8", "M9"):
            self.air = line == "M8"
        elif line == "G4 P0.01":
            self.position = (self.position[0] + self.shift, self.position[1], 0.0)
        elif line.startswith(("G0X", "G1X")):
            coords = [float(v) for v in re.findall(r"[XY]([-+.0-9]+)", line)]
            self.position = (coords[0] + self.origin[0], coords[1] + self.origin[1], 0.0)
        elif line == "M2":
            self.send("[MSG:Pgm End]", "ok")
            return
        elif line not in ("M5S0", "M4S0", "M5", "G21G90G17G94G54"):
            self.send("error:20")
            return
        if line == self.skip and not self.release.is_set():
            self.pending = True
            self.state = "Run"
            return
        self.send("ok")

    def run(self):
        data = bytearray()
        try:
            while not self.stopped.is_set():
                if self.pending and self.release.is_set() and self.state != "Hold:0":
                    self.pending = False
                    self.state = "Idle"
                    self.send("ok")
                if not select.select([self.master], [], [], 0.01)[0]:
                    continue
                batch = os.read(self.master, 1024)
                if not batch:
                    return
                for c in batch:
                    if c in b"!?~\x18":
                        self.command(chr(c))
                    elif c == 10:
                        self.command(data.decode("ascii"))
                        data.clear()
                    else:
                        data.append(c)
        except OSError as exc:
            if not self.stopped.is_set():
                self.error = exc
        except Exception as exc:
            self.error = exc


class Lab:
    def __init__(self, record=None):
        self.record = record or installation()
        self.keys = Keys()
        self._enable: LocalKey | None = None
        self.master, self.slave = pty.openpty()
        self.link = serial.Serial(
            os.ttyname(self.slave), 115200, timeout=0.012, write_timeout=0.1, exclusive=True
        )
        assert os.fstat(self.link.fileno()).st_rdev == os.fstat(self.slave).st_rdev
        self.peer = Peer(self.master)
        self.changed = False
        self.thread = threading.Thread(target=self.peer.run, daemon=True)
        self.thread.start()

    @property
    def enable(self):
        # The test PTY exists before an API connection. Acquire the local key
        # on the owning worker, just as Hardware does during actual opening.
        if self._enable is None:
            self._enable = LocalKey(self.keys, self.record.stage)
        return self._enable

    def unchanged(self, *, force=False):
        if self.changed:
            raise Problem("commissionChanged", 409)

    def close(self):
        if self._enable is not None:
            self._enable.close()
        else:
            self.keys.close()
        self.link.close()

    def unplug(self):
        # Drop the remote end. The serial owner must retain its own descriptor
        # until it observes the OS hangup and closes the link itself.
        self.peer.stopped.set()
        self.thread.join(1)
        assert not self.thread.is_alive()
        if self.master is not None:
            os.close(self.master)
            self.master = None

    def dispose(self):
        self.unplug()
        self.close()
        os.close(self.slave)
        if self.peer.error:
            raise self.peer.error


# Protocol fixtures derived from documented behavior. No board, transcript or
# proprietary file is required. Values are test inputs, never a user profile.
ESP_NAMED = {
    "Radio/Mode": "NONE",
    "Spindle/Type": "LASER",
    "Laser/FullPower": "1000",
    "Spindle/PWM/Invert": "Off",
    "Spindle/PWM/Off": "0.000",
    "Spindle/PWM/Min": "0.000",
    "Spindle/PWM/Max": "100.000",
    "Spindle/PWM/Frequency": "1000.000",
    "Homing/Squared": "",
    "Homing/Cycle0": "XY",
    **{f"Homing/Cycle{i}": "" for i in range(1, 6)},
    "X/Home/Mpos": "-2.000",
    "Y/Home/Mpos": "-2.000",
    "Air": "250",
}
ESP_PROFILE = PROFILE.model_copy(
    update={
        "firmware": "1.1h.20220925",
        "width": 380.0,
        "height": 385.0,
        "name": "Virtual USB test · ESP32",
    }
)
ESP_SETTINGS = {
    **SETTINGS,
    3: 4,
    20: 0,
    23: 7,
    27: 2,
    100: 80,
    101: 80,
    120: 1000,
    121: 1000,
    130: 400,
    131: 410,
}


def esp32_peer(peer, fields=None):
    peer.home = peer.position = peer.origin = (0.0, 0.0, 0.0)
    peer.settings = ESP_SETTINGS.copy()
    peer.overrides["$I"] = ["[VER:1.1h.20220925:]", "[OPT:V,15,128]", "ok"]
    peer.overrides["$#"] = [
        "[G54:0.000,0.000,0.000]",
        "[G92:0.000,0.000,0.000]",
        "[TLO:0.000]",
        "[PRB:0.000,0.000,0.000:0]",
        "ok",
    ]
    peer.overrides["M2"] = ["ok"]
    peer.overrides["[Radio/State]"] = ["ON", "ok"]
    for key, value in {**ESP_NAMED, **(fields or {})}.items():
        if key == "Radio/State":
            peer.overrides["[Radio/State]"] = [value, "ok"]
            continue
        peer.overrides[f"[{key}]"] = [f"${key}={value}", "ok"]
