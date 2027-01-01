"""One blocking serial owner per explicit connection, independent of the web loop."""

import logging
import queue
import threading
import time
from dataclasses import dataclass
from typing import Any, Protocol

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers import esp32
from openlaserpi.controllers.grbl import HOLD, RESUME, Report
from openlaserpi.controllers.qualification import (
    Evidence,
    SettingProblem,
    close_to,
    context,
    stationary,
    translated,
)
from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Context, Point, Resolution
from openlaserpi.machine.operations import Operation, Permit
from openlaserpi.safety.commission import Installation, installed, lease
from openlaserpi.safety.gate import LocalEnable, Mode, Panel
from openlaserpi.safety.inputs import Levels
from openlaserpi.transport.grbl_channel import INTERVAL, STALE, Channel, SerialLink, Transfer
from openlaserpi.transport.local import Hardware
from openlaserpi.transport.readback import Readback
from openlaserpi.transport.trace import Trace

logger = logging.getLogger(__name__)


class Rig(Protocol):
    @property
    def link(self) -> SerialLink: ...
    @property
    def enable(self) -> LocalEnable: ...
    def unchanged(self, *, force: bool = False) -> None: ...
    def close(self) -> None: ...


@dataclass(frozen=True, slots=True)
class View:
    """Published as a single immutable reference. No device handle leaves the thread."""

    stamp: float
    captured: float
    completed: int
    generation: int
    confirmation: int
    confirmed_until: int
    levels: Levels | None
    controller: str
    phase: str
    raw: Point
    ctx: Context | None
    feed: float | None
    spindle: float | None
    air: bool | None
    sent: int
    accepted: int
    executed: int
    seconds: float


@dataclass(frozen=True, slots=True)
class ConnectionReport:
    """Immutable, bounded data from the most recent successful identity check."""

    captured: int
    firmware: str
    settings: tuple[tuple[int, float], ...]
    named: tuple[tuple[str, str], ...]
    origin: Point
    resolution: Resolution


@dataclass(frozen=True, slots=True)
class Incident:
    """Safe diagnostic evidence. No serial bytes, file content or device identifiers."""

    at: int
    phase: str
    dialect: str
    kind: str | None
    number: int | None
    line: int | None
    sent: int
    accepted: int
    executed: int


class Mailbox:
    """One user request, one hold release and out-of-band stop flags. Never queue jobs."""

    def __init__(self) -> None:
        self.commands: queue.Queue[Operation] = queue.Queue(1)
        self.resume: queue.Queue[Permit] = queue.Queue(1)
        self.pause = threading.Event()
        self.abort = threading.Event()
        self.disconnect = threading.Event()
        self.ended = threading.Event()
        self.requested = 0
        self.view: View | None = None
        self.report: ConnectionReport | None = None
        self.failure: str | None = None
        self.incident: Incident | None = None
        self.readback: dict[str, Any] | None = None
        self.setting_issues: dict[str, list[int]] | None = None
        self.controller_check: esp32.Rejection | None = None
        self.trace: Trace | None = None


class Controller:
    """All methods and the serial transport run in the same dedicated thread."""

    def __init__(self, box: Mailbox, record: Installation, profile: Profile, rig: Rig):
        self.box, self.record, self.profile, self.rig = box, record, profile, rig
        self.gate = rig.enable
        self.wire = Channel(rig.link, self.pulse, self.observe)
        self.wire.before_line = self.before_line
        self.failed_query: Readback | None = None
        self.rejected: Evidence | None = None
        self.box.trace = self.wire.trace
        self.phase = "opening"
        self.last: Report | None = None
        self.reference: Point | None = None
        self.active: Mode | None = None
        self.ctx: Context | None = None
        self.air = False
        self.completed = 0
        self.transfer = Transfer()
        self.executed = 0
        self.in_operation = False
        self.seconds = 0.0
        self.progressed = 0.0
        self.changed = 0.0
        self.published = 0.0
        self.offset_change = False

    def publish(self, *, force: bool = False) -> None:
        report = self.last
        if not report or not report.machine or not self.gate.connected:
            return
        now = time.monotonic()
        if not force and now - self.published < 0.035:
            return
        self.published = now
        since = self.box.requested
        raw = (report.machine[0], report.machine[1], report.machine[2])
        ctx = self.ctx
        if ctx and self.phase not in ("homing", "reference"):
            ctx = context(self.profile, self.resolution, raw, self.origin)
        if self.phase == "homing":
            ctx = None
        live_air = None
        if self.phase in ("idle", "reference"):
            live_air = self.air
        elif "Ov" in report.fields:
            live_air = "F" in (report.accessories or "")
        expires = self.gate.expires(since) if since else 0
        self.box.view = View(
            now,
            self.wire.last_status,
            self.completed,
            self.gate.generation,
            since if expires else 0,
            expires,
            self.gate.levels,
            report.state,
            self.phase,
            raw,
            ctx,
            report.feed,
            report.spindle,
            live_air,
            self.transfer.sent,
            self.transfer.accepted,
            self.executed,
            self.seconds,
        )

    def transition(self, phase: str) -> None:
        self.phase = phase
        self.changed = time.monotonic()
        self.publish(force=True)

    def pulse(self) -> None:
        if self.box.abort.is_set():
            raise Problem("abortRequested", 409)
        self.gate.poll(self.active)
        self.rig.unchanged()
        now = time.monotonic()
        if self.gate.connected and self.phase != "homing":
            check(now - self.wire.last_status < STALE + INTERVAL, "timeout", 503)
        if self.box.pause.is_set() and self.phase in ("validating", "draining"):
            # Never lose a late hold request during a phase transition.
            raise Problem("abortRequested", 409)
        if self.box.pause.is_set() and self.phase == "running":
            self.box.pause.clear()
            self.wire.signal(HOLD)
            self.transition("holding")
        if self.phase == "paused":
            try:
                permission = self.box.resume.get_nowait()
            except queue.Empty:
                check(now - self.changed < 300, "timeout", 503)
            else:
                check(
                    self.active
                    and self.last
                    and self.last.state == "Hold"
                    and self.last.substate == 0,
                    "resumeBlocked",
                    409,
                )
                assert self.active
                self.rig.unchanged(force=True)
                self.consume(self.active, permission)
                self.wire.signal(RESUME)
                self.transition("resuming")
                self.progressed = now
        if self.phase in ("holding", "resuming"):
            check(now - self.changed < 5, "timeout", 503)
        self.publish()

    def before_line(self) -> None:
        # A hold can arrive after reading a line or during a preceding response.
        # Only real-time status/stop/explicit resume are allowed until released.
        while self.phase in ("holding", "paused", "resuming"):
            self.tick()
            time.sleep(0.01)

    def parse_tick(self) -> None:
        # Even a long comment-only span must service status, local protection
        # and a pending operator request before the next executable block.
        self.tick()
        self.before_line()

    def tick(self) -> None:
        self.pulse()
        if time.monotonic() - self.wire.last_poll >= INTERVAL:
            self.wire.status()

    def observe(self, report: Report) -> None:
        if not self.gate.connected:
            self.last = report
            return
        if report.state == "Alarm" and self.phase != "reference":
            raise Problem("alarm", 409)
        if not self.offset_change and "WCO" in report.fields:
            check(report.offset == self.origin, "usbModes", 409)
        if self.phase in ("idle", "reference", "validating"):
            actual = stationary(
                report, alarm=self.phase == "reference" and self.wire.lock_notice, air=self.air
            )
            check(actual == self.reference, "positionChange", 409)
        elif self.phase != "homing":
            check(
                report.machine is not None
                and report.feed is not None
                and report.spindle is not None,
                "reportIncomplete",
            )
            assert report.machine and report.spindle is not None and report.feed is not None
            check(
                0 <= report.spindle <= (self.profile.maxPower or 0) and report.feed >= 0,
                "uncertain",
                409,
            )
            check(self.active == "laser" or report.spindle == 0, "uncertain", 409)
            check(not report.spindle or report.feed > 0, "stationaryPower", 409)
            # Grbl_Esp32's laser driver has no direction pin. Its status
            # encodes nonzero duty as S even in dynamic mode. The motion
            # parser and wire allow only M4 for both firmware families.
            esp = self.profile.firmware == esp32.BUILD
            flags = "F" if self.profile.capabilities.air else ""
            if self.active == "laser":
                if not esp:
                    flags += "C"
                elif report.spindle:
                    flags += "S"
            check(set(report.accessories or "") <= set(flags), "uncertain", 409)
            pos = translated(report.machine, self.resolution)
            check(
                self.ctx and self.ctx.valid(*pos[:2]) and pos[2] == self.ctx.position[2],
                "bounds",
                409,
            )
            now = time.monotonic()
            if report.state == "Hold":
                check(
                    self.phase in ("holding", "paused", "resuming") and report.substate in (0, 1),
                    "uncertain",
                    409,
                )
                if self.phase == "paused":
                    check(
                        report.substate == 0 and self.last and self.last.machine == report.machine,
                        "positionChange",
                        409,
                    )
                if report.substate == 0:
                    check(report.feed == report.spindle == 0, "uncertain", 409)
                    if self.phase == "holding":
                        self.last = report
                        self.transition("paused")
            else:
                check(
                    report.state in ("Run", "Idle")
                    and report.substate is None
                    and self.phase != "paused",
                    "uncertain",
                    409,
                )
                if self.phase == "resuming":
                    self.transition("running")
                if report.state == "Idle":
                    check(report.feed == report.spindle == 0, "uncertain", 409)
                if (
                    not self.last
                    or self.last.machine != report.machine
                    or self.last.state != report.state
                ):
                    self.progressed = now
                if report.state == "Run":
                    check(now - self.progressed < 5, "timeout", 503)
        self.last = report
        self.publish(force=True)

    def _record(self, evidence: Evidence) -> None:
        self.box.report = ConnectionReport(
            int(time.time()),
            evidence.firmware,
            tuple(sorted(evidence.settings.items())),
            tuple(sorted(evidence.named.items())),
            evidence.origin,
            self.resolution,
        )

    def identify(self, settle: float, *, air: bool = False) -> Evidence:
        # Count only the bounded read transaction. No motion responses or
        # subsequent stop signals belong to the failing identity query.
        report = self.wire.readback = Readback(self.profile.baud)
        try:
            return self.wire.identify(
                settle=settle,
                air=air,
                air_setting="required" if self.profile.capabilities.air else "skip",
            )
        except (Problem, OSError, ValueError):
            self.failed_query = report
            raise
        finally:
            self.wire.readback = None

    def _resolve(self, snapshot: Evidence) -> Resolution:
        try:
            return snapshot.resolution(self.record, self.profile)
        except Problem:
            self.rejected = snapshot
            raise

    def open(self, settle: float) -> None:
        snapshot = self.wire.prepare_control(self.identify(settle), self.profile)
        self.resolution = self._resolve(snapshot)
        self.origin = snapshot.origin
        self.reference = stationary(snapshot.report, alarm=self.wire.lock_notice)
        self.expected_home = snapshot.expected_home(self.reference)
        self._record(snapshot)
        self.wire.stoppable = True
        self.gate.connected = True
        self.transition("reference")

    def verify_idle(self) -> None:
        self.rig.unchanged(force=True)
        snapshot = self.identify(settle=0, air=self.air)
        check(
            self._resolve(snapshot) == self.resolution and snapshot.origin == self.origin,
            "commissionChanged",
            409,
        )

        self._record(snapshot)

    def consume(self, mode: Mode, permission: Permit) -> None:
        check(self.record.panel == isinstance(self.gate, Panel), "changedState", 409)
        self.gate.consume(mode, permission.requested, permission.generation)

    def permit(self, op: Operation) -> None:
        check(op.context == self.ctx and (self.ctx or op.kind == "home"), "changedState", 409)
        check(not self.air or op.kind == "air" and not op.air, "airActive", 409)
        if op.kind not in ("home", "air", "origin"):
            self.transition("validating")
            op.verify(self.tick)
        self.verify_idle()
        self.consume(op.mode, op.permission)
        self.active = op.mode
        self.progressed = time.monotonic()

    def establish(self, op: Operation) -> None:
        check(not op.emitting and not op.content and self.active == "motion", "isolateFirst", 409)
        self.transition("homing")
        if self.record.reference == "home":
            self.gate.referenced = False
            self.offset_change = True
            self.wire.home()
            self.wire.lock_notice = False
        else:
            check(
                self.gate.levels
                and self.gate.levels.datum
                and self.reference
                and self.reference[:2] == (0, 0),
                "datumChanged",
                409,
            )
        self.origin = self.wire.origin()
        self.offset_change = False
        self.wire.modes(ready=True)
        self.reference = stationary(self.wire.status())
        if self.expected_home:
            close_to(self.reference, self.expected_home, self.resolution)
        self.ctx = context(self.profile, self.resolution, self.reference, self.origin)
        self.gate.referenced = True

    def end_position(self, expected: Point, air: bool) -> Point:
        final = self.wire.drain()
        actual = stationary(final, air=air)
        close_to(translated(actual, self.resolution), expected, self.resolution)
        return actual

    def complete(self, op: Operation) -> None:
        ctx = self.ctx
        assert ctx and self.reference
        expected = ctx.position
        if op.kind == "origin":
            self.transition("manual")
            self.offset_change = True
            self.wire.set_origin()
            self.origin = self.wire.origin()
            check(self.origin[:2] == self.reference[:2], "usbModes", 409)
            self.offset_change = False
        elif op.kind == "air":
            check(ctx.air and not op.emitting, "capability")
            self.transition("manual")
            self.wire.execute("M8" if op.air else "M9")
            self.air = op.air
        else:
            self.transition("running" if op.kind == "job" else "manual")
            cumulative = 0.0
            fence = time.monotonic()
            for block in op.blocks(self.parse_tick):
                self.pulse()
                self.before_line()
                self.wire.execute(
                    block.code,
                    end=block.program_end,
                    transfer=self.transfer,
                    source=block.number if op.kind == "job" else None,
                )
                cumulative += block.duration
                expected = block.end
                # A long job may provide an execution milestone at a natural
                # emission-off boundary. Never count acknowledgments as motion.
                if (
                    block.code in ("M5", "M5S0")
                    and time.monotonic() - fence >= 3
                    and self.phase == "running"
                ):
                    self.end_position(expected, block.air)
                    self.executed = self.transfer.accepted
                    self.seconds = cumulative
                    fence = time.monotonic()
            check(self.transfer.accepted == op.count, "uncertain")
            self.before_line()
            self.transition("draining")
            self.wire.execute("M5S0")
        self.reference = self.end_position(expected, self.air)
        self.wire.modes(self.air, ready=True)
        check(self.wire.origin() == self.origin, "usbModes", 409)
        final = stationary(self.wire.status(), air=self.air)
        check(final == self.reference, "positionChange", 409)
        self.ctx = context(self.profile, self.resolution, final, self.origin)
        self.executed = self.transfer.accepted

    def incident(self) -> Incident:
        kind, number = self.wire.diagnostic or (None, None)
        report = self.box.report
        dialect = "unknown" if not report else "esp32" if report.firmware == esp32.BUILD else "grbl"
        counts = self.transfer if self.in_operation else Transfer()
        return Incident(
            int(time.time()),
            self.phase,
            dialect,
            kind,
            number,
            counts.line,
            counts.sent,
            counts.accepted,
            self.executed if self.in_operation else 0,
        )

    def perform(self, op: Operation) -> None:
        self.in_operation = True
        self.transfer = Transfer()
        self.executed = 0
        self.seconds = 0.0
        self.permit(op)
        if op.kind == "home":
            self.establish(op)
        else:
            self.complete(op)
        self.pulse()
        self.box.pause.clear()
        self.active = None
        self.completed += 1
        self.transition("idle")
        self.in_operation = False

    def run(self, *, settle: float = 2.0) -> None:
        self.open(settle)
        while not self.box.disconnect.is_set():
            self.tick()
            try:
                op = self.box.commands.get(timeout=0.015)
            except queue.Empty:
                continue
            self.perform(op)
        check(not self.air and not self.active, "uncertain", 409)
        self.tick()


def serve(
    box: Mailbox, record: Installation, profile: Profile, rig: Rig, *, settle: float = 2.0
) -> None:
    controller = Controller(box, record, profile, rig)
    try:
        controller.run(settle=settle)
    except Problem as exc:
        box.failure = exc.code
        controller.wire.stop()
        # Do not delay the stop or reuse a previous successful report.
        if rejected := controller.rejected:
            box.controller_check = esp32.rejection(
                exc.code, rejected.firmware, rejected.settings, rejected.named
            )
        if isinstance(exc, SettingProblem):
            box.setting_issues = exc.failures
        if controller.failed_query:
            box.readback = controller.failed_query.summary(exc)
    except (OSError, ValueError):
        box.failure = "linkLost"
        controller.wire.stop()
        if controller.failed_query:
            box.readback = controller.failed_query.summary(Problem("linkLost"))
    except Exception:
        box.failure = "uncertain"
        controller.wire.stop()
        logger.error("Unexpected failure in the USB worker")
    finally:
        try:
            rig.close()
        except OSError:
            box.failure = box.failure or "linkLost"
        if box.failure:
            box.incident = controller.incident()
        box.ended.set()


def run_usb(box: Mailbox, record: Installation, profile: Profile) -> None:
    try:
        with lease():
            check(installed() == record, "commissionChanged", 409)
            rig = Hardware(record, profile)
            serve(box, record, profile, rig)
    except Problem as exc:
        box.failure = exc.code
    except Exception:
        box.failure = "linkLost"
    finally:
        box.ended.set()
