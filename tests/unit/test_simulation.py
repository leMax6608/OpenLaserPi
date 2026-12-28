import asyncio
import time

import pytest
from openlaserpi.configuration.profiles import seed_profiles
from openlaserpi.controllers.grbl import DRAIN, HOLD, RESET, STATUS
from openlaserpi.controllers.simulator import VirtualSerial
from openlaserpi.core import Config, Problem
from openlaserpi.database.store import Store
from openlaserpi.gcode.model import Block
from openlaserpi.machine.owner import Machine, Run


def test_flow_control():
    serial = VirtualSerial()
    for _ in range(30):
        serial.write(b"G0 X0\n")
    with pytest.raises(Problem, match="plannerBusy"):
        serial.write(b"G0 X1\n")


async def test_sent_accepted_and_executed_are_distinct(tmp_path):
    db = Store(tmp_path)
    seed_profiles(db)
    m = Machine(db, Config(tmp_path, tmp_path, simulation_rate=30))
    m.wire.delay = 0.05
    run = Run("job", "1", "demo", 1, 3, time.monotonic())
    block = Block(1, "G1 X30 F600", (0, 0, 0), (30, 0, 0), 600, 400)
    m.start(run, [block])
    task = m.task
    await asyncio.sleep(0.01)
    assert (run.sent, run.accepted, run.executed) == (1, 0, 0)
    await asyncio.sleep(0.06)
    assert (run.sent, run.accepted, run.executed) == (1, 1, 0)
    assert m.wire.pwm == 400
    m.control("pause", "test")
    pos = m.wire.position
    await asyncio.sleep(0.05)
    assert pos == m.wire.position and m.wire.pwm == 0
    m.control("resume", "test")
    await task
    assert run.executed == 1 and m.state == "idle"
    assert list(m.wire.tx)[-2:] == [DRAIN, STATUS]
    db.close()


@pytest.mark.parametrize(
    "reply,code",
    [
        (b"ALARM:3", "alarm"),
        (b"error:20", "controllerError"),
        (b"Grbl 1.1h", "reset"),
        (b"???", "badFrame"),
    ],
)
async def test_fault_attempts_stop(tmp_path, reply, code):
    db = Store(tmp_path)
    seed_profiles(db)
    m = Machine(db, Config(tmp_path, tmp_path))
    m.wire.reply = reply
    m.control("jog", "test", delta=10)
    await m.task
    assert list(m.wire.tx)[-2:] == [HOLD, RESET]
    assert m.fault == code and m.run is None
    db.close()


@pytest.mark.parametrize("fail", [False, True])
async def test_last_ack_is_not_a_completion_or_a_new_pause(tmp_path, fail):
    db = Store(tmp_path)
    seed_profiles(db)
    m = Machine(db, Config(tmp_path, tmp_path))
    outcomes = []
    m.finished = lambda run, result, error: outcomes.append((result, error))
    started = asyncio.Event()
    release = asyncio.Event()
    drain = m.wire.drain

    async def delayed():
        started.set()
        await release.wait()
        if fail:
            raise TimeoutError
        await drain()

    m.wire.drain = delayed
    run = Run("job", "sample", "fence", 1, 0, time.monotonic())
    m.start(run, [Block(1, "M5", (0, 0, 0), (0, 0, 0))])
    task = m.task
    await asyncio.wait_for(started.wait(), 2)
    try:
        job = m.snapshot()["job"]
        assert job["accepted"] == job["executed"] == 1
        assert job["draining"] and job["progress"] < 100 and not outcomes
        with pytest.raises(Problem, match="unsafeState"):
            m.control("pause", "test")
    finally:
        release.set()
        await task
        db.close()
    assert outcomes == ([("failed", "timeout")] if fail else [("completed", None)])


def test_progress_does_not_round_to_completion():
    run = Run("job", "sample", "long", 250_000, 900, time.monotonic(), executed=249_999)
    assert run.public(1)["progress"] == 99.99


async def test_job_parser_runs_off_the_command_loop_and_cancels(tmp_path):
    import threading

    db = Store(tmp_path)
    seed_profiles(db)
    m = Machine(db, Config(tmp_path, tmp_path))
    started = threading.Event()
    finished = threading.Event()
    release = threading.Event()
    loop_thread = threading.get_ident()

    def slow():
        assert threading.get_ident() != loop_thread
        started.set()
        release.wait(5)
        finished.set()
        yield Block(1, "G0 X20", (0, 0, 0), (20, 0, 0), 600)

    try:
        m.start(Run("job", "sample", "test", 1, 2, time.monotonic()), slow())
        task = m.task
        assert await asyncio.to_thread(started.wait, 2)
        m.control("abort", "test")
        assert m.state == "idle" and not finished.is_set()
        release.set()
        await asyncio.gather(task, return_exceptions=True)
        assert await asyncio.to_thread(finished.wait, 2)
        assert m.wire.position == (0, 0, 0)
        assert list(m.wire.tx) == [HOLD, RESET]
    finally:
        release.set()
        db.close()


@pytest.mark.parametrize(
    "frame",
    [
        b"<Idle|MPos:0,0,0>",
        b"<Idle|MPos:2,2,2|FS:0,0>",
        b"<Idle|MPos:0,0,0|FS:0,4>",
        b"<Idle|MPos:0,0,0|FS:5,0>",
        b"<Idle|MPos:0,0,0|FS:0,0|Pn:D>",
        b"<Idle|MPos:0,0,0|FS:0,0|A:S>",
        b"<Hold:0|MPos:0,0,0|FS:0,0>",
    ],
)
async def test_drain_requires_consistent_explicit_final_status(frame):
    class Wire(VirtualSerial):
        def write(self, payload):
            if payload == STATUS:
                self.frames.append(frame)
                return len(payload)
            return super().write(payload)

    with pytest.raises(Problem, match="uncertain"):
        await Wire().drain()


async def test_periodic_checkpoint_is_bounded_and_excludes_pauses(tmp_path):
    from io import BytesIO

    from openlaserpi.authentication.service import Login
    from openlaserpi.service import Service

    svc = Service(Config(tmp_path, tmp_path))
    try:
        import secrets

        login = Login(name="Tester", password=secrets.token_urlsafe(16))
        key = svc.auth.add(login, await svc.auth.hash_new(login), "operator", "en")
        who = svc.auth.authenticate(svc.auth.issue(key, "session", "", 60))
        job = await svc.library.add("test.nc", "", BytesIO(b"G21 G90 G0 X5"), who)
        key = svc.jobs.queue(job["id"], "test")["id"]
        run = Run("job", key, "test", 2, 60, time.monotonic())
        pause = asyncio.Event()

        async def hold():
            pause.set()
            await asyncio.sleep(10)

        svc.machine.wire.drain = hold
        svc.machine.start(
            run, [Block(1, "G0 X0", (0, 0, 0), (0, 0, 0)), Block(2, "M5", (0, 0, 0), (0, 0, 0))]
        )
        await asyncio.wait_for(pause.wait(), 1)
        svc.jobs.save_progress()
        assert svc.jobs.job(key)["executed"] == 0
        run.started -= 32
        run.paused_at = time.monotonic()
        svc.jobs.save_progress()
        assert svc.jobs.job(key)["executed"] == 0
        run.paused_at = 0
        svc.jobs.save_progress()
        assert svc.jobs.job(key)["executed"] == 2
        last = svc.jobs.last_checkpoint
        svc.jobs.save_progress()
        assert last and last == svc.jobs.last_checkpoint
    finally:
        await svc.close()
