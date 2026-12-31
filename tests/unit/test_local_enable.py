"""Virtual signal sources only. No path in /dev is opened by this suite."""

import os
import stat
from dataclasses import astuple
from types import SimpleNamespace

import pytest
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Problem
from openlaserpi.safety import commission, gate, inputs, local_key
from openlaserpi.safety.commission import Installation, Pins, identity, settings_digest, usb
from openlaserpi.safety.gate import MAX_GAP_NS, VALID_NS, Gate
from openlaserpi.safety.inputs import Edge, Levels
from openlaserpi.safety.local_key import EVENT, LocalKey
from pydantic import ValidationError

CHIP = dict(chip="gpiochip2", label="test", protection=3, enable=4, isolated=5, armed=6, confirm=7)
PORT = dict(
    device="/dev/ttyUSB0", path="/dev/serial/by-id/integration", usb="23:44:1-1.2", serial=""
)
PROFILE = Profile.model_validate(
    {
        "name": "Test gantry",
        "version": 1,
        "manufacturer": "Test",
        "model": "Test XY",
        "variant": "Model A",
        "module": "Fixture",
        "protocol": "grbl",
        "firmware": "1.1h.20190825",
        "width": 100,
        "height": 100,
        "origin": "bottom-left",
        "maxPower": 1000,
        "maxFeed": 2400,
        "port": PORT["path"],
        "capabilities": {"limits": True, "homing": True},
    }
)
FILE = dict(
    version=1,
    stage="motion",
    reference="home",
    localKey="e" * 64,
    profileId="d" * 32,
    revision=2,
    reviewId="a" * 32,
    profileDigest=identity(PROFILE),
    usbDigest=usb(PORT),
    settingsDigest=settings_digest({32: 1}),
    minX=-100.0,
    minY=-100.0,
)


def test_installed_profile_is_bound_to_the_actual_physical_path_and_revision():
    record = Installation.model_validate(FILE)
    record.bind(FILE["profileId"], 2, PROFILE)
    assert record.device(PROFILE, [PORT]) == PORT
    assert settings_digest({30: 255, 31: 0}) == settings_digest({31: 0.0, 30: 255.0})
    assert settings_digest({30: 255}) != settings_digest({30: 1000})
    # The stable path may move between kernel tty indices on the same board.
    assert record.device(PROFILE, [{**PORT, "device": "/dev/ttyUSB9"}])
    for key, revision, profile in [
        ("c" * 32, 2, PROFILE),
        (FILE["profileId"], 1, PROFILE),
        (FILE["profileId"], 2, PROFILE.model_copy(update={"maxPower": 255})),
    ]:
        with pytest.raises(Problem, match="commissionChanged"):
            record.bind(key, revision, profile)


@pytest.mark.parametrize(
    "change",
    [
        {"variant": ""},
        {"module": ""},
        {"protocol": "grblhal"},
        {"maxFeed": None},
        {"origin": "unknown"},
        {"axes": "XYA"},
        {"xDirection": -1},
        {"width": None},
        {"firmware": "1.1h"},
        {"port": ""},
        {"capabilities": {"homing": True}},
    ],
)
def test_an_exact_digest_is_insufficient_for_an_unsupported_machine(change):
    subject = Profile.model_validate({**PROFILE.model_dump(), **change})
    record = Installation.model_validate({**FILE, "profileDigest": identity(subject)})
    with pytest.raises(Problem, match="commissionProfile"):
        record.bind(FILE["profileId"], 2, subject)


@pytest.mark.parametrize(
    "options",
    [
        [],
        [PORT, PORT],
        [{**PORT, "serial": "other"}],
        [{**PORT, "usb": "23:44:1-2.2"}],
        [{**PORT, "usb": "23:44:None"}],
        [{**PORT, "device": "/dev/ttyS1"}],
        [{**PORT, "device": "/dev/ttyUSB42/../../other"}],
        [PORT, {**PORT, "device": "/dev/ttyUSB8", "path": "/dev/ttyUSB8"}],
    ],
)
def test_usb_ambiguity_fails_closed(options):
    with pytest.raises(Problem, match="serialReview"):
        Installation.model_validate(FILE).device(PROFILE, options)


@pytest.mark.parametrize(
    "change",
    [
        {"localKey": None},
        {"pins": CHIP},
        {"reference": "fixture"},
        {"stage": "production"},
        {"revision": True},
        {"version": True},
        {"enabled": True},
        {"minY": 1e10},
        {"localKey": "bad"},
        {"localKey": None, "pins": {**CHIP, "chip": "../gpiochip1"}},
        {"localKey": None, "pins": {**CHIP, "confirm": 3}},
        {"localKey": None, "pins": {**CHIP, "armed": False}},
        {"localKey": None, "pins": {**CHIP, "datum": 8}},
    ],
)
def test_record_has_no_alternate_unlock_or_shared_input(change):
    with pytest.raises(ValidationError):
        Installation.model_validate({**FILE, **change})


@pytest.mark.parametrize(
    "mode,owner,links,size",
    [
        (stat.S_IFLNK | 0o640, 0, 1, 7),
        (stat.S_IFREG | 0o660, 0, 1, 7),
        (stat.S_IFREG | 0o640, 1001, 1, 7),
        (stat.S_IFREG | 0o640, 0, 2, 7),
        (stat.S_IFREG | 0o640, 0, 1, 8193),
        (stat.S_IFDIR | 0o750, 0, 1, 3),
    ],
)
def test_browser_and_service_writable_files_cannot_commission(mode, owner, links, size):
    with pytest.raises(Problem, match="commissionFile"):
        commission._trusted(
            SimpleNamespace(st_mode=mode, st_uid=owner, st_nlink=links, st_size=size)
        )


class Source:
    def __init__(self):
        self.now = 1_000_000_000_000
        self.levels = Levels(True, False, True, False, False)
        self.changes = []
        self.pending = b""
        self.closed = False

    def close(self):
        self.closed = True

    def edge(self, index, state, ms=10):
        self.now += ms * 1_000_000
        values = list(astuple(self.levels))
        values[index] = state
        self.levels = Levels(*values)
        self.changes.append(Edge(index, state, self.now))

    def sample(self):
        result, self.changes = self.changes, []
        return self.levels, tuple(result)

    def key(self, code=66, value=1, ms=4, kind=1):
        self.now += ms * 1_000_000
        self.pending += EVENT.pack(
            self.now // 1_000_000_000, self.now // 1000 % 1_000_000, kind, code, value
        )

    def events(self):
        result, self.pending = self.pending, b""
        return result


@pytest.fixture
def source(monkeypatch):
    s = Source()
    clock = SimpleNamespace(monotonic_ns=lambda: s.now)
    monkeypatch.setattr(gate, "time", clock)
    monkeypatch.setattr(local_key, "time", clock)
    return s


def test_readback_is_initially_isolated_and_requires_a_new_button_after_review(source):
    g = Gate(source, "laser")
    g.connected = True
    source.edge(1, True)
    source.edge(4, True)
    first = source.now
    source.edge(4, False, 100)
    assert g.poll().mode == "motion" and not g.valid(first)
    with pytest.raises(Problem, match="localConfirm"):
        g.consume("motion", first, g.generation)
    g.referenced = True
    stale = g.generation
    source.edge(2, False)
    source.edge(3, True)
    assert g.poll().mode == "laser" and g.generation != stale
    reviewed = source.now
    source.edge(4, True)
    source.edge(4, False, 85)
    with pytest.raises(Problem, match="changedState"):
        g.consume("laser", reviewed, stale)
    g.consume("laser", reviewed, g.generation)
    with pytest.raises(Problem, match="localConfirm"):
        g.consume("laser", reviewed, g.generation)
    g.close()
    assert source.closed and not g.valid(reviewed)


@pytest.mark.parametrize("channel", [0, 1, 2, 3])
def test_short_lived_drop_latches_despite_unchanged_final_level(source, channel):
    g = Gate(source, "motion")
    g.connected = True
    source.edge(1, True)
    g.poll()
    pulse = not astuple(source.levels)[channel]
    source.edge(channel, pulse)
    source.edge(channel, not pulse)
    with pytest.raises(Problem):
        g.poll("motion")
    assert g.tripped
    with pytest.raises(Problem, match="interlock"):
        g.poll()


@pytest.mark.parametrize("index", range(5))
def test_protection_must_be_present_without_any_initial_enable(source, index):
    source.edge(index, not astuple(source.levels)[index])
    source.changes = []
    with pytest.raises(Problem, match="isolateFirst"):
        Gate(source, "motion")


def test_lost_events_and_observer_stalls_are_faults(source):
    g = Gate(source, "motion")
    g.connected = True
    source.levels = Levels(True, True, True, False, False)
    with pytest.raises(Problem, match="gpioLost"):
        g.poll()
    source.levels = Levels(True, False, True, False, False)
    g = Gate(source, "motion")
    source.now += MAX_GAP_NS + 1
    with pytest.raises(Problem, match="localStale"):
        g.poll()


def test_motion_stage_does_not_accept_laser_feedback(source):
    g = Gate(source, "motion")
    g.connected = True
    g.referenced = True
    source.edge(1, True)
    source.edge(2, False)
    source.edge(3, True)
    with pytest.raises(Problem, match="isolateFirst"):
        g.poll()


def test_gpio_linux_event_decode_and_sequence_gap(monkeypatch):
    pins = Pins.model_validate(CHIP)
    raw = inputs.REQUEST.unpack(inputs.request(pins))
    assert raw[0:5] == pins.offsets and raw[65] == inputs.FLAGS and raw[66] == 5
    lines = inputs.Lines.__new__(inputs.Lines)
    lines.fd, lines.seq, lines.offsets = 9, 0, pins.offsets

    def ioctl(fd, command, buf):
        assert fd == 9 and command == inputs.GET_VALUES
        buf[:] = inputs.VALUES.pack(7, 31)

    monkeypatch.setattr(inputs, "_ioctl", ioctl)
    packets = [inputs.EVENT.pack(111, 1, 4, 1, 1), inputs.EVENT.pack(222, 2, 4, 3, 2)]
    monkeypatch.setattr(inputs, "os", SimpleNamespace(read=lambda *_: packets.pop(0)))
    assert lines.sample() == (Levels(True, True, True, False, False), (Edge(1, True, 111),))
    with pytest.raises(Problem, match="gpioLost"):
        lines.sample()


def test_usb_local_key_never_invents_interlock_telemetry_and_cannot_replay(source):
    k = LocalKey(source, "laser")
    k.connected = k.referenced = True
    assert k.levels is None
    review = source.now
    source.key()
    source.key(value=0, ms=90)
    k.consume("laser", review, 0)
    with pytest.raises(Problem, match="localConfirm"):
        k.consume("laser", review, 0)
    source.key()
    stale = source.now
    source.key(value=0, ms=100)
    k.poll()
    assert not k.valid(stale)
    assert k.valid(review)
    source.now += VALID_NS
    assert not k.valid(review)
    with pytest.raises(Problem, match="localStale"):
        k.poll()
    k.close()
    assert source.closed


@pytest.mark.parametrize("action", ["overrun", "unplug", "esc", "held", "noise", "clock", "burst"])
def test_linux_input_failures_latch(source, action):
    k = LocalKey(source, "laser")
    k.connected = k.referenced = True
    if action == "overrun":
        source.key(3, 0, kind=0)
    if action == "unplug":
        source.events = lambda: (_ for _ in ()).throw(Problem("keyLost"))
    if action == "esc":
        source.key(1)
    if action == "held":
        source.key(value=2)
    if action == "noise":
        source.key(32)
    if action == "clock":
        source.now -= 1_000_000_000
    if action == "burst":
        source.pending = bytes(EVENT.size * 64)
    with pytest.raises(Problem):
        k.poll("laser")
    assert k.tripped and not k.valid(1)
    with pytest.raises(Problem, match="keyLost"):
        k.poll()


def test_only_monitored_real_keypresses_can_approve(source):
    k = LocalKey(source, "motion")
    k.connected = True
    source.key()
    source.key(value=0, ms=12)
    k.poll()
    assert not k.valid(0)
    with pytest.raises(Problem, match="isolateFirst"):
        k.consume("laser", 0, 0)


def test_disconnected_evdev_is_a_fault_even_without_new_events():
    read, write = os.pipe()
    try:
        os.set_blocking(read, False)
        key = local_key.Keyboard.__new__(local_key.Keyboard)
        key.fd = read
        assert key.events() == b""
        os.close(write)
        write = -1
        with pytest.raises(Problem, match="keyLost"):
            key.events()
    finally:
        if write >= 0:
            os.close(write)
        os.close(read)


@pytest.mark.parametrize(
    ("case", "error"),
    [
        ("ok", None),
        ("no-acl", "keyAccess"),
        ("changed", "keyUnavailable"),
        ("symlink", "keyUnavailable"),
        ("wrong-device", "keyUnavailable"),
        ("missing", "keyUnavailable"),
    ],
)
def test_keyboard_access_probe_only_uses_metadata(monkeypatch, tmp_path, case, error):
    entry = tmp_path / "event1"
    entry.mkdir()
    (entry / "dev").write_text("13:65")
    metadata = SimpleNamespace(
        st_mode=stat.S_IFLNK if case == "symlink" else stat.S_IFCHR,
        st_rdev=os.makedev(13, 66 if case == "wrong-device" else 65),
    )
    accesses = []

    def probe(path, mode):
        accesses.append((str(path), mode))
        return case != "no-acl"

    with monkeypatch.context() as patch:
        patch.setattr(
            local_key, "devices", lambda: {} if case == "missing" else {"approved": entry}
        )
        patch.setattr(local_key, "identify", lambda _: "other" if case == "changed" else "approved")
        patch.setattr(local_key.Path, "lstat", lambda p: metadata)
        patch.setattr(local_key.os, "access", probe)
        patch.setattr(local_key.os, "open", lambda *a, **k: pytest.fail("No input device may open"))
        if error:
            with pytest.raises(Problem) as failure:
                local_key.check_access("approved")
            assert failure.value.code == error
        else:
            local_key.check_access("approved")
    assert accesses == ([("/dev/input/event1", os.R_OK)] if case in {"ok", "no-acl"} else [])


def test_panel_requires_stage_freshness_and_single_use(source):
    from openlaserpi.transport.local import local_enable

    with pytest.raises(ValidationError):
        Installation.model_validate({**FILE, "panel": True})
    with pytest.raises(ValidationError):
        Installation.model_validate({**FILE, "localKey": None, "panel": "b" * 64})
    record = Installation.model_validate({**FILE, "localKey": None, "panel": True})
    assert record.method == "panel"
    assert record.binding() != Installation.model_validate(FILE).binding()
    assert "panel" not in Installation.model_validate(FILE).model_dump()
    panel = local_enable(record)
    assert isinstance(panel, gate.Panel)
    assert panel.levels is None
    review = source.now
    panel.connected = True
    assert not panel.valid(review)
    source.now += 1
    panel.poll()
    assert panel.valid(review)
    with pytest.raises(Problem, match="isolateFirst"):
        panel.consume("laser", review, 0)
    panel.consume("motion", review, 0)
    with pytest.raises(Problem, match="usbReviewExpired"):
        panel.consume("motion", review, 0)
    stale = source.now
    source.now += gate.REVIEW_NS
    assert not panel.valid(stale)
    with pytest.raises(Problem, match="localStale"):
        panel.poll()
    assert not panel.connected
