"""Single-loop control authority. Synchronous transitions precede every await."""

import asyncio
import logging
import sqlite3
import time
from collections import deque
from collections.abc import AsyncIterator, Callable, Iterable
from dataclasses import dataclass
from itertools import islice
from math import dist
from typing import Any

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers.grbl import HOLD, RESET, RESUME
from openlaserpi.controllers.simulator import Failure, VirtualSerial
from openlaserpi.core import Config, Problem, check
from openlaserpi.database.store import Store, now
from openlaserpi.gcode.model import Block, Context, Point
from openlaserpi.machine.diagnostics import Diagnostics
from openlaserpi.machine.direct import Direct
from openlaserpi.machine.travel import TARGETED, TravelTarget, plan_target, rectangle
from openlaserpi.safety.commission import identity
from openlaserpi.safety.policy import Policy, State

logger = logging.getLogger(__name__)
ACTIVE = (State.RUNNING, State.PAUSED, State.ABORTING, State.HOMING)


@dataclass
class Run:
    kind: str
    id: str
    name: str
    total: int
    estimate: float
    started: float
    sent: int = 0
    accepted: int = 0
    executed: int = 0
    simulated: float = 0
    paused: float = 0
    paused_at: float = 0
    draining: bool = False
    incident: dict[str, Any] | None = None
    frame_ref: str | None = None

    def public(self, rate: float) -> dict[str, Any]:
        elapsed = (self.paused_at or time.monotonic()) - self.started - self.paused
        return {
            **({"frameRef": self.frame_ref} if self.frame_ref else {}),
            "kind": self.kind,
            "id": self.id,
            "name": self.name,
            "total": self.total,
            "sent": self.sent,
            "accepted": self.accepted,
            "executed": self.executed,
            "elapsed": round(elapsed, 2),
            "progress": min(9999, 10000 * self.executed // max(1, self.total)) / 100,
            "draining": self.draining,
            "eta": round(max(0, self.estimate - self.simulated) / rate, 1),
        }


async def read_blocks(blocks: Iterable[Block], job: bool) -> AsyncIterator[Block]:
    """Run the second parser pass off the control loop in bounded batches."""
    if not job:
        for block in blocks:
            yield block
        return
    iterator = iter(blocks)
    while batch := await asyncio.to_thread(tuple, islice(iterator, 256)):
        for block in batch:
            yield block


class Machine:
    def __init__(self, db: Store, cfg: Config):
        self.db = db
        self.cfg = cfg
        self.epoch = 0
        self.resume_event = asyncio.Event()
        self.resume_event.set()
        self.task: asyncio.Task[None] | None = None
        self.run: Run | None = None
        self._completed_frame: tuple[int, str] | None = None
        self.state = State.DISCONNECTED
        self.fault: str | None = None
        self.normal_pause = False
        self.diagnostics = Diagnostics()
        self.usb = Direct(self)
        self.wire: VirtualSerial | None = None
        self.offset: Point = (0, 0, 0)
        self.log: deque[dict[str, Any]] = deque(maxlen=60)
        self.finished: Callable[[Run, str, str | None], None] | None = None
        self.select(db.setting("profile", "simulator"))
        if not self.profile.simulated and db.setting("usbActive"):
            self.state = State.UNKNOWN
            self.fault = "uncertain"

    @property
    def busy(self) -> bool:
        return self.state in ACTIVE or self.diagnostics.busy or self.usb.active

    def require_selectable(self) -> None:
        check(
            not self.busy and self.fault is None and self.state in (State.DISCONNECTED, State.IDLE),
            "unsafeState",
            409,
        )

    def select(self, key: str) -> None:
        self.require_selectable()
        row = self.db.record("profiles", key)
        profile = Profile.model_validate(row["data"])
        if self.wire:
            self.wire.close()
        self.wire = None
        self.offset = (0, 0, 0)
        self.profile = profile
        self.key = key
        self.revision = row["revision"]
        self.state = State.DISCONNECTED
        self.epoch += 1
        self.diagnostics.reviews.clear()
        self.diagnostics.monitor_error = None
        self.log.clear()
        if profile.simulated:
            self.connect()

    def allow(self, action: str) -> None:
        check(self.fault != "historyUnavailable", "historyUnavailable", 503)
        if self.wire and not self.fault and action not in ("abort", "disconnect", "recover"):
            try:
                self.wire.poll()
            except Problem as exc:
                self.stop("failed", exc.code)
                raise
        Policy.authorize(
            self.profile,
            self.state,
            action,
            self.normal_pause,
            bool(self.wire and self.wire.open and not self.fault),
        )
        check(not self.diagnostics.busy, "unsafeState", 409)

    def connect(self) -> None:
        self.allow("connect")
        self.state = State.CONNECTING
        self.wire = VirtualSerial()
        self.offset = (0, 0, 0)
        self.fault = None
        self.state = State.IDLE
        self.epoch += 1

    def ctx(self) -> Context:
        if not self.profile.simulated:
            return self.usb.context()
        self.allow("preflight")
        p = self.profile
        if not self.wire or not (p.width and p.height and p.maxFeed and p.maxPower):
            raise Problem("profileMismatch")
        return Context(
            self.wire.position,
            self.offset,
            p.width,
            p.height,
            p.maxFeed,
            p.maxPower,
            p.capabilities.air,
        )

    @property
    def completed_frame(self) -> str | None:
        # Only the untouched idle state reached by this exact contour qualifies.
        receipt = self._completed_frame
        if receipt and receipt[0] == self.epoch and self.state == State.IDLE and not self.fault:
            return receipt[1]
        return None

    def snapshot(self, viewer: str = "") -> dict[str, Any]:
        live = (
            self.wire
            if self.wire
            and self.wire.open
            and self.state not in (State.UNKNOWN, State.FAULT, State.DISCONNECTED)
            else None
        )
        turning = bool(
            live
            and self.profile.axes == "XYA"
            and live.active
            and live.active.start[2] != live.active.end[2]
        )
        return {
            "state": self.state,
            "profile": self.profile.model_dump(),
            "profileId": self.key,
            "profileDigest": identity(self.profile),
            "revision": self.revision,
            "simulation": self.profile.simulated,
            "epoch": self.epoch,
            "completedFrame": self.completed_frame,
            "inspection": self.diagnostics.busy,
            "observation": self.diagnostics.observation.snapshot()
            if self.diagnostics.busy and self.diagnostics.observation
            else None,
            "fault": self.fault,
            "connected": bool(live),
            "position": live.position if live else None,
            "offset": self.offset if live else None,
            "work": [round(p - o, 10) for p, o in zip(live.position, self.offset, strict=True)]
            if live
            else None,
            "feed": live.feed if live and not turning else None,
            "angularFeed": live.feed if live and turning else None,
            "pwm": live.pwm if live else None,
            "air": live.air if live and self.profile.capabilities.air else None,
            "job": self.run.public(self.cfg.simulation_rate) if self.run else None,
            "rate": self.cfg.simulation_rate if live else None,
            **(self.usb.snapshot(viewer) if not self.profile.simulated else {}),
            **(self.diagnostics.monitor.snapshot(viewer) if self.diagnostics.monitor else {}),
            **(
                {"monitorError": self.diagnostics.monitor_error}
                if self.diagnostics.monitor_error and viewer
                else {}
            ),
        }

    def log_line(self, command: str, reply: str) -> None:
        self.log.appendleft({"time": now(), "command": command, "reply": reply})

    def console(self, query: str) -> str:
        self.allow("console")
        ctx = self.ctx()
        results = {
            "?": f"<Idle|MPos:{','.join(f'{v:.3f}' for v in ctx.position)}|FS:0,0>",
            "$I": "[VER:1.1h.20260101:OpenLaserPi Simulator]",
            "$$": f"$13=0\n$30={ctx.power}\n$31=0\n$32=1\n$110={ctx.feed}\n$111={ctx.feed}\n$130={ctx.width}\n$131={ctx.height}",
            "$G": "[GC:G0 G54 G17 G21 G90 G94 M5 "
            + ("M8" if self.wire and self.wire.air else "M9")
            + "]",
            "$#": f"[G54:{','.join(f'{v:.3f}' for v in self.offset)}]",
        }
        check(query in results, "query")
        self.log_line(query, results[query])
        return results[query]

    @staticmethod
    def _signal(wire: VirtualSerial, signal: bytes) -> bool:
        """A missing or partial write does not prove a change of state."""
        try:
            return wire.open and wire.write(signal) == len(signal)
        except (OSError, Problem):
            return False

    def _realtime(self, wire: VirtualSerial, signal: bytes) -> None:
        if not self._signal(wire, signal):
            self.stop("failed", "uncertain")
            raise Problem("uncertain", 503)

    def control(
        self,
        action: str,
        actor: str,
        *,
        axis: str = "X",
        delta: float = 0,
        speed: float = 600,
        angularSpeed: float = 180,
        enabled: bool = False,
        bounds: list[float] | None = None,
        frame_ref: str | None = None,
        target: TravelTarget | None = None,
    ) -> None:
        self.allow(action)
        if action not in ("pause", "abort"):
            check((target is not None) == (action in TARGETED), "invalid")
        # Attempt a hold or stop before any storage work, even on a full disk.
        if action not in ("abort", "pause"):
            self.db.audit(actor, "control." + action, self.key)
        wire = self.wire
        if action == "connect":
            self.connect()
            return
        if action == "recover":
            if wire:
                wire.close()
            self.wire = None
            self.fault = None
            self.state = State.DISCONNECTED
            self.epoch += 1
            return
        if not wire:
            raise Problem("linkLost")
        if action == "disconnect":
            wire.close()
            self.wire = None
            self.state = State.DISCONNECTED
        elif action == "pause" and self.run:
            check(not self.run.draining, "unsafeState", 409)
            self._realtime(wire, HOLD)
            self.run.paused_at = time.monotonic()
            self.resume_event.clear()
            self.normal_pause = True
            self.state = State.PAUSED
        elif action == "resume" and self.run:
            self._realtime(wire, RESUME)
            self.resume_event.set()
            self.run.paused += time.monotonic() - self.run.paused_at
            self.run.paused_at = 0
            self.normal_pause = False
            self.state = State.RUNNING
        elif action == "abort":
            check(self.stop("aborted"), "uncertain", 503)
        elif action == "origin":
            self.offset = wire.position
        elif action == "air":
            wire.air = enabled
        else:
            ctx = self.ctx()
            check(1 <= speed <= ctx.feed and 1 <= angularSpeed <= 3600, "feed")
            x, y, z = ctx.position
            path: list[Point] = []
            if action in TARGETED:
                path = plan_target(action, ctx, target)
            elif action == "jog":
                check(axis in list(self.profile.axes) and 0 < abs(delta) <= 100, "axis")
                path = [
                    (
                        x + (delta if axis == "X" else 0),
                        y + (delta if axis == "Y" else 0),
                        z + (delta if axis in ("Z", "A") else 0),
                    )
                ]
            elif action == "home":
                path = [(0, 0, 0)]
            elif action == "return":
                path = [self.offset]
            elif action == "frame" and bounds and len(bounds) == 4:
                x1, y1, x2, y2 = bounds
                path = rectangle(x1, y1, x2, y2, z)
            else:
                raise Problem("invalid")
            # Travel and angular distance have distinct units and feed limits.
            rotary = self.profile.axes == "XYA"
            if rotary and path[0][2] != z and path[0][:2] != (x, y):
                path.insert(0, (path[0][0], path[0][1], z))
            blocks = []
            prev = ctx.position
            for index, pt in enumerate(path):
                valid_z = (
                    abs(pt[2]) <= 360
                    if self.profile.axes == "XYA"
                    else 0 <= pt[2] <= (self.profile.zTravel or 0)
                )
                check(ctx.valid(*pt[:2]) and valid_z, "bounds")
                angular = rotary and pt[2] != prev[2]
                feed = angularSpeed if angular else speed
                coordinates = " ".join(
                    f"{ax}{coord:.5f}" for ax, coord in zip(self.profile.axes, pt, strict=False)
                )
                blocks.append(Block(index + 1, f"G0 {coordinates} S0", prev, pt, feed))
                prev = pt
            run = Run(
                action, "", "", len(blocks), sum(b.duration for b in blocks), time.monotonic()
            )
            if action == "frame":
                run.frame_ref = frame_ref
            self.start(run, blocks)
        self.epoch += 1
        if action in ("abort", "pause"):
            self.db.audit(actor, "control." + action, self.key)

    def start(self, run: Run, blocks: Iterable[Block]) -> None:
        self.allow("start")
        check(self.run is None and self.task is None, "unsafeState", 409)
        self.run = run
        self.state = State.HOMING if run.kind == "home" else State.RUNNING
        self.epoch += 1
        self.task = asyncio.create_task(self._stream(blocks, run))

    async def _wait_for_resume(self, wire: VirtualSerial) -> None:
        # Even a pause between two zero-length blocks must observe queued faults.
        while not self.resume_event.is_set():
            wire.poll()
            try:
                async with asyncio.timeout(0.1):
                    await self.resume_event.wait()
            except TimeoutError:
                continue

    async def _stream(self, blocks: Iterable[Block], run: Run) -> None:
        wire = self.wire
        assert wire
        # Apply the unused fraction of a tick to subsequent short segments.
        # A dense raster must not pay one complete sleep per pixel.
        credit = 0.0
        try:
            async for block in read_blocks(blocks, run.kind == "job"):
                await self._wait_for_resume(wire)
                check(self.state in (State.RUNNING, State.HOMING) and wire.open, "linkLost")
                check(dist(wire.position, block.start) < 1e-5, "uncertain")
                run.sent += 1
                async with asyncio.timeout(1.5):
                    await wire.accept(block)
                run.accepted += 1
                self.log_line(block.code, "ok")
                last = time.monotonic()
                stalled = 0.0
                while wire.active:
                    if credit > 0 and not wire.hold and not wire.blocked:
                        used = min(credit, block.duration - wire.elapsed)
                        wire.advance(used)
                        run.simulated += used
                        credit = max(0.0, credit - used)
                        if not wire.active:
                            break
                    await asyncio.sleep(0.02)
                    tick = time.monotonic()
                    elapsed = tick - last
                    last = tick
                    # An alarm, reset or lost link still matters during a normal hold.
                    wire.poll()
                    if self.state == State.PAUSED:
                        continue
                    if wire.blocked:
                        stalled += elapsed
                        check(stalled < 2, "timeout")
                    else:
                        credit = min(0.1, elapsed) * self.cfg.simulation_rate
                run.executed += 1
                if run.executed % 32 == 0:
                    await asyncio.sleep(0)
            await self._wait_for_resume(wire)
            check(run.executed == run.total, "uncertain")
            run.draining = True
            async with asyncio.timeout(1.5):
                await wire.drain()
            check(self.state != State.PAUSED and wire.open, "uncertain")
            self._end("completed")
        except asyncio.CancelledError:
            raise
        except TimeoutError:
            self.stop("failed", "timeout")
        except Problem as exc:
            self.stop("failed", exc.code)
        except Exception:
            logger.exception("Unexpected simulation failure")
            self.stop("failed", "internal")

    def _end(self, state: str, error: str | None = None) -> None:
        run = self.run
        self.run = None
        self.task = None
        self.normal_pause = False
        self.resume_event.set()
        self.fault = error
        self.state = (
            State.ALARM
            if error in ("alarm", "door")
            else State.UNKNOWN
            if error in ("uncertain", "linkLost", "timeout")
            else State.FAULT
            if error
            else State.IDLE
        )
        if self.wire:
            self.wire.air = False
            self.wire.feed = self.wire.pwm = 0
        self.epoch += 1
        self._completed_frame = None
        if run and run.kind == "frame" and run.frame_ref and state == "completed" and not error:
            self._completed_frame = (self.epoch, run.frame_ref)
        if run and self.finished and run.kind == "job":
            try:
                self.finished(run, state, error)
            except sqlite3.Error:
                self.storage_fault()

    def storage_fault(self) -> None:
        """Keep failed persistence visible. Uncommitted jobs reconcile on restart."""
        logger.error("Job history or audit write failed")
        if self.usb.active:
            self.usb.abort("historyUnavailable")
            return
        if self.run:
            self.stop("failed", "historyUnavailable")
            return
        self.fault = "historyUnavailable"
        self.state = State.FAULT
        self.epoch += 1

    def stop(self, outcome: str, error: str | None = None) -> bool:
        if self.usb.active:
            self.usb.abort(error or "abortRequested")
            return False
        self.state = State.ABORTING
        if self.task and self.task != asyncio.current_task():
            self.task.cancel()
        wire = self.wire
        stopped = False
        if wire and wire.open:
            # Try reset independently even when the previous hold failed.
            held = self._signal(wire, HOLD)
            reset = self._signal(wire, RESET)
            # Only the in-memory simulator can directly confirm this state.
            stopped = (
                held
                and reset
                and wire.open
                and wire.active is None
                and not wire.feed
                and not wire.pwm
                and not wire.air
            )
            wire.frames.clear()
        if wire and (not stopped or error in ("uncertain", "linkLost", "timeout")):
            # Even a successful fallback reset does not rehabilitate this link.
            wire.close()
        if not stopped:
            if error not in ("historyUnavailable", "linkLost"):
                error = "uncertain"
            if outcome == "aborted":
                outcome = "failed"
        self._end(outcome, error)
        return stopped

    def inject(self, kind: Failure) -> None:
        check(
            self.profile.simulated
            and self.wire
            and self.wire.open
            and self.state in (State.IDLE, *ACTIVE),
            "unsafeState",
            409,
        )
        assert self.wire
        if kind == "linkLost":
            self.wire.close()
        if kind == "stall":
            check(self.run, "unsafeState", 409)
            self.wire.blocked = True
            return
        self.stop("failed", kind)

    async def shutdown(self) -> None:
        await self.usb.shutdown()
        await self.diagnostics.close()
        task = self.task
        if task:
            self.stop("interrupted", "restart")
            await asyncio.gather(task, return_exceptions=True)
        if self.wire:
            self.wire.close()
