"""One work-to-bed transform for the simulator and the supervised XY worker."""

import pytest
from openlaserpi.configuration.profiles import seed_profiles
from openlaserpi.core import Config, Problem
from openlaserpi.database.store import Store
from openlaserpi.gcode.model import Context, Resolution
from openlaserpi.machine.operations import Permit, manual
from openlaserpi.machine.owner import Machine
from openlaserpi.machine.travel import TravelTarget, plan_target
from pydantic import ValidationError

PHYSICAL = Context(
    position=(15.0, 25.0, 0.0),
    offset=(10.0, 20.0, 0.0),
    width=70,
    height=60,
    feed=1500,
    physical=Resolution(-100, -90, 100, 200, 1500),
)
PERMIT = Permit(1, 0)


@pytest.mark.parametrize(
    "bad",
    [
        {"x": False},
        {"y": "3"},
        {"x": 0.00001},
        {"x": float("nan")},
        {"power": 1},
        {"height": 0},
        {"width": -1},
        {"z": 1},
        {"x": -5001},
        {"width": float("inf")},
        {"width": 0.00009},
    ],
)
def test_strict_four_place_work_coordinates(bad):
    with pytest.raises(ValidationError):
        TravelTarget.model_validate({"x": 0, "y": 0, **bad})


@pytest.mark.parametrize(
    ("action", "kwargs", "error"),
    [
        ("moveTo", dict(x=5, y=5), "targetHere"),
        ("moveTo", dict(x=5.001, y=5), "usbStep"),
        ("moveTo", dict(x=-10.0001, y=5), "bounds"),
        ("moveTo", dict(x=60.0001, y=5), "bounds"),
        ("moveTo", dict(x=5, y=5, width=2), "invalid"),
        ("dryFrame", dict(x=0, y=0, width=5), "invalid"),
        ("dryFrame", dict(x=0, y=0, height=5), "invalid"),
        ("dryFrame", dict(x=0, y=0, width=0.005, height=2), "usbStep"),
        ("dryFrame", dict(x=-10, y=-20, width=70, height=60.0001), "bounds"),
        ("dryFrame", dict(x=0, y=-20, width=60.0001, height=60), "bounds"),
        ("origin", dict(x=0, y=0), "invalid"),
        ("jog", dict(x=0, y=0), "invalid"),
    ],
)
def test_outside_or_ambiguous_request_is_refused_before_sending(action, kwargs, error):
    with pytest.raises(Problem, match=error):
        manual(action, PERMIT, PHYSICAL, target=TravelTarget(**kwargs))


def test_boundary_path_is_absolute_work_xy_with_no_rapid_or_power():
    target = TravelTarget(x=-10, y=-20, width=70, height=60)
    operation = manual("dryFrame", PERMIT, PHYSICAL, target=target, speed=345.67)
    assert not operation.emitting and operation.mode == "motion"
    assert operation.content.decode().splitlines() == [
        "G21G90G17G94G54",
        "M5S0",
        "G1X-10Y-20F345.67S0",
        "G1X60Y-20F345.67S0",
        "G1X60Y40F345.67S0",
        "G1X-10Y40F345.67S0",
        "G1X-10Y-20F345.67S0",
    ]
    blocks = list(operation.blocks(lambda: None))
    assert all(not b.pwm and not b.air for b in blocks)
    assert [b.end for b in blocks[2:]] == plan_target("dryFrame", PHYSICAL, target)


def test_precise_move_preserves_work_origin_and_refuses_excess_feed():
    t = TravelTarget(x=-1.375, y=15.1234)
    op = manual("moveTo", PERMIT, PHYSICAL, target=t, speed=1500)
    assert op.content.endswith(b"G1X-1.375Y15.1234F1500S0\n")
    assert list(op.blocks(lambda: None))[-1].end == pytest.approx((8.625, 35.1234, 0))
    with pytest.raises(Problem, match="feed"):
        manual("moveTo", PERMIT, PHYSICAL, target=t, speed=1501)


async def test_simulator_moves_in_work_coordinates_and_preserves_nonzero_offset(tmp_path):
    db = Store(tmp_path)
    seed_profiles(db)
    m = Machine(db, Config(tmp_path, tmp_path, simulation_rate=90))
    try:
        m.control("moveTo", "test", target=TravelTarget(x=10, y=20))
        await m.task
        m.control("origin", "test")
        m.control("dryFrame", "test", target=TravelTarget(x=-2.25, y=3.25, width=8, height=9))
        await m.task
        state = m.snapshot()
        assert state["state"] == "idle" and state["position"] == (7.75, 23.25, 0)
        assert tuple(state["work"]) == (-2.25, 3.25, 0)
        assert state["offset"] == (10, 20, 0)
        with pytest.raises(Problem, match="bounds"):
            m.control("moveTo", "test", target=TravelTarget(x=-10.001, y=0))
        assert not m.run
    finally:
        db.close()
