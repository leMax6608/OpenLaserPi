"""Control only an internal terminal pair through Playwright's private stdin pipe."""

import sys
import time
from contextlib import contextmanager
from pathlib import Path
from queue import Empty, SimpleQueue
from unittest.mock import patch

from browser_serial import peer
from openlaserpi.core import Problem
from openlaserpi.machine import monitor, usb
from openlaserpi.safety import commission, enrollment
from openlaserpi.safety.gate import Gate
from openlaserpi.safety.inputs import Edge, Levels
from openlaserpi.transport import serial
from openlaserpi.transport.grbl_channel import Channel
from openlaserpi.transport.local import local_enable

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))
from usb_lab import PORT, PROFILE, Lab, esp32_peer  # noqa: E402

KEY = "f" * 64
DEVICES = [{**PORT, "description": "Virtual USB test device"}]


GUARDED = PROFILE.model_copy(
    update={
        "capabilities": PROFILE.capabilities.model_copy(
            update={"door": True, "localEnable": True, "emergencyStop": True}
        )
    }
)


class VirtualContacts:
    """Private PTY fixture. Deliver edges on the worker's monotonic clock."""

    def __init__(self):
        self.pending = SimpleQueue()
        self.enabled = False
        self.release = 0

    def sample(self):
        now = time.monotonic_ns()
        edges = []
        if self.release and now >= self.release:
            self.release = 0
            edges.append(Edge(4, False, now))
        else:
            try:
                line = self.pending.get_nowait()
            except Empty:
                line = None
            if line == b"gpio-enable":
                self.enabled = True
                edges.append(Edge(1, True, now))
            elif line == b"gpio-press":
                self.release = now + 120_000_000
                edges.append(Edge(4, True, now))
        return Levels(True, self.enabled, True, False, bool(self.release)), tuple(edges)

    def close(self):
        self.pending = None


class Fixture:
    def __init__(self, root):
        self.root = root
        self.record = None
        self.bad_query = False
        self.conflicts = False
        self.radio_conflict = False
        self.locked = False
        self.attached = True
        self.key_issue = None
        self.keyboard = True
        self.lab = None

    def inventory(self):
        return DEVICES if self.attached else []

    @contextmanager
    def monitor_link(self, profile, expected):
        assert self.lab is None and expected == DEVICES[0] and profile.port == PROFILE.port
        lab = self.lab = Lab()
        try:
            if profile.model == "S30":
                self.esp32(lab.peer)
            if self.locked:
                lab.peer.state = "Alarm"
            yield lab.link
            assert all(
                cmd in ("?", "$G", "$I", "$#", "$N", "$$")
                or cmd.startswith("[")
                and cmd.endswith("]")
                and "=" not in cmd
                for cmd in lab.peer.events
            )
        finally:
            lab.dispose()
            self.lab = None

    def available_keys(self):
        if not self.keyboard:
            return []
        return [{"id": KEY, "event": "event-test", "name": "Virtual F8 test input"}]

    def check_key(self, fingerprint):
        assert fingerprint == KEY
        if self.key_issue:
            raise Problem(self.key_issue, 409)

    def installed(self):
        if self.record is None:
            raise Problem("physicalLocked", 403)
        return self.record

    def esp32(self, peer):
        fields = (
            {
                "Radio/Mode": "BT",
                "Radio/State": "ON",
                "Spindle/PWM/Frequency": "5000.000",
                "Laser/FullPower": "255",
            }
            if self.radio_conflict
            else {}
        )
        esp32_peer(peer, fields)

    def measure(self, profile, expected, *, status_only=False, survey=False):
        assert profile.port == PROFILE.port and expected == DEVICES[0]
        lab = Lab()
        try:
            if profile.model == "S30":
                self.esp32(lab.peer)
            else:
                assert profile in (PROFILE, GUARDED)
            if self.conflicts:
                lab.peer.settings.update({23: 9, 31: 1, 32: 0, 121: 0})
            channel = Channel(lab.link, lambda: None, lambda _: None)
            if status_only:
                state, shape = channel.read_only_status(settle=0)
                assert list(lab.peer.events) == ["?"]
                return {"state": state, "shape": shape}
            evidence = channel.identify(
                settle=0,
                air_setting="survey"
                if survey
                else "required"
                if profile.capabilities.air
                else "skip",
            )
            assert all(
                cmd in ("?", "$G", "$I", "$#", "$N", "$$")
                or cmd.startswith("[")
                and cmd.endswith("]")
                and "=" not in cmd
                for cmd in lab.peer.events
            )
            return {
                "settings": evidence.settings,
                "firmware": evidence.firmware,
                "state": evidence.report.state,
                "named": evidence.named,
                "settingsDigest": commission.settings_digest(evidence.settings, evidence.named),
                "usbDigest": commission.usb(expected),
                "position": evidence.report.machine,
                "origin": evidence.origin,
            }
        finally:
            lab.dispose()

    def run(self, box, record, profile):
        try:
            assert record == self.record and profile.port == PROFILE.port
            record.bind(record.profileId, record.revision, profile)
            lab = self.lab = Lab(record)
            if record.panel:
                assert not record.localKey and not record.pins
                lab._enable = local_enable(record)
            if record.pins:
                assert profile == GUARDED
                self.contacts = VirtualContacts()
                lab._enable = Gate(self.contacts, record.stage)
            if profile.model == "S30":
                self.esp32(lab.peer)
            else:
                assert profile in (PROFILE, GUARDED)
                lab.peer.skip = "G1X7Y6F600S300"
            if self.bad_query:
                lab.peer.overrides["?"] = ["<Idle|MPos:12,45|FS:0,0>"]
            try:
                usb.serve(box, record, profile, lab, settle=0.0)
            finally:
                self.lab = None
                lab.dispose()
        finally:
            box.ended.set()

    def signal(self, line):
        if line in (b"approve", b"approve-bad-query"):
            self.bad_query = line == b"approve-bad-query"
            candidate = enrollment.Candidate.model_validate_json(
                (self.root / "private" / enrollment.PENDING).read_bytes()
            )
            assert (
                self.lab is None
                and candidate.profile.port == PROFILE.port
                and (
                    candidate.record.localKey == KEY
                    or candidate.record.panel
                    or (candidate.record.pins and candidate.profile == GUARDED)
                )
            )
            candidate.verify()
            self.record = candidate.record
        elif line in (b"hide-port", b"show-port"):
            assert self.lab is None
            self.attached = line == b"show-port"
        elif line in (b"key-lost", b"key-denied", b"key-ready"):
            assert self.lab is None and self.record
            self.key_issue = {b"key-lost": "keyUnavailable", b"key-denied": "keyAccess"}.get(line)
        elif line in (b"hide-key", b"show-key"):
            self.keyboard = line == b"show-key"
        elif line == b"locked-controller":
            self.locked = True
        elif line == b"radio-conflict":
            self.radio_conflict = True
        elif line == b"settings-conflict":
            self.conflicts = True
        elif line in (b"gpio-enable", b"gpio-press"):
            assert self.lab and self.record.pins and not self.keyboard
            self.contacts.pending.put(line)
        elif line == b"confirm":
            self.lab.keys.click()
        elif line == b"spindle":
            self.lab.peer.overrides["G21G90G17G94G54"] = ["ALARM:10"]
        elif line == b"release":
            self.lab.peer.release.set()
        elif line == b"drop":
            self.lab.unplug()
        elif line == b"stop":
            self.lab.keys.send(1, 1)
        else:
            raise ValueError("Invalid virtual fixture signal")

    def watch(self, server):
        try:
            for line in sys.stdin.buffer:
                self.signal(line.strip())
        finally:
            server.should_exit = True


def observe(profile, expected, observation):
    assert profile == PROFILE and expected == DEVICES[0]
    with peer():
        (port,) = serial.ports()
        virtual = profile.model_copy(update={"port": port["path"]})
        return serial.probe(virtual, port, observation)


@contextmanager
def laboratory(root):
    fixture = Fixture(root)
    with (
        patch("openlaserpi.machine.diagnostics.probe", observe),
        patch("openlaserpi.api.machine.ports", side_effect=fixture.inventory),
        patch("openlaserpi.api.usb.ports", side_effect=fixture.inventory),
        patch("openlaserpi.transport.serial.ports", return_value=[]),
        patch("openlaserpi.transport.local.attach", side_effect=AssertionError),
        patch.object(commission, "installed", fixture.installed),
        patch.object(enrollment, "available_keys", fixture.available_keys),
        patch.object(enrollment.local_key, "check_access", fixture.check_key),
        patch.object(enrollment, "measure", fixture.measure),
        patch.object(monitor, "acquire", fixture.monitor_link),
        patch.object(monitor, "ports", fixture.inventory),
        patch.object(usb, "run_usb", fixture.run),
    ):
        yield fixture
