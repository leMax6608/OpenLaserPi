"""Verify response ordering on a private PTY and the bounded virtual planner."""

import asyncio
import os
import time
from collections import deque
from contextlib import contextmanager

import pytest
import serial
from openlaserpi.configuration.profiles import seed_profiles
from openlaserpi.controllers.dialogue import MAX_REPLIES, Dialogue
from openlaserpi.controllers.grbl import DRAIN, HOLD, RESET, RESUME, STATUS, Grbl
from openlaserpi.controllers.simulator import VirtualSerial
from openlaserpi.core import Config, Problem
from openlaserpi.database.store import Store
from openlaserpi.gcode.model import Block, Context
from openlaserpi.gcode.parser import parse
from openlaserpi.machine.owner import Machine, Run

IDLE = b"<Idle|MPos:0,0,0|FS:0,0>\r\n"
ACTIVE = b"<Run|MPos:0,0,0|FS:20,0>\r\n"
OK = b"ok\r\n"
ENDING = b"[MSG:Pgm End]\r\n"
SUPERVISED_HOLD = b"<Hold:0|MPos:0,0,0|FS:0,0>\r\n"
ENDPOINT = (0, 0, 0)


@contextmanager
def temporary_link():
    import pty

    master, slave = pty.openpty()
    try:
        # Never accept a device or port provided by the test environment.
        with serial.Serial(os.ttyname(slave), 115200, timeout=0.1, exclusive=True) as link:
            yield master, link
    finally:
        os.close(slave)
        os.close(master)


@pytest.mark.skipif(os.name != "posix", reason="POSIX PTY")
def test_separate_program_reply_dwell_and_explicit_post_drain_status():
    with temporary_link() as (peer, wire):
        dialogue = Dialogue(Grbl())
        for command, push, terminal in (
            (b"G21G90M5\n", ACTIVE, False),
            (b"M30\n", ENDING + IDLE, True),
            (DRAIN, IDLE, False),
        ):
            assert wire.write(command) == len(command)
            assert os.read(peer, 100) == command
            for chunk in (push[:7], push[7:], b"o", b"k\r\n"):
                os.write(peer, chunk)
            dialogue.acknowledge(wire.readline, held=False, program_end=terminal)
        assert not wire.in_waiting
        wire.write(STATUS)
        assert os.read(peer, 100) == STATUS
        os.write(peer, IDLE)
        dialogue.final_status(wire.readline(), ENDPOINT)


@pytest.mark.skipif(os.name != "posix", reason="POSIX PTY")
@pytest.mark.parametrize(
    "extra,reason",
    [
        (b"", "timeout"),
        (b"ALARM:1\r\n", "alarm"),
        (b"error:9\r\n", "controllerError"),
        (b"Grbl 1.1h [test]\r\n", "reset"),
        (b"o", "badFrame"),
    ],
)
def test_unsolicited_idle_never_proves_acceptance(extra, reason):
    with temporary_link() as (peer, wire):
        assert wire.write(DRAIN) == len(DRAIN)
        assert os.read(peer, 100) == DRAIN
        os.write(peer, IDLE + extra)
        with pytest.raises(Problem, match=reason):
            Dialogue(Grbl()).acknowledge(wire.readline, held=False)


@pytest.mark.parametrize(
    "frames,reason",
    [
        ([IDLE] * MAX_REPLIES + [OK], "timeout"),
        ([ENDING, OK], "badFrame"),
        ([SUPERVISED_HOLD, OK], "uncertain"),
        ([b"<Idle|MPos:0,0,0|FS:1,0>", OK], "uncertain"),
        ([b"<Alarm|MPos:0,0,0>", OK], "alarm"),
        ([b"<Door:0|MPos:0,0,0>", OK], "door"),
        ([b"<Run|MPos:0,0,0|Pn:D>", OK], "door"),
        ([b"<Run|MPos:0,0,0|Pn:X>", OK], "unsafeState"),
        ([b"[MSG:Check Door]", OK], "door"),
        ([b"ALARM:3", OK], "alarm"),
        ([b"[MSG:'$H'|'$X' to unlock]", OK], "alarm"),
        ([b"[MSG:Check Limits]", OK], "alarm"),
        ([b"[MSG:Reset to continue]", OK], "alarm"),
        ([b"[MSG:Restoring spindle]", OK], "unsafeState"),
        ([b"[MSG:Unknown]", OK], "badFrame"),
        ([b"$30=1000", OK], "badFrame"),
    ],
)
def test_invalid_or_dangerous_push_stops_before_a_late_ack(frames, reason):
    incoming = deque(frames)
    with pytest.raises(Problem, match=reason):
        Dialogue(Grbl()).acknowledge(lambda size: incoming.popleft(), held=False)
    assert incoming[-1] == OK


@pytest.mark.parametrize("code", ["M2", "N50 M30", "m02"])
async def test_terminal_message_is_expected_only_on_explicit_program_end(code):
    blocks = list(parse(["G21 G90 G0 X1", "M5", code], Context()))
    assert [b.program_end for b in blocks] == [False, False, True]
    wire = VirtualSerial()
    wire.reply = ENDING + OK
    await wire.accept(blocks[-1])
    wire.reply = OK
    await wire.drain()
    wire.reply = ENDING + ENDING + OK
    with pytest.raises(Problem, match="badFrame"):
        await wire.accept(blocks[-1])


async def test_stale_and_duplicate_acknowledgments_cannot_be_reused():
    wire = VirtualSerial()
    block = Block(1, "M5", ENDPOINT, ENDPOINT)
    wire.push(OK)
    with pytest.raises(Problem, match="badFrame"):
        await wire.accept(block)
    assert not wire.tx
    wire.reply = OK + OK
    with pytest.raises(Problem, match="badFrame"):
        await wire.accept(block)
    assert wire.active is None
    wire.reply = ACTIVE + IDLE + OK
    await wire.accept(block)
    assert wire.active is None
    wire.reply = OK
    await wire.drain()


class ObservedSerial(VirtualSerial):
    def __init__(self):
        super().__init__()
        self.sent = asyncio.Event()
        self.accepted = asyncio.Event()

    async def accept(self, block):
        self.sent.set()
        await super().accept(block)
        self.accepted.set()


@pytest.fixture
def machine(tmp_path):
    db = Store(tmp_path)
    seed_profiles(db)
    try:
        owner = Machine(db, Config(tmp_path, tmp_path))
        owner.wire = ObservedSerial()
        yield owner
    finally:
        db.close()


async def started(machine, *, at_boundary=False):
    block = Block(1, "G1 X20 F60", ENDPOINT, (20, 0, 0), 60, 0)
    run = Run("job", "one", "Pause", 1, 20, time.monotonic())
    machine.start(run, [block])
    if not at_boundary:
        await asyncio.wait_for(machine.wire.accepted.wait(), 1)
    machine.control("pause", "test")
    return run


@pytest.mark.parametrize("at_boundary", [True, False])
@pytest.mark.parametrize(
    "raw,reason", [(b"ALARM:2", "alarm"), (b"Grbl 1.1h", "reset"), (b"[MSG:Check Door]", "door")]
)
async def test_fault_during_hold_is_seen_without_resume(machine, at_boundary, raw, reason):
    run = await started(machine, at_boundary=at_boundary)
    task = machine.task
    wire = machine.wire
    wire.push(SUPERVISED_HOLD)
    wire.push(raw)
    await asyncio.wait_for(task, 1.0)
    assert run.executed == 0 and machine.fault == reason
    assert machine.run is None and not machine.normal_pause
    assert RESUME not in wire.tx and list(wire.tx)[-2:] == [HOLD, RESET]
    with pytest.raises(Problem):
        machine.control("resume", "test")


async def test_resume_racing_with_alarm_stops_before_transmitting(machine):
    await started(machine)
    task = machine.task
    wire = machine.wire
    wire.push(b"ALARM:2")
    with pytest.raises(Problem, match="alarm"):
        machine.control("resume", "test")
    await asyncio.gather(task, return_exceptions=True)
    assert RESUME not in wire.tx
    assert machine.state == "alarm" and machine.fault == "alarm"


async def test_delayed_ack_can_be_held_before_motion(machine):
    wire = machine.wire
    wire.delay = 0.05
    block = Block(1, "G1 X5 F600", ENDPOINT, (5, 0, 0), 600, 0)
    run = Run("job", "one", "Pause", 1, 0.5, time.monotonic())
    machine.start(run, [block])
    await asyncio.wait_for(wire.sent.wait(), 1)
    machine.control("pause", "test")
    wire.push(SUPERVISED_HOLD)
    await asyncio.wait_for(wire.accepted.wait(), 1)
    assert wire.position == ENDPOINT and run.executed == 0
    machine.control("resume", "test")
    await asyncio.wait_for(machine.task, 2)
    assert machine.fault is None and run.executed == 1 and wire.position == block.end


@pytest.mark.parametrize("kind", ["short", "lost", "write-error"])
@pytest.mark.parametrize(
    "action,signal", [("pause", HOLD), ("resume", RESUME), ("abort", HOLD), ("abort", RESET)]
)
async def test_uncertain_signal_never_exposes_idle_or_allows_resume(machine, action, signal, kind):
    outcomes = []
    machine.finished = lambda run, state, error: outcomes.append((state, error))
    wire = machine.wire
    await started(machine)
    if action == "pause":
        machine.control("resume", "test")
    task = machine.task
    original = wire.write
    sent = []

    def unreliable(payload):
        sent.append(payload)
        if payload == signal:
            if kind == "write-error":
                raise OSError("Unwritable test link")
            if kind == "lost":
                wire.close()
                raise Problem("linkLost")
            return 0
        return original(payload)

    wire.write = unreliable
    with pytest.raises(Problem, match="uncertain") as err:
        machine.control(action, "test")
    assert err.value.status == 503
    await asyncio.gather(task, return_exceptions=True)
    assert machine.state == "unknown" and machine.fault == "uncertain"
    assert not machine.normal_pause and machine.run is None
    assert machine.snapshot()["position"] is None
    assert not wire.open
    assert outcomes == [("failed", "uncertain")]
    if kind != "lost":
        assert RESET in sent
    with pytest.raises(Problem):
        machine.control("resume", "test")
    with pytest.raises(Problem):
        machine.control("connect", "test")
    machine.control("recover", "test")
    assert machine.state == "disconnected" and not machine.wire
    machine.control("connect", "test")
    assert machine.state == "idle" and not machine.wire.tx


async def test_idle_console_cannot_discard_pending_alarm(machine):
    machine.wire.push(b"ALARM:1")
    with pytest.raises(Problem, match="alarm"):
        machine.console("?")
    assert machine.state == "alarm"
    assert machine.run is None
    assert list(machine.wire.tx) == [HOLD, RESET]
