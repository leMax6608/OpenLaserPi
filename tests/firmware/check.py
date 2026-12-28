"""Opt-in GRBL firmware tests. Never discover serial devices or accept a port."""

import hashlib
import io
import os
import pty
import subprocess
import tarfile
import tempfile
from contextlib import contextmanager
from pathlib import Path

import pytest
import serial
from openlaserpi.controllers.dialogue import Dialogue
from openlaserpi.controllers.grbl import DRAIN, HOLD, MAX_FRAME, RESET, RESUME, STATUS, Grbl
from openlaserpi.core import Problem
from openlaserpi.transport.observation import Observation
from openlaserpi.transport.serial import inspect

HERE = Path(__file__).resolve().parent
REVISION = "f44723e8c42431136d5b4de81f789ded56d7e8fa"
SIMAVR = (
    "https://codeload.github.com/buserror/simavr/tar.gz/" + REVISION,
    3961707,
    "0e968df73535618eef7ebda38d33e3e0392efba46a1743871f8854f94551cda6",
)
GRBL = (
    "https://github.com/gnea/grbl/releases/download/v1.1h.20190825/grbl_v1.1h.20190825.hex",
    84163,
    "1198b33233d0d89e5798916b1d3125d16dd520bf10cfaa44caaee6074673165d",
)
MODULES = (
    "avr_acomp avr_adc avr_eeprom avr_extint avr_flash avr_ioport avr_spi avr_timer "
    "avr_twi avr_uart avr_watchdog sim_avr sim_cmds sim_core sim_cycle_timers sim_gdb "
    "sim_hex sim_elf sim_interrupts sim_io sim_irq sim_utils sim_vcd_file"
)
SOURCES = ["cores/sim_mega328.c", "cores/sim_megax8.c", *(f"sim/{x}.c" for x in MODULES.split())]


def download(pin):
    url, size, sha = pin
    data = subprocess.check_output(
        [
            "curl",
            "--disable",
            "-fsSL",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--retry",
            "2",
            "--max-filesize",
            str(size),
            "--max-time",
            "50",
            url,
        ],
        timeout=160,
    )
    assert len(data) == size and hashlib.sha256(data).hexdigest() == sha
    return data


def decode(raw: bytes) -> bytes:
    """Only contiguous 16-byte Intel HEX records and end-of-file for this exact binary."""
    lines = raw.decode("ascii").splitlines()
    assert lines.pop() == ":00000001FF"
    image = bytearray()
    for line in lines:
        assert line.startswith(":") and len(line) == 43
        record = bytes.fromhex(line[1:])
        assert len(record) == 21 and sum(record) % 256 == 0
        assert record[0] == 16 and record[3] == 0
        assert int.from_bytes(record[1:3], "big") == len(image)
        image.extend(record[4:20])
    assert len(image) == 29920
    return bytes(image)


def compile_board(work):
    # Extract regular C sources and headers only, without invoking third-party build scripts.
    with tarfile.open(fileobj=io.BytesIO(download(SIMAVR)), mode="r:gz") as archive:
        prefix = f"simavr-{REVISION}/simavr/"
        for item in archive:
            if not item.name.startswith(prefix) or not item.isfile():
                continue
            name = item.name.removeprefix(prefix)
            if name not in SOURCES and not (
                name.startswith(("cores/avr/", "sim/", "cores/")) and name.endswith(".h")
            ):
                continue
            assert ".." not in name.split("/") and not Path(name).is_absolute()
            target = work / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as source, target.open("xb") as file:
                file.write(source.read())
    (work / "sim/sim_core_config.h").write_text(
        '#define CONFIG_SIMAVR_VERSION "1.8"\n#define CONFIG_MEGA328 1\n'
    )
    (work / "sim/sim_core_decl.h").write_text(
        "extern avr_kind_t mega328;\nstatic avr_kind_t *avr_kind[] = { &mega328, 0 };\n"
    )
    subprocess.run(
        [
            "cc",
            "-D_GNU_SOURCE",
            "-std=gnu11",
            "-I./sim",
            "-I./cores",
            "-I./sim/avr",
            "-O2",
            "-o",
            "peer",
            HERE / "board.c",
            *SOURCES,
            "-lm",
        ],
        check=True,
        cwd=work,
        timeout=120,
    )
    (work / "grbl.bin").write_bytes(decode(download(GRBL)))


@pytest.fixture(scope="session")
def board():
    if not __debug__ or os.geteuid() == 0:
        pytest.fail("Use a non-root account and enable Python assertions")
    with tempfile.TemporaryDirectory(prefix="olp-firmware-") as directory:
        compile_board(Path(directory))
        yield Path(directory)


@contextmanager
def pair(board, scenario):
    master, slave = pty.openpty()
    try:
        # Keep both private descriptors open for the entire test. No path is
        # ever read from the environment, command line or device discovery.
        with serial.Serial(
            os.ttyname(slave), 115200, timeout=4, write_timeout=1, exclusive=True
        ) as link:
            assert os.fstat(link.fileno()).st_rdev == os.fstat(slave).st_rdev
            with subprocess.Popen(
                [board / "peer", scenario],
                cwd=board,
                stdin=master,
                stdout=master,
                stderr=subprocess.PIPE,
                env={},
            ) as child:
                try:
                    adapter = Grbl()
                    if scenario != "cold":
                        assert link.readline() == b"\r\n"
                        boot = adapter.parse(link.readline())
                        assert boot.kind == "reset" and boot.value.startswith("Grbl 1.1h ")
                    yield link, adapter
                    assert child.wait(10) == 0
                    assert not link.in_waiting
                finally:
                    if child.poll() is None:
                        child.kill()
                    _, log = child.communicate(timeout=5)
                    print(log.decode().strip())
    finally:
        os.close(slave)
        os.close(master)


def status(link):
    assert link.write(STATUS) == 1
    frame = link.readline(MAX_FRAME + 1)
    assert frame.startswith(b"<") and frame.endswith(b">\r\n")
    return frame


def accepted(link, dialogue, line):
    assert link.write(line) == len(line)
    dialogue.acknowledge(link.readline, held=False, program_end=line == b"M2\n")


def test_blank_eeprom_is_not_a_ready_machine(board):
    with pair(board, "cold") as (link, adapter):
        error = link.readline()
        assert adapter.parse(error).value == 7
        with pytest.raises(Problem, match="controllerError"):
            Dialogue(adapter).unsolicited(error, held=False)
        # This powered-up firmware emits settings and initializes its virtual
        # EEPROM. Observe the rest without accepting any as our own answers.
        assert b"Grbl 1.1h" in link.read_until(b">:error:7\r\n>:error:7\r\n", 2048)


def test_stock_inspection_and_followup(board):
    class Three(Observation):
        def sample(self, *args):
            super().sample(*args)
            if self.snapshot()["samples"] == 3:
                self.stop.set()

    with pair(board, "inspect") as (link, adapter):
        result = inspect(link, adapter, observe=Three())
        assert result["samples"] == 3 and result["stopped"]
        assert result["identity"] == [
            "grbl",
            "[VER:1.1h.20190825]",
            "[OPT:V,15,128]",
            "[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0]",
        ]
        assert result["status"]["machine"] == result["status"]["work"] == (0, 0, 0)
        assert result["status"]["spindle"] == result["status"]["feed"] == 0
        assert result["units"] == "mm" and result["settings"][32] == 0
        assert result["settings"][100] == 250 and result["settings"][30] == 1000


def test_error_is_not_an_acknowledgment(board):
    with pair(board, "invalid") as (link, adapter):
        with pytest.raises(Problem, match="controllerError"):
            accepted(link, Dialogue(adapter), b"G99\n")


def begin(link, adapter, dialogue):
    dialogue.final_status(status(link), (0, 0, 0))
    accepted(link, dialogue, b"G21 G90 M5 S0\n")
    accepted(link, dialogue, b"G1 X1 F300\n")
    frame = status(link)
    report = adapter.parse(frame).value
    assert report.state == "Run" and report.machine[0] < 1 and not report.spindle
    with pytest.raises(Problem, match="uncertain"):
        dialogue.final_status(frame, (1, 0, 0))


def abort(link, adapter, dialogue, *, pending=False):
    assert link.write(RESET) == 1
    alarm = link.readline()
    assert alarm == b"ALARM:3\r\n"
    with pytest.raises(Problem, match="alarm"):
        dialogue.unsolicited(alarm, held=False)
    if pending:
        # The in-flight dwell can be acknowledged *after* the alarm.
        # This answer cannot be carried forward to any other command.
        late = link.readline()
        assert late == b"ok\r\n"
        with pytest.raises(Problem, match="badFrame"):
            dialogue.unsolicited(late, held=False)
    assert link.readline() == b"\r\n"
    reset = link.readline()
    assert adapter.parse(reset).kind == "reset" and adapter.offset is None
    with pytest.raises(Problem, match="reset"):
        dialogue.unsolicited(reset, held=False)
    with pytest.raises(Problem, match="alarm"):
        dialogue.unsolicited(link.readline(), held=False)


def test_unassisted_timer_stall_never_completes(board):
    with pair(board, "stall") as (link, adapter):
        dialogue = Dialogue(adapter)
        begin(link, adapter, dialogue)
        with pytest.raises(Problem, match="timeout"):
            accepted(link, dialogue, DRAIN)
        assert adapter.parse(status(link)).value.state == "Run"
        abort(link, adapter, dialogue, pending=True)


def test_one_synthetic_timer_edge_then_firmware_driven_hold_and_drain(board):
    with pair(board, "motion") as (link, adapter):
        dialogue = Dialogue(adapter)
        begin(link, adapter, dialogue)
        accepted(link, dialogue, DRAIN)
        dialogue.final_status(status(link), (1, 0, 0))
        accepted(link, dialogue, b"M2\n")
        dialogue.final_status(status(link), (1, 0, 0))
        accepted(link, dialogue, b"G1 X6 F300\n")
        assert adapter.parse(status(link)).value.state == "Run"
        assert link.write(HOLD) == 1
        for expected in (1, 0):
            frame = status(link)
            report = adapter.parse(frame).value
            dialogue.unsolicited(frame, held=True)
            assert report.state == "Hold" and report.substate == expected
            assert 1 < report.machine[0] < 6 and not report.spindle
        assert report.feed == 0
        assert link.write(RESUME) == 1
        assert adapter.parse(status(link)).value.state == "Run"
        accepted(link, dialogue, DRAIN)
        dialogue.final_status(status(link), (6, 0, 0))
        accepted(link, dialogue, b"G1 X10 F150\n")
        assert adapter.parse(status(link)).value.state == "Run"
        abort(link, adapter, dialogue)


@contextmanager
def firmware_parser(board, scenario):
    """Only on the private AVR. Never add mode changes to USB identification."""
    with pair(board, scenario) as (link, adapter):
        assert link.write(b"$C\n") == 3
        assert link.readline() == b"[MSG:Enabled]\r\n"
        assert link.readline() == b"ok\r\n"
        before = adapter.parse(status(link)).value
        assert before.state == "Check" and before.machine == (0, 0, 0)
        yield link, Dialogue(adapter)
        after = adapter.parse(status(link)).value
        assert after.state == "Check" and after.machine == before.machine
        assert after.feed == after.spindle == 0 and not after.accessories


def test_studio_cut_and_engrave_in_firmware_parser(board):
    from openlaserpi.gcode.model import Context
    from openlaserpi.gcode.parser import parse

    source = (HERE.parent / "fixtures" / "mixed.gcode").read_text(encoding="ascii")
    program = list(parse(io.StringIO(source), Context()))
    assert len(program) == 16 and program[-1].program_end
    with firmware_parser(board, "syntax") as (link, dialogue):
        for block in program:
            accepted(link, dialogue, block.code.encode("ascii") + b"\n")


def test_full_circle_requires_an_explicit_endpoint(board):
    with firmware_parser(board, "circle") as (link, dialogue):
        accepted(link, dialogue, b"G21G90G0X40Y20\n")
        assert link.write(b"G3I-10J0F600\n") == 13
        assert link.readline() == b"error:26\r\n"
        accepted(link, dialogue, b"G3X40Y20I-10J0F600\n")


def test_full_usb_identification_is_read_only_and_refuses_milling_defaults(board):
    from openlaserpi.configuration.profiles import builtin_profiles
    from openlaserpi.controllers.qualification import validate_settings
    from openlaserpi.transport.grbl_channel import Channel

    with pair(board, "connect") as (link, _):
        reports = []
        channel = Channel(link, lambda: None, reports.append)
        snapshot = channel.identify(settle=0)
        assert not channel.stoppable
        assert snapshot.firmware == "1.1h.20190825"
        assert snapshot.origin == (0.0, 0.0, 0.0)
        assert len(reports) == 2 and reports[0].machine == reports[1].machine == (0.0, 0.0, 0.0)
        assert snapshot.settings[32] == 0
        with pytest.raises(Problem, match="usbSettings"):
            validate_settings(snapshot.settings, builtin_profiles()["sculpfun-s30"])


@pytest.mark.parametrize("scenario", ["program", "frame"])
def test_qualified_serial_channel_against_laser_mode_in_the_disposable_cpu(board, scenario):
    from openlaserpi.configuration.profiles import Profile
    from openlaserpi.controllers.qualification import context, stationary
    from openlaserpi.core import digest
    from openlaserpi.machine.operations import Operation, Permit, manual
    from openlaserpi.machine.travel import TravelTarget
    from openlaserpi.safety.commission import Installation, identity, settings_digest
    from openlaserpi.transport.grbl_channel import Channel

    with pair(board, scenario) as (link, _):
        link.timeout = 0.012
        reports = []
        wire = Channel(link, lambda: None, reports.append)
        evidence = wire.identify(settle=0)
        assert not wire.stoppable and evidence.settings[32] == 1
        profile = Profile.model_validate(
            dict(
                version=1,
                name="Virtual GRBL 1.1h",
                manufacturer="Test",
                model="AVR",
                variant="simavr",
                protocol="grbl",
                port="/dev/serial/by-id/virtual",
                firmware=evidence.firmware,
                module="virtual",
                origin="bottom-left",
                width=10,
                height=10,
                maxPower=1000,
                maxFeed=500,
                capabilities={"door": True, "localEnable": True, "emergencyStop": True},
            )
        )
        record = Installation.model_validate(
            dict(
                version=1,
                stage="motion" if scenario == "frame" else "laser",
                profileId="d" * 32,
                revision=1,
                reviewId="a" * 32,
                profileDigest=identity(profile),
                usbDigest="a" * 64,
                settingsDigest=settings_digest(evidence.settings),
                pins=dict(
                    chip="gpiochip2",
                    label="virtual",
                    protection=1,
                    enable=2,
                    isolated=3,
                    armed=4,
                    confirm=5,
                    datum=6,
                ),
                reference="fixture",
                minX=0.0,
                minY=0.0,
            )
        )
        record.bind(record.profileId, 1, profile)
        resolution = evidence.resolution(record, profile)
        start = stationary(evidence.report)
        assert start == (0, 0, 0)
        ctx = context(profile, resolution, start, evidence.origin)
        data = b"G21 G90 G17 G94 G54\nM5 S0\nG0 X1 Y0 S0\nM4 S0\nG1 X2 Y0 F300 S250\nM5 S0\nM2\n"
        if scenario == "frame":
            op = manual(
                "dryFrame",
                Permit(0, 0),
                ctx,
                speed=300,
                target=TravelTarget(x=0.24, y=0.32, width=0.48, height=0.32),
            )
            expected = (0.24, 0.32, 0)
        else:
            op = Operation("job", Permit(0, 0), ctx, data, digest(data), 7, True)
            expected = (2.0, 0.0, 0.0)
        op.verify(lambda: None)
        wire.stoppable = True
        for block in op.blocks(lambda: None):
            wire.execute(block.code, end=block.program_end)
        wire.execute("M5S0")
        assert stationary(wire.drain()) == expected
        wire.modes(ready=True)
        assert wire.origin() == evidence.origin
        assert stationary(wire.status()) == expected
        if scenario == "frame":
            wire.set_origin()
            assert wire.origin() == expected
            assert stationary(wire.status()) == expected
