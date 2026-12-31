"""Event-loop side of a supervised USB session. No serial primitives or raw commands."""

import asyncio
import logging
import queue
import sqlite3
import threading
import time
from dataclasses import asdict, dataclass
from typing import TYPE_CHECKING, Any

from openlaserpi.authentication.service import Principal
from openlaserpi.controllers import esp32
from openlaserpi.core import Problem, check, uid
from openlaserpi.gcode.model import Context
from openlaserpi.machine import usb
from openlaserpi.machine.operations import Operation, Permit, manual
from openlaserpi.machine.travel import TARGETED, TravelTarget
from openlaserpi.safety import commission
from openlaserpi.safety.commission import Installation
from openlaserpi.safety.policy import Policy, State
from openlaserpi.transport.trace import Exchange, Trace

if TYPE_CHECKING:
    from openlaserpi.machine.owner import Machine, Run

logger = logging.getLogger(__name__)

REVIEW_NS = 60 * 1_000_000_000


@dataclass(frozen=True)
class Review:
    token: str
    reference: str
    permission: Permit
    epoch: int
    credential: str
    action: str
    emitting: bool
    approval: str
    job: str
    op: Operation | None


class Direct:
    """One explicit connection and at most one outstanding local confirmation."""

    def __init__(self, owner: "Machine"):
        self.m = owner
        self.box: usb.Mailbox | None = None
        self.record: Installation | None = None
        self.watch: asyncio.Task[None] | None = None
        self.owner = ""
        self.operator: Principal | None = None
        self.expires = 0
        self.review: Review | None = None
        self.target = 0
        self.generation = 0
        self.emitting = False
        self.failure: str | None = None
        self.incident: usb.Incident | None = None
        self.readback: dict[str, Any] | None = None
        self.setting_issues: dict[str, list[int]] | None = None
        self.controller_check: esp32.Rejection | None = None
        self.previous_trace: Trace | None = None
        self.checkpoint = lambda: None

    @property
    def active(self) -> bool:
        return self.box is not None

    def _session(self, who: Principal, *, own: bool = True) -> int:
        who.allow("operate")
        check(who.scope == "session", "usbSession", 403)
        if own:
            check(self.active and self.owner == who.key, "usbOwner", 403)
        return who.recheck(self.m.db)

    def require_owner(self, who: Principal) -> None:
        self._session(who)

    def open(self, who: Principal, installation: str | None = None) -> None:
        m = self.m
        expiration = self._session(who, own=False)
        check(m.cfg.serial_control and not m.profile.simulated, "physicalLocked", 403)
        check(not m.busy and not m.fault, "unsafeState", 409)
        record = commission.installed()
        check(installation is None or installation == record.receipt(), "changedState", 409)
        Policy.physical(record, m.profile, m.state, "connect")
        record.bind(m.key, m.revision, m.profile)
        check(
            record.stage == "motion" or m.db.setting("usbMotion") == record.binding(),
            "motionReview",
            409,
        )
        box = usb.Mailbox()
        thread = threading.Thread(
            target=usb.run_usb, args=(box, record, m.profile), name="grbl-usb", daemon=True
        )
        with m.db.atomic():
            m.db.audit(who.id, "usb.open", m.key)
            if record.stage == "motion":
                m.db.set("usbMotion", None)
            # A crash after this commit is an unresolved physical session.
            m.db.set("usbActive", {"profile": m.key, "revision": m.revision})
        m.diagnostics.reviews.clear()
        m.diagnostics.monitor_error = None
        m.state = State.CONNECTING
        m.epoch += 1
        self.owner, self.record, self.box = who.key, record, box
        self.operator = who
        self.incident = None
        self.readback = None
        self.setting_issues = None
        self.controller_check = None
        self.previous_trace = None
        self.expires = expiration
        self.target = self.generation = 0
        self.failure = None
        self.emitting = False
        try:
            thread.start()
        except RuntimeError as exc:
            self._end("linkLost")
            raise Problem("linkLost", 503) from exc
        self.watch = asyncio.create_task(self._supervise(box))

    def close(self, who: Principal) -> None:
        self._session(who, own=False)
        m = self.m
        Policy.physical(self.record, m.profile, m.state, "disconnect")
        box, view = self._current()
        check(
            not m.run and not view.air and view.phase in ("idle", "reference"), "unsafeState", 409
        )
        self.clear()
        box.disconnect.set()
        m.state = State.ABORTING
        m.epoch += 1
        m.db.audit(who.id, "usb.disconnect", m.key)

    def recover(self, who: Principal) -> None:
        m = self.m
        who.allow("admin")
        who.recheck(m.db)
        check(
            not m.busy
            and not m.profile.simulated
            and not m.run
            and m.state in (State.FAULT, State.UNKNOWN, State.ALARM),
            "unsafeState",
            409,
        )
        with m.db.atomic():
            m.db.audit(who.id, "usb.isolated", m.key)
            # A fault interrupts the qualification chain. Require an isolated
            # reference and frame before another powered stage.
            m.db.set("usbMotion", None)
            m.db.set("usbActive", None)
        self.incident = None
        self.readback = None
        self.setting_issues = None
        self.controller_check = None
        self.previous_trace = None
        m.state = State.DISCONNECTED
        m.fault = None
        m.epoch += 1

    def clear(self) -> None:
        self.review = None
        if self.box:
            self.box.requested = 0

    @staticmethod
    def _fresh(v: usb.View) -> bool:
        now = time.monotonic()
        return now - v.stamp < 0.6 and (v.phase == "homing" or now - v.captured < 1.5)

    def _current(self) -> tuple[usb.Mailbox, usb.View]:
        box = self.box
        if not box or not box.view:
            raise Problem("physicalLocked", 403)
        view = box.view
        check(
            not self.m.fault
            and not box.ended.is_set()
            and not box.abort.is_set()
            and not box.disconnect.is_set()
            and not box.failure
            and self._fresh(view),
            "uncertain",
            409,
        )
        check(view.generation == self.generation, "changedState", 409)
        return box, view

    def exchanges(self, who: Principal) -> list[Exchange]:
        self._session(who, own=False)
        trace = self.box.trace if self.box else self.previous_trace
        return trace.snapshot() if trace else []

    def evidence(self) -> usb.ConnectionReport:
        box, view = self._current()
        check(view.phase != "homing" and box.report is not None, "unsafeState", 409)
        assert box.report is not None
        return box.report

    def context(self) -> Context:
        m = self.m
        Policy.physical(self.record, m.profile, m.state, "preflight")
        _, view = self._current()
        check(view.ctx and view.phase == "idle" and not m.run, "referenceRequired", 409)
        assert view.ctx
        check(not view.air, "airActive", 409)
        return view.ctx

    def _ready(self, action: str, emitting: bool) -> tuple[usb.Mailbox, usb.View]:
        m = self.m
        Policy.physical(self.record, m.profile, m.state, action, emitting=emitting)
        box, view = self._current()
        if action == "resume":
            check(
                m.normal_pause and m.run and view.phase == "paused" and box.resume.empty(),
                "resumeBlocked",
                409,
            )
        else:
            check(
                not m.run
                and box.commands.empty()
                and (view.phase == "idle" or (view.phase == "reference" and action == "home")),
                "unsafeState",
                409,
            )
            check(not view.air or action == "air", "airActive", 409)
        levels = view.levels
        if levels:
            check(
                levels.protection
                and levels.enable
                and levels.mode == ("laser" if emitting else "motion"),
                "enableRequired",
                409,
            )
        return box, view

    def plan(
        self,
        who: Principal,
        action: str,
        *,
        job: str = "",
        approval: str = "",
        emitting: bool = False,
        axis: str = "X",
        delta: float = 0,
        speed: float = 600,
        enabled: bool = False,
        target: TravelTarget | None = None,
    ) -> Review:
        self._session(who)
        m = self.m
        if action == "resume":
            emitting = self.emitting
        box, view = self._ready(action, emitting)
        check((target is not None) == (action in TARGETED), "invalid")
        check(bool(job and approval) == (action in ("start", "frame")), "invalid")
        # Never move an earlier confirmation to a different action.
        permission = Permit(time.monotonic_ns(), view.generation)
        op = None
        if action not in ("start", "frame", "resume"):
            if action == "air":
                check(view.air is not None and enabled != view.air, "unsafeState", 409)
            op = manual(
                action,
                permission,
                view.ctx,
                axis=axis,
                delta=delta,
                speed=speed,
                enabled=enabled,
                target=target,
            )
        review = Review(
            uid(), uid(), permission, m.epoch, who.key, action, emitting, approval, job, op
        )
        m.db.audit(who.id, "usb.review." + action, job or m.key)
        self.review = review
        box.requested = permission.requested
        return review

    def validate(
        self, who: Principal, token: str, *, job: str = "", approval: str = "", action: str = ""
    ) -> Review:
        self._session(who)
        review = self.review
        if (
            not review
            or review.credential != who.key
            or not token
            or token != review.token
            or review.job != job
            or review.approval != approval
            or (action and review.action != action)
            or review.epoch != self.m.epoch
            or not 0 <= time.monotonic_ns() - review.permission.requested < REVIEW_NS
        ):
            raise Problem("usbReviewExpired", 409)
        _, view = self._ready(review.action, review.emitting)
        check(
            view.generation == review.permission.generation
            and view.confirmation == review.permission.requested
            and time.monotonic_ns() < view.confirmed_until,
            "localConfirm",
            409,
        )
        return review

    def execute(self, who: Principal, token: str) -> None:
        from openlaserpi.machine.owner import Run

        plan = self.validate(who, token)
        m = self.m
        m.db.audit(who.id, "usb." + plan.action, m.key)
        if plan.action == "resume":
            box, _ = self._ready("resume", self.emitting)
            self.clear()
            box.resume.put_nowait(plan.permission)
            m.normal_pause = False
            m.epoch += 1
            return
        if not plan.op:
            raise Problem("invalid")
        self.begin(Run(plan.action, "", "", plan.op.count, 0, time.monotonic()), plan.op, plan)

    def begin(self, run: "Run", op: Operation, plan: Review) -> None:
        m = self.m
        box, view = self._ready(plan.action, plan.emitting)
        check(
            self.review is plan
            and plan.epoch == m.epoch
            and op.permission == plan.permission
            and view.confirmation == plan.permission.requested
            and op.context == view.ctx
            and op.emitting == plan.emitting
            and plan.action == ("start" if op.kind == "job" else op.kind),
            "changedState",
            409,
        )
        self.clear()
        self.target = view.completed + 1
        self.emitting = op.emitting
        try:
            box.commands.put_nowait(op)
        except queue.Full as exc:
            self.abort("uncertain")
            raise Problem("unsafeState", 409) from exc
        m.run = run
        m.normal_pause = False
        m.state = State.HOMING if op.kind == "home" else State.RUNNING
        m.epoch += 1

    def abort(self, reason: str = "abortRequested") -> None:
        box = self.box
        if box:
            box.abort.set()
            self.failure = reason
            self.clear()
            self.m.normal_pause = False
            self.m.state = State.ABORTING
            self.m.epoch += 1

    def interrupt(self, who: Principal, action: str) -> None:
        # Never wait for a database write, a review or an ownership transfer to stop.
        who.allow("operate")
        m = self.m
        check(self.active, "physicalLocked", 403)
        if action == "abort":
            self.abort()
        else:
            check(action == "pause", "invalid")
            Policy.physical(self.record, m.profile, m.state, action)
            box, view = self._current()
            check(m.run and m.run.kind == "job" and view.phase == "running", "unsafeState", 409)
            box.pause.set()
            self.clear()
        m.db.audit(who.id, "usb." + action, m.key)

    def _progress(self, view: usb.View) -> None:
        m = self.m
        if view.generation != self.generation:
            self.clear()
            self.generation = view.generation
            m.epoch += 1
        if m.state == State.CONNECTING:
            check(view.phase == "reference", "uncertain", 409)
            m.state = State.REFERENCE
            m.epoch += 1
        run = m.run
        if not run:
            return
        done = view.completed == self.target and view.phase == "idle"
        if not done and view.phase in ("idle", "reference", "validating"):
            return  # The worker may still be checking a request.
        if run.kind == "job":
            run.sent = view.sent
            run.accepted = view.accepted
            run.executed = view.executed
            run.simulated = view.seconds
            run.draining = view.phase == "draining"
        if done:
            check(run.kind != "job" or run.executed == run.total, "uncertain", 409)
            if (
                run.kind in ("frame", "dryFrame")
                and run.total > 2
                and self.record
                and self.record.stage == "motion"
            ):
                m.db.set("usbMotion", self.record.binding())
                m.db.audit("controller", "usb.frame.completed", m.key)
            self.clear()
            self.emitting = False
            m._end("completed")
        elif view.phase == "paused" and m.state != State.PAUSED:
            run.paused_at = time.monotonic()
            m.normal_pause = True
            m.state = State.PAUSED
            m.epoch += 1
            self.checkpoint()
        elif view.phase in ("running", "resuming") and m.state == State.PAUSED:
            check(not m.normal_pause and run.paused_at, "uncertain", 409)
            run.paused += time.monotonic() - run.paused_at
            run.paused_at = 0
            m.state = State.RUNNING
            m.epoch += 1
            self.checkpoint()

    def _check_operator(self, box: usb.Mailbox, view: usb.View) -> None:
        # A closed browser keeps its session. Explicit logout, account changes
        # and expiry remove authority, including on an otherwise healthy link.
        who = self.operator
        try:
            if who is None:
                raise Problem("unauthorized", 401)
            self.expires = who.recheck(self.m.db)
            return
        except Problem:
            pass
        m = self.m
        idle = (
            not m.run
            and not view.air
            and view.phase in ("idle", "reference")
            and m.state in (State.IDLE, State.REFERENCE)
            and box.commands.empty()
        )
        if idle:
            self.clear()
            box.disconnect.set()
            m.state = State.ABORTING
            m.epoch += 1
        else:
            self.abort("usbSessionEnded")
        m.db.audit(
            who.id if who else "controller", "usb.session-ended", m.key, "idle" if idle else "stop"
        )

    async def _supervise(self, box: usb.Mailbox) -> None:
        deadline = time.monotonic() + 12
        next_session_check = 0.0
        while not box.ended.is_set():
            try:
                view = box.view
                if (
                    self.review
                    and time.monotonic_ns() - self.review.permission.requested >= REVIEW_NS
                ):
                    self.clear()
                if not box.abort.is_set() and not box.disconnect.is_set() and not box.failure:
                    if view and self._fresh(view):
                        self._progress(view)
                        if time.monotonic() >= next_session_check:
                            self._check_operator(box, view)
                            next_session_check = time.monotonic() + 0.75
                    elif view or time.monotonic() > deadline:
                        self.abort("timeout")
            except sqlite3.Error:
                self.abort("historyUnavailable")
            except Exception:
                self.abort("uncertain")
                logger.error("USB supervision failed")
            await asyncio.sleep(0.035)
        # An orderly closing acknowledgement is the only success path here.
        error = self.failure or box.failure
        if not error and (not box.disconnect.is_set() or self.m.run):
            error = "uncertain"
        self._end(error)

    def _end(self, error: str | None) -> None:
        m = self.m
        self.clear()
        self.incident = self.box.incident if error and self.box else None
        self.readback = (
            self.box.readback if error and self.box and self.box.failure == error else None
        )
        self.setting_issues = (
            self.box.setting_issues if error and self.box and self.box.failure == error else None
        )
        self.controller_check = (
            self.box.controller_check if error and self.box and self.box.failure == error else None
        )
        self.previous_trace = self.box.trace if error and self.box else None
        if m.run and self.incident:
            # Final counts can be newer than the last rate-limited live snapshot.
            saved = self.incident
            m.run.sent, m.run.accepted, m.run.executed = saved.sent, saved.accepted, saved.executed
            m.run.incident = asdict(saved)
        elif (
            m.run
            and self.box
            and self.box.view
            and self.box.view.phase not in ("idle", "reference", "validating")
        ):
            view = self.box.view
            m.run.sent, m.run.accepted, m.run.executed = view.sent, view.accepted, view.executed
        self.owner = ""
        self.operator = None
        self.expires = 0
        self.box = None
        self.record = None
        self.watch = None
        self.failure = None
        self.emitting = False
        if error:
            m._end("interrupted" if error == "restart" else "failed", error)
        else:
            m.state = State.DISCONNECTED
            m.epoch += 1
        try:
            with m.db.atomic():
                m.db.audit("controller", "usb.closed", m.key, error or "ok")
                if not error:
                    m.db.set("usbActive", None)
        except sqlite3.Error:
            m.storage_fault()

    async def shutdown(self) -> None:
        watch = self.watch
        if watch and self.box:
            if (
                not self.m.run
                and self.m.state in (State.IDLE, State.REFERENCE)
                and (self.box.view and not self.box.view.air)
            ):
                self.box.disconnect.set()
            else:
                self.abort("restart")
            # A blocked device must not let shutdown run any follow-up action.
            # Persisted intent remains unresolved across process restarts.
            done, _ = await asyncio.wait({watch}, timeout=3)
            if not done:
                watch.cancel()
                await asyncio.gather(watch, return_exceptions=True)
                self._end("uncertain")

    def snapshot(self, viewer: str = "") -> dict[str, Any]:
        m = self.m
        box, record = self.box, self.record
        view = box.view if box else None
        if (
            not box
            or box.ended.is_set()
            or box.abort.is_set()
            or box.failure
            or not view
            or not self._fresh(view)
        ):
            view = None
        fresh = bool(view and view.phase != "homing" and time.monotonic() - view.captured <= 1.5)
        ctx = view.ctx if view and fresh else None
        levels = view.levels if view else None
        owned = bool(viewer and self.owner == viewer and box)
        plan = self.review if owned else None
        now = time.monotonic_ns()
        pending_until = plan.permission.requested + REVIEW_NS if plan else 0
        confirmed_until = (
            min(pending_until, view.confirmed_until)
            if plan and view and view.confirmation == plan.permission.requested
            else 0
        )
        return {
            "usb": {
                "owned": owned,
                "incident": asdict(self.incident) if self.incident and m.fault else None,
                "readback": self.readback if viewer and m.fault else None,
                "settingIssues": self.setting_issues if viewer and m.fault else None,
                "controllerCheck": self.controller_check if viewer and m.fault else None,
                "sessionSeconds": max(0, self.expires - int(time.time())) if owned else None,
                "sampleMs": max(0, int((time.monotonic() - view.captured) * 1000))
                if view and fresh
                else None,
                "steps": [ctx.physical.steps_x, ctx.physical.steps_y]
                if ctx and ctx.physical
                else None,
                "reviewMs": max(0, (pending_until - now) // 1_000_000),
                "confirmationMs": max(0, (confirmed_until - now) // 1_000_000),
                "enabled": m.cfg.serial_control,
                "active": bool(box),
                "stage": record.stage if record else None,
                "method": ("key" if record.localKey else "gpio") if record else None,
                "reference": record.reference if record else None,
                "phase": view.phase if view else None,
                "controller": view.controller if view and fresh else None,
                "raw": view.raw if view and fresh else None,
                "levels": asdict(levels) if levels else None,
                "request": plan.action if plan else None,
                "requestId": plan.reference if plan else None,
                "confirmed": now < confirmed_until,
                "uncertain": bool(
                    m.fault
                    or (
                        box
                        and (
                            box.abort.is_set()
                            or box.failure
                            or (not view and m.state != State.CONNECTING)
                        )
                    )
                ),
                "resume": owned and m.normal_pause,
                "feedLimit": ctx.feed if ctx else None,
            },
            "connected": bool(view),
            "position": ctx.position if ctx else None,
            "offset": ctx.offset if ctx else None,
            "work": [round(p - o, 10) for p, o in zip(ctx.position, ctx.offset, strict=True)]
            if ctx
            else None,
            "feed": view.feed if view and fresh else None,
            "pwm": view.spindle if view and fresh else None,
            "air": view.air if view and fresh and m.profile.capabilities.air else None,
            "job": m.run.public(1) if m.run else None,
        }
