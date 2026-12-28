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
