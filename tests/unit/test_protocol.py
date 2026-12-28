import pytest
from openlaserpi.configuration.profiles import Profile, builtin_profiles
from openlaserpi.controllers.fluidnc import FluidNC
from openlaserpi.controllers.grbl import Grbl
from openlaserpi.controllers.grblhal import GrblHAL
from openlaserpi.core import Problem
from openlaserpi.safety.policy import Policy, State
from pydantic import ValidationError


def test_positions_and_offset_cache():
    grbl = Grbl()
    report = grbl.parse(b"<Idle|MPos:30,21,0|FS:0,0|WCO:2,3,0>").value
    assert report.work == (28, 18, 0)
    hold = grbl.parse(b"<Hold:0|WPos:14,3,-1|FS:100,18|Pn:D|A:SF>").value
    assert hold.machine == (16, 6, -1) and hold.substate == 0
    assert hold.pins == "D" and hold.accessories == "SF"
    assert hold.feed == 100 and hold.spindle == 18
    assert grbl.parse(b"Grbl 1.1h ['$' for help]").kind == "reset"
    assert grbl.parse(b"<Idle|MPos:30,21,0>").value.work is None


@pytest.mark.parametrize(
    "line",
    [
        b"ok:1",
        b"OK",
        b"ok\x00",
        b"\x80",
        b"x" * 513,
        b"<Idle>",
        b"<Hold:bad|MPos:1,2,3>",
        b"<Run|MPos:0,0,0|WPos:0,0,0>",
        b"<Door|WPos:0,1,inf>",
        b"<Idle|MPos:1,1,1|FS:3>",
        b"<Idle|MPos:0,1,2|MPos:1,2,3>",
    ],
)
def test_malformed(line):
    with pytest.raises(Problem, match="badFrame"):
        Grbl().parse(line)


@pytest.mark.parametrize(
    "line,kind,value",
    [
        (b"ok\r\n", "ack", None),
        (b"ALARM:1", "alarm", 1),
        (b"error:20", "error", 20),
        (b"$30=1000", "setting", (30, 1000)),
        (b"[MSG:Door]", "message", "[MSG:Door]"),
    ],
)
def test_wire_events(line, kind, value):
    event = Grbl().parse(line)
    assert (event.kind, event.value) == (kind, value)


def test_adapters():
    assert Grbl().identify(["[VER:1.1h.20190825:]"])
    assert not Grbl().identify(["[VER:1.1h.20190825:]", "[FIRMWARE:grblHAL]"])
    assert GrblHAL().identify(["[FIRMWARE:grblHAL]"])
    assert FluidNC().identify(["[VER:3.7.0:FluidNC]"])
    assert not FluidNC().identify(["[VER:1.1h.20190825:]"])
    assert GrblHAL().parse(b"<Idle|MPos:0,1,2,3,4,5>").value.machine[-1] == 5


def test_forged_profiles_are_not_permissions():
    p = builtin_profiles()["sculpfun-s30"]
    p.capabilities.localEnable = True
    p.capabilities.door = True
    p.capabilities.emergencyStop = True
    for action in ("jog", "home", "start", "resume", "air", "frame", "connect", "console"):
        with pytest.raises(Problem, match="physicalLocked"):
            Policy.authorize(p, State.IDLE, action, True, True)
    with pytest.raises(ValidationError):
        Profile.model_validate({**p.model_dump(), "protocol": "simulator"})
    with pytest.raises(ValidationError):
        Profile.model_validate({**p.model_dump(), "verified": True})


def test_fail_closed():
    p = builtin_profiles()["simulator"]
    for state in State:
        if state != State.IDLE:
            with pytest.raises(Problem, match="unsafeState"):
                Policy.authorize(p, state, "start", True, True)
    with pytest.raises(Problem, match="resumeBlocked"):
        Policy.authorize(p, State.PAUSED, "resume", False, True)
    with pytest.raises(Problem, match="interlock"):
        Policy.authorize(p, State.IDLE, "home")
    Policy.authorize(p, State.PAUSED, "abort")
    with pytest.raises(Problem, match="unsafeState"):
        Policy.authorize(p, State.IDLE, "raw", True, True)
