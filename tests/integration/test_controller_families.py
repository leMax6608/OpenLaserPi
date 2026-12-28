"""Diagnostic transcripts only. Never open a port from the host configuration."""

import os
import select
from concurrent.futures import ThreadPoolExecutor

import pytest
import serial
from openlaserpi.controllers.fluidnc import FluidNC
from openlaserpi.controllers.grbl import Grbl
from openlaserpi.controllers.grblhal import GrblHAL
from openlaserpi.controllers.reports import review
from openlaserpi.core import Problem
from openlaserpi.transport.serial import inspect, planned_queries

HAL = (
    b"[VER:1.1f.20260101:private device]\r\n[OPT:VNMSL,100,1024,4,10]\r\n"
    b"[AXS:4:XYZA]\r\n[NEWOPT:ENUMS,RT+]\r\n[FIRMWARE:grblHAL]\r\n"
    b"[DRIVER:private driver]\r\n[IP:192.168.10.77]\r\nok\r\n"
)
FLUID = (
    b"[VER:3.9 FluidNC v3.9.9 (esp32-local) :private device]\r\n"
    b"[OPT:VL,15,128]\r\n[MSG:Machine: private machine]\r\n"
    b"[MSG:Mode=STA:SSID=private-name]\r\nok\r\n"
)


@pytest.mark.skipif(os.name != "posix", reason="POSIX PTY")
@pytest.mark.parametrize(
    "adapter,build,query,version",
    [
        (GrblHAL(), HAL, b"$I+\n", "1.1f.20260101"),
        (FluidNC(), FLUID, b"$I\n", "3.9.9"),
    ],
)
def test_extended_diagnostics_via_pyserial(adapter, build, query, version):
    import pty

    master, slave = pty.openpty()
    requests = []

    def respond():
        for response in (
            b"<Idle|MPos:4.2,2,3,1|WCO:1,0,0,1|FS:0,0>\r\n",
            build,
            b"[GC:G0 G54 G17 G21 G90 M5 M9]\r\nok\r\n",
        ):
            assert select.select([master], [], [], 1)[0]
            requests.append(os.read(master, 128))
            os.write(master, response)

    try:
        with (
            serial.Serial(os.ttyname(slave), 115200, timeout=0.25, exclusive=True) as link,
            ThreadPoolExecutor(max_workers=1) as pool,
        ):
            worker = pool.submit(respond)
            result = inspect(link, adapter)
            worker.result(timeout=2)
    finally:
        os.close(master)
        os.close(slave)
    assert requests == [b"?", query, b"$G\n"]
    assert planned_queries(adapter.family) == [s.decode().strip() for s in requests]
    assert result["protocol"] == adapter.family
    assert result["identity"][1] == f"[VER:{version}]"
    assert result["settings"] == {}
    assert result["units"] is None
    assert result["status"]["machine"] == (4.2, 2, 3, 1)
    assert result["status"]["work"] == pytest.approx((3.2, 2, 3, 0))
    assert "private" not in repr(result) and "192.168." not in repr(result)


@pytest.mark.parametrize(
    "source,version",
    [
        ("[VER:3.9 FluidNC v3.9.9:]", "3.9.9"),
        ("[VER:3.9 FluidNC 3.9.5-pre1:]", "3.9.5"),
        ("[VER:4.0 FluidNC v4.0.1 (esp32-unit) :private]", "4.0.1"),
        ("[VER:3.7.0:FluidNC]", "3.7.0"),
    ],
)
def test_numeric_build_not_compatibility_or_machine_name(source, version):
    data = review(source + "\nok")
    assert data["protocol"] == "fluidnc" and data["version"] == version
    assert "private" not in repr(data)


@pytest.mark.parametrize(
    "source",
    [
        "[VER:1.1h.invalid:vendor]",
        "[VER:1.1h.20190101:FluidNC device]",
        "[VER:1.1h.20190101:]\n[FIRMWARE:grblHAL-compatible]",
        "[VER:1.1h.20190101:]\n[FIRMWARE:Other]",
        "[VER:1.1h.20190101:]\n[AXS:4:XYZA]",
        "[MSG:Machine: FluidNC v3.9.9]",
        "[FIRMWARE:FluidNC other]",
    ],
)
def test_unknown_build_is_not_a_supported_family(source):
    with pytest.raises(Problem, match="reportFormat"):
        review(source)


@pytest.mark.parametrize(
    "adapter,query", [(Grbl(), b"$I\n"), (GrblHAL(), b"$I+\n"), (FluidNC(), b"$I\n")]
)
def test_initial_door_message_blocks_following_queries(adapter, query):
    class Session:
        sent = []
        lines = iter([b"<Idle|MPos:0,0,0|FS:0,0>\n", b"[MSG:Check Door]\n", b"ok\n"])

        def write(self, cmd):
            self.sent.append(cmd)
            return len(cmd)

        def readline(self, size):
            return next(self.lines)

    port = Session()
    with pytest.raises(Problem, match="door"):
        inspect(port, adapter)
    assert port.sent == [b"?", query]


def test_simulator_never_lists_physical_queries():
    assert not planned_queries("simulator")
    assert not planned_queries("unknown")
    assert planned_queries("grbl") == ["?", "$I", "$$", "$G"]
