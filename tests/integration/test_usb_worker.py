"""Exercise the actual worker and PySerial with a disposable operating-system PTY."""

import io
import threading
import time
from contextlib import contextmanager

import pytest
from openlaserpi.core import Problem, digest
from openlaserpi.gcode.model import Context, Resolution
from openlaserpi.gcode.parser import parse
from openlaserpi.machine.operations import Operation, Permit, manual
from openlaserpi.machine.usb import Mailbox, serve
from usb_lab import MIXED, PROFILE, Lab, installation, wait

FIRST_MOVE = "G1X7Y6F600S300"


class Workshop:
    def __init__(self, lab):
        self.lab = lab
        self.peer = lab.peer
        self.box = Mailbox()
        self.thread = threading.Thread(
            target=serve,
            args=(self.box, lab.record, PROFILE, lab),
            kwargs={"settle": 0.0},
            daemon=True,
        )
        self.thread.start()

    def await_state(self, predicate):
        wait(lambda: self.box.ended.is_set() or self.box.view and predicate(self.box.view))
        assert not self.box.failure, (self.box.failure, self.peer.events[-8:])
        assert self.box.view and predicate(self.box.view)
        return self.box.view

    def confirm(self):
        at = time.monotonic_ns()
        self.box.requested = at
        self.lab.keys.click()
        view = self.await_state(lambda v: v.confirmation == at)
        return Permit(at, view.generation)

    def perform(self, action, **kw):
        view = self.box.view
        self.box.commands.put_nowait(manual(action, self.confirm(), view.ctx, **kw))
        return self.await_state(lambda v: v.completed == view.completed + 1)

    def job(self, *, payload=MIXED, count=16, emitting=True):
        self.box.commands.put_nowait(
            Operation(
                "job", self.confirm(), self.box.view.ctx, payload, digest(payload), count, emitting
            )
        )

    def fault(self, code, *, stop=True):
        assert self.box.ended.wait(4)
        assert self.box.failure == code, (self.box.failure, self.peer.events[-9:])
        if stop:
            wait(lambda: self.peer.events[-2:] == ["!", "\x18"])
        assert self.peer.events.count("~") == 0


@contextmanager
def workshop(*, stage="laser", ready=True, home=True, prepare=None):
    lab = Lab(installation(stage))
    if prepare:
        prepare(lab.peer)
    shop = Workshop(lab)
    try:
        if ready:
            shop.await_state(lambda v: v.phase == "reference")
            assert shop.peer.events[:7] == ["?", "$I", "$N", "$$", "$G", "$#", "?"]
            assert not shop.box.view.ctx
            assert not any(line.startswith(("G", "M", "$H")) for line in shop.peer.events)
            if home:
                shop.perform("home")
        yield shop
    finally:
        shop.box.disconnect.set()
        if shop.box.view and shop.box.view.phase not in ("idle", "reference"):
            shop.box.abort.set()
        shop.thread.join(3)
        lab.dispose()
        assert not shop.thread.is_alive()


def test_motion_origin_frame_air_and_work_positions_with_negative_machine_space():
    with workshop(stage="motion") as s:
        assert s.box.view.ctx.position == (1, 1, 0) and s.box.view.raw == (-99, -99, 0)
        step = s.perform("jog", axis="Y", delta=3.5, speed=120)
        assert "G1X1Y4.5F120S0" in s.peer.events
        assert step.ctx.position == (1, 4.5, 0)
        origin = s.perform("origin")
        assert origin.ctx.offset == step.ctx.position
        assert "G92X0Y0" in s.peer.events
        frame = s.perform("frame", bounds=[2, 2, 12, 30])
        assert frame.ctx.position == (2, 2, 0)
        assert s.perform("return").ctx.position == origin.ctx.offset
        assert s.perform("air", enabled=True).air
        assert not s.perform("air", enabled=False).air
        assert not any(line.startswith(("M3", "M4", "$X", "G10")) for line in s.peer.events)
        s.box.disconnect.set()
        assert s.box.ended.wait(1) and not s.box.failure
        assert "!" not in s.peer.events


def test_last_ack_is_not_complete_until_a_new_idle_after_fence():
    with workshop() as s:
        s.peer.skip = "G4 P0.01"
        s.job()
        blocked = s.await_state(lambda v: v.phase == "draining" and v.accepted == 16)
        assert blocked.sent == 16 and blocked.executed == 0 and blocked.completed == 1
        wait(lambda: s.peer.pending)
        s.peer.release.set()
        end = s.await_state(lambda v: v.completed == 2)
        assert end.phase == "idle" and end.executed == 16 and end.ctx.position == (10, 10, 0)
        assert (
            s.peer.events[-5:] == ["G4 P0.01", "?", "$G", "$#", "?"] or "$G" in s.peer.events[-6:]
        )


def test_pause_waits_for_hold_zero_and_requires_a_new_physical_confirmation():
    with workshop() as s:
        s.peer.skip = FIRST_MOVE
        s.job()
        wait(lambda: s.peer.pending)
        s.box.pause.set()
        held = s.await_state(lambda v: v.phase == "paused")
        assert held.sent == 5 and held.accepted == 4 and not held.executed
        assert s.peer.events.count("!") == 1 and "~" not in s.peer.events
        permit = s.confirm()
        s.box.resume.put_nowait(permit)
        wait(lambda: "~" in s.peer.events)
        s.peer.release.set()
        assert s.await_state(lambda v: v.completed == 2).executed == 16


@pytest.mark.parametrize(
    ("line", "answer", "code"),
    [
        ("$I", ["[VER:1.1h.20190826:]", "[OPT:V,15,128]", "ok"], "firmware"),
        ("$I", ["[VER:1.1h.20190825:]", "[FIRMWARE:grblHAL]", "[OPT:V,15,128]", "ok"], "firmware"),
        ("$N", ["$N0=G1 X1", "$N1=", "ok"], "usbStartup"),
        ("$N", ["$N0=", "ok"], "usbStartup"),
        ("$G", ["[GC:G0 G55 G17 G21 G90 G94 M5 M9 T0 F0 S0]", "ok"], "usbModes"),
        ("$G", ["[GC:G0 G54 G17 G21 G90 G94 M4 M9 T0 F0 S100]", "ok"], "usbModes"),
        ("?", ["<Idle|MPos:0,0,0|FS:0,0|Pn:D>"], "door"),
        ("?", ["<Idle|MPos:0,0,0|FS:0,0|Pn:X>"], "unsafeState"),
        ("?", ["<Idle|MPos:0,0,0|FS:0,0|Ov:100,100,150>"], "usbOverride"),
        ("?", ["<Idle|MPos:0,0,0|F:0>"], "reportIncomplete"),
        ("?", ["<Alarm|MPos:0,0,0|FS:0,0>"], "uncertain"),
        ("$#", ["[G54:0,0,0]", "[TLO:0]", "[G92:0,0,0]", "ok"], "usbModes"),
    ],
)
def test_unqualified_identification_never_writes_a_control_command(line, answer, code):
    with workshop(ready=False, prepare=lambda p: p.overrides.update({line: answer})) as s:
        s.fault(code, stop=False)
        assert set(s.peer.events) <= {"?", "$I", "$N", "$$", "$G", "$#"}


@pytest.mark.parametrize(
    ("data", "code"),
    [
        ({"settings": {32: 0}}, "usbSettings"),
        ({"settings": {30: 255}}, "usbSettings"),
        ({"settings": {31: 5}}, "usbSettings"),
        ({"settings": {13: 1}}, "usbSettings"),
        ({"settings": {130: 80}}, "usbSettings"),
        ({"settings": {22: 0}}, "usbSettings"),
        ({"settings": {110: 7000}}, "usbSettings"),
        ({"settings": {3: 1}}, "commissionChanged"),
    ],
)
def test_changed_configuration_rechecked_before_every_action(data, code):
    with workshop() as s:
        s.peer.settings.update(data["settings"])
        s.job()
        s.fault(code)
        assert "G21G90G17G94G54" not in s.peer.events


@pytest.mark.parametrize(
    ("kind", "code"),
    [
        ("alarm", "alarm"),
        ("reset", "reset"),
        ("controller", "controllerError"),
        ("early", "badFrame"),
        ("malformed", "badFrame"),
        ("door", "door"),
        ("local", "localStop"),
        ("config", "commissionChanged"),
        ("abort", "abortRequested"),
        ("lostKey", "keyLost"),
        ("timeout", "timeout"),
        ("unplug", "linkLost"),
    ],
)
def test_active_failures_never_advance_or_restart(kind, code):
    with workshop() as s:
        s.peer.skip = FIRST_MOVE
        s.job()
        wait(lambda: s.peer.pending)
        if kind == "abort":
            s.box.abort.set()
        elif kind == "lostKey":
            s.lab.keys.close()
        elif kind == "local":
            s.lab.keys.send(1, 1)
        elif kind == "config":
            s.lab.changed = True
        elif kind == "door":
            s.peer.extras = "|Pn:D"
        elif kind == "timeout":
            s.peer.overrides["?"] = []
        elif kind == "unplug":
            s.lab.link.close()
        else:
            replies = {
                "alarm": ["ALARM:1", "ok"],
                "reset": ["Grbl 1.1h [test]"],
                "controller": ["error:2"],
                "early": ["ok", "ok"],
                "malformed": ["B" * 520],
            }
            s.peer.send(*replies[kind])
        s.fault(code, stop=kind != "unplug")
        assert "G1X7Y10F600S300" not in s.peer.events


def test_no_motion_if_button_is_missing_or_stale():
    with workshop() as s:
        s.box.commands.put_nowait(
            manual("jog", Permit(time.monotonic_ns(), 0), s.box.view.ctx, delta=2)
        )
        s.fault("localConfirm")
        assert "G1X3Y1F600S0" not in s.peer.events


def test_motion_only_rig_refuses_powered_job():
    with workshop(stage="motion") as s:
        s.job()
        s.fault("isolateFirst")
        assert not any(line.startswith(("M4", "G1")) for line in s.peer.events)


def test_late_invalid_block_prevents_any_job_output():
    with workshop() as s:
        s.job(payload=MIXED + b"$32=0\n")
        s.fault("afterEnd")
        assert "G21G90G17G94G54" not in s.peer.events


def test_failed_final_position_does_not_count_as_completed():
    with workshop() as s:
        s.peer.shift = 0.1
        s.job()
        s.fault("positionChange")
        assert s.box.view.completed == 1


@pytest.mark.parametrize(
    "line",
    [
        "G20",
        "G91",
        "M3 S10",
        "G2 X12 I1",
        "G1 X10.0001 S200",
        "G1 X11 S1.1",
        "G0 X20 S999",
        "G3 R1 X12",
        "G4 P2",
        "G1 X10.0000001",
    ],
)
def test_narrow_physical_subset(line):
    ctx = Context(physical=Resolution(0, 0, 250, 250, 6000))
    with pytest.raises(Problem):
        list(
            parse(
                io.StringIO("G21 G90\nG0X10Y10\nM4S0\nG1X10Y10F600S0\n" + line + "\nM5S0\nM2\n"),
                ctx,
            )
        )


def test_manual_bounds_before_command_enqueue():
    ctx = Context(physical=Resolution(0, 0, 250, 250, 6000))
    for action, options in [
        ("jog", {"axis": "X", "delta": -1}),
        ("jog", {"axis": "Z", "delta": 1}),
        ("jog", {"axis": "X", "delta": 0.0001}),
        ("frame", {"bounds": [0, 0, 500, 500]}),
    ]:
        with pytest.raises(Problem):
            manual(action, Permit(1, 0), ctx, **options)


def test_firmware_hold_requires_an_actual_stopped_report_before_resume():
    with workshop() as s:
        s.peer.skip = FIRST_MOVE
        s.job()
        wait(lambda: s.peer.pending)
        s.box.pause.set()
        held = s.await_state(lambda v: v.phase == "paused")
        assert held.controller == "Hold" and not held.spindle and not held.feed
        s.peer.state = "Run"
        s.fault("uncertain")


def test_a_fresh_key_is_required_even_after_a_normal_hold():
    with workshop() as s:
        s.peer.skip = FIRST_MOVE
        s.job()
        wait(lambda: s.peer.pending)
        s.box.pause.set()
        s.await_state(lambda v: v.phase == "paused")
        s.box.resume.put_nowait(Permit(time.monotonic_ns(), 0))
        s.fault("localConfirm")


def test_unsolicited_idle_ack_before_start_is_not_a_command_credit():
    with workshop() as s:
        s.peer.send("ok")
        s.fault("badFrame")
        assert not any(line.startswith("G") for line in s.peer.events)


def test_startup_homing_lock_requires_banner_and_explicit_home():
    lab = Lab()
    lab.peer.state = "Alarm"
    lab.peer.send("", "Grbl 1.1h ['$' for help]", "[MSG:'$H'|'$X' to unlock]")
    box = Mailbox()
    thread = threading.Thread(
        target=serve, args=(box, lab.record, PROFILE, lab), kwargs={"settle": 0.2}, daemon=True
    )
    thread.start()
    try:
        wait(lambda: box.view or box.failure)
        assert not box.failure and box.view.controller == "Alarm"
        assert not any(line in ("$H", "$X") for line in lab.peer.events)
        at = time.monotonic_ns()
        box.requested = at
        lab.keys.click()
        wait(lambda: box.view.confirmation == at)
        box.commands.put_nowait(manual("home", Permit(at, 0), None))
        wait(lambda: box.view.completed == 1 or box.failure)
        assert not box.failure and box.view.ctx.position == (1, 1, 0)
        assert lab.peer.events.count("$H") == 1 and "$X" not in lab.peer.events
    finally:
        box.disconnect.set()
        thread.join(2)
        lab.dispose()
