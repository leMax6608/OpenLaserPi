"""Synchronous send-response protocol for the single USB worker.

Opening a port and authorizing an operation happen outside this module.
A line acknowledgment and a solicited status frame have separate owners.
"""

import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers import esp32
from openlaserpi.controllers.grbl import (
    DRAIN,
    HOLD,
    MAX_FRAME,
    RESET,
    RESUME,
    STATUS,
    Event,
    FieldIssue,
    Grbl,
    ReplyProblem,
    Report,
)
from openlaserpi.controllers.qualification import (
    Evidence,
    offsets,
    stationary,
    validate_settings,
    verify_modes,
    version,
)
from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Point
from openlaserpi.transport.readback import Readback, StatusShape
from openlaserpi.transport.trace import Trace

INTERVAL = 0.235
STALE = 1.15
MAX_BUFFER = 4096
MAX_MESSAGES = 96
# Match only printable ROM diagnostics before a GRBL greeting. Never discard input
# after the opening window or consume a protocol response as boot noise.
ROM_LINE = re.compile(
    rb"(?:ets [A-Za-z]{3} +[0-9]{1,2} [0-9]{4} [0-9:]{8}|rst:0x[0-9a-fA-F]+ ?\([A-Z0-9_]+\),boot:0x[0-9a-fA-F]+ ?\([A-Z0-9_]+\)|"
    rb"configsip: [0-9]+, SPIWP:0x[0-9a-fA-F]+|clk_drv:0x[0-9a-fA-F]+(?:,[a-z0-9_]+:0x[0-9a-fA-F]+){1,6}|"
    rb"mode:[A-Z]+, clock div:[0-9]+|load:0x[0-9a-fA-F]+,len:[0-9]+|entry 0x[0-9a-fA-F]+)"
)
# ESP32 ROM can describe alignment between two loaded segments. This is
# never a GRBL reply. Require both surrounding loads in the opening window.
ROM_ALIGNMENT = re.compile(rb"ho 0 tail (?:12 room 4|8 room 8|4 room 12)")
# The public S30 source emits this ordered prefix in a non-compatibility
# build. Only an isolated one-shot status test may recognize the prefix.
ESP_INFO = (
    re.compile(rb"\[MSG:Grbl_ESP32 Ver 1\.1h Date 20220925\]"),
    re.compile(rb"\[MSG:Compiled with ESP32 SDK:[vV]?[0-9][A-Za-z0-9._+-]{1,63}\]"),
    re.compile(rb"\[MSG:Using machine:[A-Za-z0-9][A-Za-z0-9_. -]{0,62}\]"),
)
LOCK_NOTICE = "[MSG:'$H'|'$X' to unlock]"
QUERIES = {"$I", "$$", "$G", "$#", "$N"}


class SerialLink(Protocol):
    @property
    def in_waiting(self) -> int: ...
    def read(self, size: int, /) -> bytes: ...
    def write(self, payload: bytes, /) -> int | None: ...
    def close(self) -> None: ...


@dataclass(slots=True)
class Transfer:
    """Counters change only on a complete serial write or a matching acknowledgment."""

    sent: int = 0
    accepted: int = 0
    line: int | None = None


class Channel:
    def __init__(
        self,
        link: SerialLink,
        pulse: Callable[[], None],
        observe: Callable[[Report], None],
    ):
        self.link = link
        self.phase = "usbGreeting"
        self.trace = Trace()
        self.readback: Readback | None = None
        self.poll_ns = 0
        self.pulse = pulse
        self.observe = observe
        self.adapter = Grbl()
        self.buffer = bytearray()
        self.last_poll = 0.0
        self.last_status = 0.0
        self.before_line: Callable[[], None] | None = None
        self.stoppable = False
        self.lock_notice = False
        self.received_banner = False
        self.program_end = "[MSG:Pgm End]"
        self.diagnostic: tuple[str, int] | None = None
        self.closed = False

    def _frame(self) -> bytes | None:
        if b"\n" not in self.buffer:
            waiting = self.link.in_waiting
            check(0 <= waiting <= MAX_BUFFER - len(self.buffer), "badFrame")
            raw = self.link.read(max(1, waiting))
            check(len(raw) <= max(1, waiting), "badFrame")
            if self.readback:
                self.readback.received(raw)
            self.buffer.extend(raw)
        index = self.buffer.find(b"\n")
        if index == -1:
            check(len(self.buffer) < MAX_FRAME, "badFrame")
            return None
        check(index < MAX_FRAME, "badFrame")
        raw = bytes(self.buffer[: index + 1])
        del self.buffer[: index + 1]
        if self.readback:
            self.readback.complete(raw)
        check(b"\r" not in raw.removesuffix(b"\r\n"), "badFrame")
        return raw

    def _event(self, raw: bytes) -> Event:
        event = self.adapter.parse(raw)
        if event.kind in ("error", "alarm"):
            self.diagnostic = event.kind, int(event.value)
            self.trace.incident(*self.diagnostic)
        if event.kind in ("error", "alarm", "reset"):
            raise Problem(
                {"error": "controllerError", "alarm": "alarm", "reset": "reset"}[event.kind], 409
            )
        event.check_feedback()
        return event

    def _boundary(self) -> None:
        self.pulse()
        if self.buffer or self.link.in_waiting:
            frame = self._frame()
            if frame:
                self._event(frame)
            raise Problem("badFrame", 409)

    def _write(self, data: bytes) -> None:
        if self.readback:
            self.readback.begin(data)
        check(not self.closed and self.link.write(data) == len(data), "linkLost", 503)

    def _send(self, line: str, source: int | None = None) -> None:
        self._boundary()
        if self.before_line:
            self.before_line()
        self._write(line.encode("ascii") + b"\n")
        self.trace.sent(line, source)

    def _status(self, event: Event) -> Report:
        check(event.kind == "status", "badFrame")
        report: Report = event.value
        self.last_status = time.monotonic()
        if "MPos" not in report.fields or report.machine is None:
            raise ReplyProblem(FieldIssue.MACHINE, "reportIncomplete")
        if report.feed is None or report.spindle is None:
            raise ReplyProblem(FieldIssue.OUTPUT, "reportIncomplete")
        check(report.state != "Door" and "D" not in report.pins, "door", 409)
        check(not report.pins, "unsafeState", 409)
        check(
            report.substate in (0, 1) if report.state == "Hold" else report.substate is None,
            "badFrame",
        )
        check(report.fields.get("Ov", "100,100,100") == "100,100,100", "usbOverride", 409)
        check(re.fullmatch(r"[0-9]{1,10}", report.fields.get("Heap", "0")), "badFrame")
        if set(report.fields) - {"Heap", "MPos", "WCO", "Ov", "FS", "Bf", "Ln", "A", "Pn"}:
            raise ReplyProblem(FieldIssue.EXTENSION)
        self.trace.status(
            report.state if report.substate is None else f"{report.state}:{report.substate}",
            self.poll_ns,
        )
        self.observe(report)
        return report

    def _poll(self) -> None:
        self._write(STATUS)
        self.poll_ns = time.monotonic_ns()
        self.last_poll = time.monotonic()

    def status(self) -> Report:
        self._boundary()
        self._poll()
        while True:
            self.pulse()
            raw = self._frame()
            check(time.monotonic() - self.last_poll < STALE, "timeout", 503)
            if raw:
                return self._status(self._event(raw))

    def _query(self, command: str) -> list[Event]:
        check(command in QUERIES, "query")
        self._send(command)
        results: list[Event] = []
        deadline = time.monotonic() + 2.5
        while len(results) < MAX_MESSAGES:
            self.pulse()
            check(time.monotonic() < deadline, "timeout", 503)
            raw = self._frame()
            check(time.monotonic() < deadline, "timeout", 503)
            if raw is None:
                continue
            if command == "$N" and raw.startswith(b"$N"):
                check(raw.rstrip(b"\r\n") in (b"$N0=", b"$N1="), "usbStartup", 409)
                results.append(Event("startup", raw.rstrip(b"\r\n").decode("ascii")))
                continue
            event = self._event(raw)
            if event.kind == "ack":
                self.trace.finish("ok")
                return results
            expected = {
                "$$": "setting",
                "$I": "message",
                "$G": "message",
                "$#": "message",
                "$N": "startup",
            }
            check(event.kind == expected[command], "badFrame")
            results.append(event)
        raise Problem("badFrame")

    def _named(self, key: str, *, survey: bool = False) -> str | None:
        # This build's bracket form requests a named setting with no payload.
        # Neither the key nor the value is taken from an HTTP request.
        check(key in esp32.CHANNELS, "query")
        self._send(f"[{key}]")
        value = None
        deadline = time.monotonic() + STALE
        while True:
            self.pulse()
            raw = self._frame()
            check(time.monotonic() < deadline, "timeout", 503)
            if raw is None:
                continue
            if value is not None:
                check(self._event(raw).kind == "ack", "espReport", 409)
                self.trace.finish("ok")
                return value
            # A survey may encounter a firmware without the pump or live radio query.
            # Only a single, complete rejection before any value qualifies.
            if survey and key in ("Air", "Radio/State") and raw in (b"error:3\n", b"error:3\r\n"):
                self.trace.incident("error", 3)
                self._boundary()
                return None
            if raw.startswith((b"error:", b"ALARM:", b"Grbl ", b"grblHAL ", b"FluidNC ", b"[MSG:")):
                self._event(raw)
            value = esp32.parse_field(key, raw)

    def modes(self, air: bool = False, *, ready: bool = False) -> None:
        records = self._query("$G")
        check(len(records) == 1, "reportIncomplete")
        verify_modes(records[0].value, air, ready=ready)

    def origin(self) -> Point:
        return offsets([e.value for e in self._query("$#")])

    def _boot(self, settle: float, *, status_test: bool = False) -> str:
        """Only tolerate a single startup banner during the isolated opening window."""
        deadline = time.monotonic() + settle
        count = 0
        rom = False
        previous_load = awaiting_load = False
        info = 0
        # A USB read started inside the opening window can return only the
        # first bytes of a greeting. Finish buffered frames before polling,
        # without extending the deadline on each fragment.
        finish_by = deadline + 0.35
        while time.monotonic() < deadline or self.buffer:
            if b"\n" not in self.buffer:
                check(time.monotonic() < finish_by, "timeout", 503)
            self.pulse()
            raw = self._frame()
            if raw is None:
                continue
            count += 1
            check(count <= 24, "badFrame")
            if raw in (b"\n", b"\r\n"):
                continue
            line = raw.removesuffix(b"\n").removesuffix(b"\r")
            if not self.received_banner:
                if previous_load and ROM_ALIGNMENT.fullmatch(line):
                    previous_load = False
                    if self.readback:
                        self.readback.rom = "alignment"
                    awaiting_load = True
                    continue
                previous_load = False
                if awaiting_load and not line.startswith(b"load:"):
                    self._event(raw)
                    raise Problem("badFrame")
                if not info and ROM_LINE.fullmatch(line):
                    previous_load = line.startswith(b"load:")
                    awaiting_load = False
                    if self.readback:
                        self.readback.rom = (
                            "load"
                            if previous_load
                            else "entry"
                            if line.startswith(b"entry ")
                            else "boot"
                        )
                    rom = True
                    continue
                if status_test and info < len(ESP_INFO) and ESP_INFO[info].fullmatch(line):
                    info += 1
                    continue
            event = self.adapter.parse(raw)
            if event.kind == "reset" and not self.received_banner:
                check(event.value.startswith("Grbl 1.1"), "firmware", 409)
                if info:
                    check(
                        info >= 2 and line == b"Grbl 1.1h ['$' for help]",
                        "badFrame",
                    )
                if self.readback and self.readback.rom:
                    self.readback.rom = "banner"
                self.received_banner = True
            elif (
                event.kind == "message"
                and event.value == LOCK_NOTICE
                and self.received_banner
                and not self.lock_notice
            ):
                self.lock_notice = True
            else:
                self._event(raw)
                raise Problem("badFrame")

        check(not (rom or info) or self.received_banner, "badFrame")

        return "esp32" if info else "grbl" if self.received_banner else "none"

    def read_only_status(self, settle: float = 2.0) -> tuple[str, StatusShape]:
        """One status poll for diagnostics, with no identity or motion authority."""
        greeting = self._boot(settle, status_test=True)
        self.phase = "usbFirstStatus"
        self._boundary()
        self._poll()
        for _ in range(512):
            self.pulse()
            raw = self._frame()
            check(time.monotonic() - self.last_poll < STALE, "timeout", 503)
            if raw is None or raw in (b"\n", b"\r\n"):
                continue
            event = self._event(raw)
            check(event.kind == "status", "badFrame")
            self._boundary()
            report: Report = event.value
            return report.state, StatusShape.from_report(report, greeting, self.lock_notice)
        raise Problem("timeout", 503)

    def identify(
        self,
        *,
        settle: float = 2.0,
        air: bool = False,
        air_setting: Literal["required", "survey", "skip"] = "required",
        monitor: bool = False,
    ) -> Evidence:
        """Read-only transaction while external protection is active."""
        check(
            not monitor or (air_setting == "survey" and not air and not self.stoppable),
            "unsafeState",
            409,
        )
        self._boot(settle)
        self.phase = "usbFirstStatus"
        before = self.status()
        # A board that stayed powered across USB disconnect may already
        # report Alarm without repeating its boot message. Only a read-only
        # monitor may observe that state. It never establishes a homing lock.
        observe_alarm = self.lock_notice or (monitor and before.state == "Alarm")
        initial = stationary(before, alarm=observe_alarm, air=air)
        if self.readback:
            self.readback.answered_query()
        self.phase = "usbBuildReply"
        identity = [e.value for e in self._query("$I")]
        firmware = version(identity)
        extra = esp32.queries(identity, firmware)
        if self.readback:
            self.readback.answered_query()
        self.phase = "usbStartupReply"
        startup = self._query("$N")
        check(sorted(e.value for e in startup) == ["$N0=", "$N1="], "usbStartup", 409)
        if self.readback:
            self.readback.answered_query()
        self.phase = "usbSettingsReply"
        settings: dict[int, float] = {}
        for e in self._query("$$"):
            code, value = e.value
            check(code not in settings and value >= 0, "usbSettings", 409)
            settings[code] = value
        if self.readback and settings:
            self.readback.answered_query()
        named: dict[str, str] = {}
        for key in extra:
            if key == "Radio/State" and named.get("Radio/Mode") != "BT":
                continue
            if key == "Air" and air_setting == "skip":
                continue
            if time.monotonic() - self.last_poll >= INTERVAL:
                middle = self.status()
                check(
                    middle.state == before.state
                    and stationary(middle, alarm=observe_alarm, air=air) == initial,
                    "positionChange",
                    409,
                )
            value = self._named(key, survey=air_setting == "survey")
            if value is not None:
                named[key] = value
        self.phase = "usbCoordinateReply"
        self.modes(air, ready=True)
        if self.readback:
            self.readback.answered_query()
        origin = self.origin()
        if self.readback:
            self.readback.answered_query()
        report = self.status()
        check(
            before.state == report.state
            and stationary(report, alarm=observe_alarm, air=air) == initial,
            "positionChange",
            409,
        )
        check(
            not self.lock_notice or report.state == "Alarm" and settings.get(22) == 1, "alarm", 409
        )
        if "WCO" in report.fields:
            check(report.offset == origin, "usbModes", 409)
        self.program_end = "[MSG:Program End]" if extra else "[MSG:Pgm End]"
        return Evidence(firmware, settings, origin, report, named)

    def prepare_control(self, found: Evidence, profile: Profile) -> Evidence:
        """One volatile radio shutdown on explicit setup/open, never on a monitor or action."""
        check(not self.stoppable, "unsafeState", 409)
        if not (
            found.firmware == profile.firmware == esp32.BUILD
            and found.named.get("Radio/Mode") == "BT"
            and found.named.get("Radio/State") == "ON"
        ):
            return found
        # Reject incompatible profiles before touching even the runtime switch.
        validate_settings(found.settings, profile)
        if esp32.profile_checks(found.named, found.settings):
            return found
        self._send("[Radio/State]OFF")
        deadline = time.monotonic() + 3.0
        for expected in (b"[MSG: Radio is Off]", b"ok"):
            while True:
                self.pulse()
                raw = self._frame()
                check(time.monotonic() < deadline, "espRadio", 409)
                if raw is not None:
                    check(raw in (expected + b"\n", expected + b"\r\n"), "espRadio", 409)
                    break
        self.trace.finish("ok")
        self._boundary()
        # A command acknowledgement is not proof of radio state. Repeat the
        # entire transaction and only retain evidence supplied by the device.
        fresh = self.identify(
            settle=0, air_setting="required" if profile.capabilities.air else "skip"
        )
        check(fresh.named.get("Radio/State") == "OFF", "espRadio", 409)
        check(
            fresh.firmware == found.firmware
            and fresh.settings == found.settings
            and fresh.named == {**found.named, "Radio/State": "OFF"}
            and fresh.origin == found.origin
            and fresh.report.state == found.report.state
            and fresh.report.machine == found.report.machine,
            "commissionChanged",
            409,
        )
        return fresh

    def signal(self, value: bytes) -> None:
        check(self.stoppable and value in (HOLD, RESUME), "unsafeState", 409)
        self._write(value)
        self.trace.add(value.decode("ascii"), "sent")

    def home(self) -> None:
        check(self.stoppable, "unsafeState", 409)
        self._send("$H")
        # Standard GRBL does not service ordinary status queries during homing.
        # Continue polling independent inputs and the stop request instead.
        deadline = time.monotonic() + 120
        while True:
            self.pulse()
            check(time.monotonic() < deadline, "timeout", 503)
            raw = self._frame()
            if raw is None:
                continue
            event = self._event(raw)
            check(event.kind == "ack", "uncertain", 409)
            self.trace.finish("ok")
            return

    def execute(
        self,
        line: str,
        *,
        end: bool = False,
        transfer: Transfer | None = None,
        source: int | None = None,
    ) -> None:
        """Exactly one normalized, prevalidated block outstanding."""
        check(self.stoppable and re.fullmatch(r"[GMNSXYFP0-9.+-]{1,79}", line), "usbSubset", 409)
        from openlaserpi.gcode.parser import tokenize

        words, groups = tokenize(line)
        check(
            groups.get("spindle") != 3
            and groups.get("motion", 0) in (0, 1)
            and groups.get("units", 21) == 21
            and groups.get("distance", 90) == 90
            and "I" not in words
            and "J" not in words
            and "R" not in words
            and ("end" in groups) == end,
            "usbSubset",
            409,
        )
        self._send(line, source)
        if transfer is not None:
            transfer.sent += 1
            transfer.line = source
        self._response(end, transfer)

    def set_origin(self) -> None:
        check(self.stoppable, "unsafeState", 409)
        self._send("G92X0Y0")
        self._response(False)

    def drain(self) -> Report:
        check(self.stoppable, "unsafeState", 409)
        self._boundary()
        if self.before_line:
            self.before_line()
        self._write(DRAIN)
        self.trace.sent(DRAIN.decode("ascii").strip(), None)
        self._response(False)
        return self.status()

    def _response(self, end: bool, transfer: Transfer | None = None) -> None:
        accepted = False
        pending = False
        moving = time.monotonic()
        while not accepted or pending:
            self.pulse()
            now = time.monotonic()
            check(not pending or now - self.last_poll < STALE, "timeout", 503)
            check(now - moving < 3.0, "timeout", 503)
            if not pending and now - self.last_poll >= INTERVAL:
                self._poll()
                pending = True
            raw = self._frame()
            if raw is None:
                continue
            event = self._event(raw)
            if event.kind == "status":
                check(pending and time.monotonic() - self.last_poll < STALE, "badFrame")
                report = self._status(event)
                if report.state in ("Run", "Hold"):
                    moving = time.monotonic()
                pending = False
            elif event.kind == "ack":
                check(not accepted, "badFrame")
                accepted = True
                self.trace.finish("ok")
                if transfer is not None:
                    transfer.accepted += 1
            elif (
                end and not accepted and event.kind == "message" and event.value == self.program_end
            ):
                end = False
            else:
                raise Problem("badFrame")

    def stop(self) -> None:
        """Attempt each independent realtime command. A write proves no physical outcome."""
        if self.stoppable and not self.closed:
            self.stoppable = False
            # Attempt both signals before formatting any diagnostic entries.
            results = []
            for value in (HOLD, RESET):
                try:
                    self._write(value)
                    results.append("sent")
                except (OSError, ValueError, Problem):
                    results.append("writeFailed")
            self.trace.finish("noReply")
            for command, result in zip(("!", "Ctrl-X"), results, strict=True):
                self.trace.add(command, result)
        else:
            self.trace.finish("noReply")

    def close(self) -> None:
        self.closed = True
        self.link.close()
