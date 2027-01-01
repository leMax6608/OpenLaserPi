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
from openlaserpi.safety.commission import settings_digest
from usb_lab import (
    ESP_NAMED,
    ESP_PROFILE,
    ESP_SETTINGS,
    MIXED,
    PROFILE,
    Lab,
    esp32_peer,
    installation,
    wait,
)

pytestmark = pytest.mark.usefixtures("collect_before_usb")

USB_JOB = b"; External test program\n" + MIXED.split(b"\n", 1)[1]
FIRST_MOVE = "G1X7Y6F600S300"


class Workshop:
    def __init__(self, lab, profile=PROFILE):
        self.lab = lab
        self.peer = lab.peer
        self.box = Mailbox()
        self.thread = threading.Thread(
            target=serve,
            args=(self.box, lab.record, profile, lab),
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

    def job(self, *, payload=USB_JOB, count=16, emitting=True):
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
        ("$G", ["[GC:G0 G54 G17 G21 G90 G94 M5 M9 T1 F0 S0]", "ok"], "usbModes"),
        ("$G", ["[GC:G0 G55 G17 G21 G90 G94 M5 M9 T0 F0 S0]", "ok"], "usbModes"),
        ("$G", ["[GC:G0 G54 G17 G21 G90 G94 M4 M9 T0 F0 S100]", "ok"], "usbModes"),
        ("?", ["<Idle|MPos:0,0,0|FS:0,0|Pn:D>"], "door"),
        ("?", ["<Idle:1|MPos:0,0,0|FS:0,0>"], "badFrame"),
        ("?", ["<Hold:3|MPos:0,0,0|FS:0,0>"], "badFrame"),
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
        if code == "usbSettings":
            assert s.box.setting_issues
            mentioned = {k for group in s.box.setting_issues.values() for k in group}
            assert data["settings"].keys() <= mentioned
        else:
            assert s.box.setting_issues is None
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
        ("stalledKey", "localStale"),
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
        elif kind == "stalledKey":

            def delayed_read():
                time.sleep(0.3)
                return b""

            s.lab.keys.events = delayed_read
        elif kind == "local":
            s.lab.keys.send(1, 1)
        elif kind == "config":
            s.lab.changed = True
        elif kind == "door":
            s.peer.extras = "|Pn:D"
        elif kind == "timeout":
            s.peer.overrides["?"] = []
        elif kind == "unplug":
            s.lab.unplug()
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
        s.job(payload=USB_JOB + b"$32=0\n")
        s.fault("afterEnd")
        assert "G21G90G17G94G54" not in s.peer.events


def test_simulation_header_reaches_the_last_gate_even_if_the_file_was_renamed():
    with workshop() as s:
        s.job(payload=MIXED)
        s.fault("simulationArtifact")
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


@contextmanager
def compatibility(fields=None, prepare=None, *, reviewed=None):
    record = installation("laser", ESP_PROFILE).model_copy(
        update={
            "settingsDigest": settings_digest(
                ESP_SETTINGS, {**ESP_NAMED, **(reviewed if reviewed is not None else fields or {})}
            ),
            "minX": 0.0,
            "minY": 0.0,
        }
    )
    lab = Lab(record)
    esp32_peer(lab.peer, fields)
    if prepare:
        prepare(lab.peer)
    shop = Workshop(lab, ESP_PROFILE)
    try:
        yield shop
    finally:
        shop.box.disconnect.set()
        if shop.box.view and shop.box.view.phase not in ("idle", "reference"):
            shop.box.abort.set()
        shop.thread.join(3)
        lab.dispose()
        assert not shop.thread.is_alive()


@pytest.mark.parametrize("end", [["ok"], ["[MSG:Program End]", "ok"]])
def test_esp32_model_checks_named_settings_and_positive_bed_before_motion(end):
    with compatibility(prepare=lambda p: p.overrides.update({"M2": end})) as s:
        s.await_state(lambda v: v.phase == "reference")
        assert [x for x in s.peer.events if x.startswith("[")] == [f"[{k}]" for k in ESP_NAMED]
        assert not any("=" in x or x.startswith(("G", "M", "$H")) for x in s.peer.events)
        home = s.perform("home")
        assert home.ctx.position == (0.0, 0.0, 0.0) and home.raw == home.ctx.position
        assert (home.ctx.width, home.ctx.height) == (380, 385)
        assert s.perform("air", enabled=True).air
        assert not s.perform("air", enabled=False).air
        s.job(payload=USB_JOB)
        result = s.await_state(lambda v: v.completed == 4)
        assert result.executed == result.accepted == result.sent == 16
        assert result.raw == (10.0, 10.0, 0.0) and result.phase == "idle"
        assert s.peer.events.count("[Radio/Mode]") == 5
        assert not any("=" in x for x in s.peer.events)


@pytest.mark.parametrize(
    ("name", "value", "code"),
    [
        ("Radio/Mode", "BT", "espRadio"),
        ("Radio/Mode", "STA", "espRadio"),
        ("Radio/Mode", "AP", "espRadio"),
        ("Spindle/Type", "PWM", "espScale"),
        ("Laser/FullPower", "0", "espFullPower"),
        ("Laser/FullPower", "255", "espFullPower"),
        ("Laser/FullPower", "1001", "espFullPower"),
        ("Laser/FullPower", "1000.000", "espReport"),
        ("Laser/FullPower", "-1", "espReport"),
        ("Spindle/PWM/Invert", "On", "espScale"),
        ("Spindle/PWM/Off", "0.1", "espScale"),
        ("Spindle/PWM/Min", "1.000", "espScale"),
        ("Spindle/PWM/Max", "20.000", "espScale"),
        ("Spindle/PWM/Frequency", "0", "espScale"),
        ("Spindle/PWM/Frequency", "2999.999", "espScale"),
        ("Spindle/PWM/Frequency", "3000.001", "espScale"),
        ("Homing/Squared", "X", "espHoming"),
        ("Homing/Cycle2", "Z", "espHoming"),
        ("Homing/Cycle0", "XYA", "espHoming"),
        ("Homing/Cycle1", "Y", "espHoming"),
        ("Homing/Cycle0", "", "espHoming"),
        ("X/Home/Mpos", "-3.000", "espHoming"),
        ("Y/Home/Mpos", "-40", "usbSettings"),
        ("Air", "0", "espAir"),
        ("Air", "502", "espAir"),
        ("Air", "150.5", "espAir"),
        ("X/Home/Mpos", "nan", "espReport"),
        ("Homing/Cycle0", "?", "espReport"),
        ("Spindle/PWM/Invert", "Off;", "espReport"),
    ],
)
def test_esp32_never_trusts_a_matching_digest_alone(name, value, code):
    changes = {name: value}
    if name == "Radio/Mode" and value == "BT":
        changes["Radio/State"] = "ON"
    with compatibility(
        changes, prepare=lambda p: p.overrides.update({"[Radio/State]OFF": ["error:3"]})
    ) as s:
        s.fault(code, stop=False)
        assert not any(line.startswith(("G", "M", "$H", "$X")) for line in s.peer.events)


def test_esp32_checks_the_actual_home_position():
    with compatibility(prepare=lambda p: setattr(p, "home", (10, 0, 0))) as s:
        s.await_state(lambda v: v.phase == "reference")
        s.box.commands.put_nowait(manual("home", s.confirm(), None))
        s.fault("positionChange")
        assert s.peer.events.count("$H") == 1
        assert not any(line.startswith(("G", "M")) for line in s.peer.events)


def test_esp32_rechecks_every_named_setting_before_dispatch():
    with compatibility() as s:
        s.await_state(lambda v: v.phase == "reference")
        s.peer.overrides["[Air]"] = ["$Air=251", "ok"]
        s.box.commands.put_nowait(manual("home", s.confirm(), None))
        s.fault("commissionChanged")
        assert "$H" not in s.peer.events


@pytest.mark.parametrize(
    "reply", [["ok"], ["$Air=4", "ok"], ["$Radio/Mode=NONE", "$Radio/Mode=NONE", "ok"]]
)
def test_esp32_exactly_one_reply_per_read(reply):
    with compatibility(prepare=lambda p: p.overrides.update({"[Radio/Mode]": reply})) as s:
        s.fault("espReport" if len(reply) <= 2 else "badFrame", stop=False)
        assert s.peer.events[-1] == "[Radio/Mode]"


def test_esp32_extension_requires_exact_declaration():
    with compatibility(
        prepare=lambda p: p.overrides.update(
            {"$I": ["[VER:1.1h.20220925:custom]", "[OPT:V,15,128]", "ok"]}
        )
    ) as s:
        s.fault("firmware", stop=False)
        assert s.peer.events == ["?", "$I"]


@pytest.mark.parametrize(
    ("driver", "feed", "power", "flag", "fault"),
    [
        ("esp", 600, 300, "S", None),
        ("esp", 600, 300, "C", "uncertain"),
        ("esp", 600, 0, "S", "uncertain"),
        ("esp", 0, 300, "S", "stationaryPower"),
        ("grbl", 600, 300, "C", None),
        ("grbl", 600, 300, "S", "uncertain"),
    ],
)
def test_live_pwm_reporting_is_specific_to_the_qualified_driver(driver, feed, power, flag, fault):
    with compatibility() if driver == "esp" else workshop(home=False) as s:
        s.await_state(lambda v: v.phase == "reference")
        s.perform("home")
        s.peer.skip = FIRST_MOVE
        s.job()
        wait(lambda: s.peer.pending)
        mpos = s.peer.coords(s.peer.position)
        s.peer.overrides["?"] = [f"<Run|MPos:{mpos}|FS:{feed},{power}|Ov:100,100,100|A:{flag}>"]
        if fault is not None:
            s.fault(fault)
        else:
            current = s.await_state(lambda v: v.spindle == power)
            assert current.feed == feed and current.phase == "running"
            s.peer.overrides.pop("?")
            s.peer.release.set()
            assert s.await_state(lambda v: v.completed == 2).executed == 16
        assert not any(line.startswith("M3") for line in s.peer.events)


def test_long_zero_power_transfer_with_the_production_serial_owner():
    """Private PTY only. The optional longer run changes the block count, never the device."""
    import os
    from statistics import median

    from openlaserpi.gcode.inspection import inspect_program

    pairs = 30_000 if os.getenv("OLP_TEST_STREAM_LONG") == "1" else 600
    payload = (
        b"G21G90G17G94G54\nM5S0\nG0X2Y2S0\n"
        + b"G1X2.1Y2F2000S0\nG1X2Y2F2000S0\n" * pairs
        + b"M5S0\nM2\n"
    )
    sha = digest(payload)
    count = 2 * pairs + 5
    with workshop(stage="motion") as s:
        ctx = s.box.view.ctx
        started = time.perf_counter()
        proof, report = inspect_program(io.BytesIO(payload), sha, ctx)
        assert proof.count == report["total"] == count and proof.marks is None
        checked = time.perf_counter()
        permission = Permit(0, 0)
        full = Operation("job", permission, ctx, payload, sha, count)
        full.verify(lambda: None)
        baseline = time.perf_counter()
        op = Operation("job", permission, ctx, payload, sha, count, program=proof)
        op.verify(lambda: None)
        compared = time.perf_counter()
        assert "G21G90G17G94G54" not in s.peer.events
        action = Operation("job", s.confirm(), ctx, payload, sha, count, program=proof)
        before = len(s.peer.events)
        queued = time.perf_counter()
        s.box.commands.put_nowait(action)
        wait(
            lambda: s.box.ended.is_set() or s.box.view.completed == 2,
            seconds=180 if pairs > 600 else 20,
        )
        elapsed = time.perf_counter() - queued
        assert not s.box.failure, s.box.failure
        assert s.box.view.sent == s.box.view.accepted == s.box.view.executed == count
        assert s.box.view.ctx.position == (2, 2, 0)
        assert s.peer.events.count("G1X2Y2F2000S0") == pairs
        assert s.peer.events.count("G1X2.1Y2F2000S0") == pairs
        assert "!" not in s.peer.events and not any(line.startswith("M4") for line in s.peer.events)
        sample = s.box.trace.snapshot()
        assert len(sample) == 96
        acks = [r.durationUs for r in sample if r.line is not None and r.reply == "ok"]
        assert acks
        print(
            f"Virtual PTY, zero power, {count} blocks, {len(payload)} bytes, "
            f"preflight {checked - started:.4f}s, standalone full reparse {baseline - checked:.4f}s, "
            f"bound verification {compared - baseline:.6f}s, elapsed {elapsed:.3f}s, "
            f"{count / elapsed:.1f} blocks/s, {s.peer.events[before:].count('?')} status requests, "
            f"last {len(acks)} file acknowledgments median {median(acks)} us"
        )


def test_review_does_not_cover_changes_to_program_or_emission_at_the_last_gate():
    from openlaserpi.gcode.inspection import inspect_program

    with workshop() as s:
        ctx = s.box.view.ctx
        proof, _ = inspect_program(io.BytesIO(USB_JOB), digest(USB_JOB), ctx)
        # Changing both the byte stream and its advertised checksum still cannot
        # substitute another program after the verified check.
        altered = USB_JOB.replace(b"S300", b"S305")
        s.box.commands.put_nowait(
            Operation("job", s.confirm(), ctx, altered, digest(altered), 16, True, program=proof)
        )
        s.fault("integrity")
        assert "G21G90G17G94G54" not in s.peer.events


def test_long_comment_only_gaps_continue_servicing_status_and_allow_abort(monkeypatch):
    from openlaserpi.gcode.inspection import inspect_program
    from openlaserpi.machine import operations

    with workshop(stage="motion") as s:
        payload = (
            b"G21 G90 G17 G94 G54\nM5 S0\n" + b"; blank\n" * 6000 + b"G1 X3 Y3 F600 S0\nM5 S0\n"
        )
        ctx = s.box.view.ctx
        proof, _ = inspect_program(io.BytesIO(payload), digest(payload), ctx)
        real = operations.parse

        def delayed(items, context):
            def slow():
                for text in items:
                    if text.startswith(";"):
                        time.sleep(0.0005)
                    yield text

            yield from real(slow(), context)

        monkeypatch.setattr(operations, "parse", delayed)
        s.box.commands.put_nowait(
            Operation("job", s.confirm(), ctx, payload, digest(payload), 4, program=proof)
        )
        wait(lambda: "M5S0" in s.peer.events)
        polls = s.peer.events.count("?")
        wait(lambda: s.box.ended.is_set() or s.peer.events.count("?") >= polls + 2)
        assert not s.box.ended.is_set()
        s.box.abort.set()
        s.fault("abortRequested")
        assert "G1X3Y3F600S0" not in s.peer.events


def test_s30_frequency_change_invalidates_review_even_between_supported_values():
    with compatibility({"Spindle/PWM/Frequency": "3000.000"}, reviewed={}) as s:
        s.fault("commissionChanged", stop=False)
        assert not any(x.startswith(("G", "M", "$H")) for x in s.peer.events)


@pytest.mark.parametrize("frequency", ["1000.000", "3000.000"])
def test_bluetooth_requires_a_fresh_off_reply_before_each_action(frequency):
    with compatibility(
        {"Radio/Mode": "BT", "Radio/State": "OFF", "Spindle/PWM/Frequency": frequency}
    ) as s:
        s.await_state(lambda v: v.phase == "reference")
        assert s.peer.events.count("[Radio/State]") == 1
        s.peer.overrides["[Radio/State]"] = ["ON", "ok"]
        s.box.commands.put_nowait(manual("home", s.confirm(), None))
        s.fault("commissionChanged")
        assert s.peer.events.count("[Radio/State]") == 2
        report = s.box.controller_check
        assert report and report["named"]["Radio/State"] == "ON"
        assert set(report["settings"]) == {30, 31, 32}
        assert "X/Home/Mpos" not in report["named"] and "Air" not in report["named"]
        assert not any("=" in x or x.startswith(("G", "M", "$H")) for x in s.peer.events)


@pytest.mark.parametrize(
    ("reply", "code"),
    [
        (["ok"], "espReport"),
        (["OFF", "ON", "ok"], "badFrame"),
        (["off", "ok"], "espReport"),
        (["$Radio/State=OFF", "ok"], "espReport"),
    ],
)
def test_bluetooth_rejects_ambiguous_radio_state(reply, code):
    with compatibility(
        {"Radio/Mode": "BT"}, prepare=lambda p: p.overrides.update({"[Radio/State]": reply})
    ) as s:
        s.fault(code, stop=False)
        assert not any("=" in x or x.startswith(("G", "M", "$H")) for x in s.peer.events)


def test_bluetooth_off_does_not_override_power_checks():
    with compatibility({"Radio/Mode": "BT", "Radio/State": "OFF", "Spindle/PWM/Invert": "On"}) as s:
        s.fault("espScale", stop=False)
        assert "$H" not in s.peer.events


@pytest.mark.parametrize("frequency", ["1000.000", "3000.000"])
def test_verified_bluetooth_off_allows_supervised_motion_on_the_virtual_controller(frequency):
    with compatibility(
        {"Radio/Mode": "BT", "Radio/State": "OFF", "Spindle/PWM/Frequency": frequency}
    ) as s:
        s.await_state(lambda v: v.phase == "reference")
        assert "$H" not in s.peer.events
        assert s.perform("home").phase == "idle"
        assert s.peer.events.count("[Radio/State]") == 2
        assert s.peer.events.count("$H") == 1
        assert not any("=" in x for x in s.peer.events)


def test_s30_open_disables_runtime_radio_and_reidentifies_before_control():
    def prepare(peer):
        def shutdown():
            peer.overrides["[Radio/State]"] = ["OFF", "ok"]
            return ["[MSG: Radio is Off]", "ok"]

        peer.overrides["[Radio/State]OFF"] = shutdown

    active = {"Radio/Mode": "BT", "Radio/State": "ON", "Spindle/PWM/Frequency": "3000.000"}
    with compatibility(active, prepare, reviewed={**active, "Radio/State": "OFF"}) as s:
        s.await_state(lambda v: v.phase == "reference")
        assert s.peer.events.count("[Radio/State]OFF") == 1
        assert s.peer.events.count("[Radio/State]") == 2
        assert s.peer.events.count("$I") == 2
        assert not any("=" in x or x.startswith(("G", "M", "$H")) for x in s.peer.events)
        s.peer.overrides["[Radio/State]"] = ["ON", "ok"]
        s.box.commands.put_nowait(manual("home", s.confirm(), None))
        s.fault("commissionChanged")
        assert s.peer.events.count("[Radio/State]OFF") == 1
        assert "$H" not in s.peer.events


@pytest.mark.parametrize("reply", [["ok"], ["error:3"], ["[MSG: Radio is Off]", "ok"]])
def test_s30_open_rejects_missing_or_ineffective_radio_shutdown(reply):
    with compatibility(
        {"Radio/Mode": "BT", "Radio/State": "ON"},
        prepare=lambda p: p.overrides.update({"[Radio/State]OFF": reply}),
        reviewed={"Radio/Mode": "BT", "Radio/State": "OFF"},
    ) as s:
        s.fault("espRadio", stop=False)
        assert s.peer.events.count("[Radio/State]OFF") == 1
        assert not any("=" in x or x.startswith(("G", "M", "$H")) for x in s.peer.events)
