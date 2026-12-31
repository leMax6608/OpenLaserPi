"""Persistent job intent and expiring, single-use approvals."""

import asyncio
import io
import json
import logging
import secrets
import sqlite3
import time
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import asdict, dataclass, field, replace
from typing import Any

from openlaserpi.authentication.service import Principal
from openlaserpi.core import Problem, check, uid
from openlaserpi.database.store import Store, now
from openlaserpi.gcode.inspection import CheckedProgram, inspect_program
from openlaserpi.gcode.model import Block, Context
from openlaserpi.gcode.parser import parse
from openlaserpi.gcode.preview import preview
from openlaserpi.jobs.library import Library
from openlaserpi.jobs.review import ExportReview, compare, measured_sheet
from openlaserpi.machine.operations import Operation, manual
from openlaserpi.machine.owner import Machine, Run

logger = logging.getLogger(__name__)

COLUMNS = "id,name,file_id,hash,state,created,started,finished,duration,accepted,total,error,owner,executed,sent,estimate"


def interpret(content: bytes, ctx: Context) -> Iterator[Block]:
    with io.TextIOWrapper(io.BytesIO(content), encoding="ascii") as lines:
        yield from parse(lines, ctx)


def evaluate(library: Library, sha: str, ctx: Context) -> dict[str, Any]:
    """Stream previews from the same verified file handle without pinning a full copy."""
    with library.verified(sha) as f, io.TextIOWrapper(f, encoding="ascii") as lines:
        return preview(iter(lambda: lines.readline(4097), ""), ctx)


def physical_check(
    library: Library, sha: str, ctx: Context
) -> tuple[CheckedProgram, dict[str, Any]]:
    with library.verified(sha) as f:
        return inspect_program(f, sha, ctx)


def prepare(library: Library, sha: str, ctx: Context) -> tuple[bytes, dict[str, Any]]:
    """Only execution retains immutable instructions for the lifetime of the run."""
    content = library.read(sha)
    with io.TextIOWrapper(io.BytesIO(content), encoding="ascii") as lines:
        return content, preview(lines, ctx)


@dataclass(frozen=True)
class Approval:
    actor: str
    credential: str
    job: str
    epoch: int
    stamp: float
    fingerprint: tuple[Any, ...]
    ctx: Context
    emitting: bool = False
    program: CheckedProgram | None = None
    frame_ref: str = field(default_factory=uid)
    recheck: bool = False


@dataclass(frozen=True)
class Framed:
    """One follow-up inspection. No program, approval token or permission to move."""

    reference: str
    job: str
    credential: str = field(repr=False)
    fingerprint: tuple[Any, ...]
    offset: tuple[float, ...]
    bounds: tuple[float, ...]
    recheck: bool


class Scheduler:
    def __init__(self, db: Store, machine: Machine, library: Library, worker: asyncio.Semaphore):
        self.db = db
        self.machine = machine
        self.library = library
        self.worker = worker
        self.last_checkpoint = 0.0
        self.approvals: dict[str, Approval] = {}
        self.framed: Framed | None = None
        machine.finished = self.finish
        machine.usb.checkpoint = self.checkpoint
        self.before_start: Callable[[str], Awaitable[None]] | None = None
        self.observers: list[Callable[[dict[str, Any]], None]] = []

    @staticmethod
    def deliver(callback: Callable[[dict[str, Any]], None], event: dict[str, Any]) -> None:
        try:
            callback(event)
        except Exception:
            # Observer exceptions can contain private job or device information.
            logger.warning("Job observer unavailable")

    def event(self, key: str, state: str, error: str | None = None) -> None:
        for callback in self.observers:
            asyncio.get_running_loop().call_soon(
                self.deliver,
                callback,
                {
                    "id": key,
                    "time": now(),
                    "simulation": self.machine.profile.simulated,
                    "state": state,
                    "fault": error,
                },
            )

    def job(self, key: str) -> dict[str, Any]:
        row = self.db.get("SELECT * FROM jobs WHERE id=?", key)
        row["metadata"] = json.loads(row["metadata"])
        row["profile"] = json.loads(row["profile"])
        return row

    def queue(
        self,
        key: str,
        actor: str,
        material: str = "",
        project: str = "",
        review: ExportReview | None = None,
        *,
        reuse: bool = False,
    ) -> dict[str, Any]:
        item = self.library.file(key)
        check(item["kind"] == "gcode", "compiled")
        source, design_hash = self.library.origin(key)
        meta: dict[str, Any] = {
            "size": item["size"],
            "fileRevision": item["revision"],
            "source": source,
            "material": material or source.get("material", ""),
            "project": project or source.get("project", ""),
        }
        if review:
            m = self.machine
            meta["review"] = review.bind(m.ctx(), m.key, m.revision)
        return self._insert(item["name"], key, item["hash"], meta, actor, design_hash, reuse=reuse)

    def repeat(self, job: str, actor: str, *, for_review: bool = False) -> dict[str, Any]:
        row = self.job(job)
        check(row["state"] not in ("queued", "running", "paused", "aborting"), "unsafeState", 409)
        if for_review:
            # A one-click review must never silently retarget even plain G-code.
            self.require_profile(row)
            self.machine.ctx()
        # Never reuse a previous runtime pose. Explicit placement constraints
        # are retained and compared against the new live pose.
        meta = {
            k: v
            for k, v in row["metadata"].items()
            if k
            not in ("position", "offset", "simulationRate", "resolution", "commission", "incident")
        }
        return self._insert(
            row["name"],
            row["file_id"],
            row["hash"],
            {**meta, "repeat": job},
            actor,
            row["design_hash"],
        )

    def _insert(
        self,
        name: str,
        file: str,
        sha: str,
        meta: dict[str, Any],
        actor: str,
        design_hash: str | None,
        *,
        reuse: bool = False,
    ) -> dict[str, Any]:
        m = self.machine
        if not m.profile.simulated:
            m.ctx()
        if "review" in meta:
            compare(meta["review"], m.ctx(), m.key, m.revision)
        if source := meta.get("source"):
            if sheet := measured_sheet(source):
                check(sheet.fits(m.ctx()), "sheetBed", 409)
            if source.get("profile"):
                check(source["profile"] == m.profile.model_dump(), "profileMismatch")
                if "profileRevision" in source:
                    check(
                        source["profileRevision"] == m.revision
                        and source.get("profileId") == m.key,
                        "programProfileChanged",
                        409,
                    )
        profile = json.dumps({"id": m.key, "revision": m.revision, "data": m.profile.model_dump()})
        metadata = json.dumps(meta)
        if reuse:
            # Match the entire queued intention, including placement constraints.
            # Do not mutate it or revive a completed, failed or interrupted job.
            match = self.db.one(
                f"""SELECT {COLUMNS} FROM jobs WHERE state='queued' AND owner=? AND file_id=?
                AND name=? AND hash=? AND design_hash IS ? AND profile=? AND metadata=?
                ORDER BY created DESC, rowid DESC LIMIT 1""",
                actor,
                file,
                name,
                sha,
                design_hash,
                profile,
                metadata,
            )
            if match:
                self.db.audit(actor, "job.reuse", match["id"])
                return {**match, "reused": True}
        check(self.db.get("SELECT count(*) n FROM jobs WHERE state='queued'")["n"] < 100, "limit")
        key = uid()
        self.db.reserve()
        with self.db.atomic():
            self.db.execute(
                """INSERT INTO jobs(id,name,file_id,hash,instructions,profile,metadata,state,created,owner,size,design_hash)
             VALUES(?,?,?,?,?,?,?,'queued',?,?,?,?)""",
                key,
                name,
                file,
                sha,
                sha,
                profile,
                metadata,
                now(),
                actor,
                meta["size"],
                design_hash,
            )
            self.db.execute("UPDATE files SET used=? WHERE id=?", now(), file)
            self.db.audit(actor, "job.queue", key)
        return self.db.get(f"SELECT {COLUMNS} FROM jobs WHERE id=?", key)

    def require_profile(self, row: dict[str, Any]) -> None:
        m = self.machine
        check(
            row["profile"] == {"id": m.key, "revision": m.revision, "data": m.profile.model_dump()},
            "profileMismatch",
        )

    def current(self, row: dict[str, Any]) -> tuple[Any, ...]:
        m = self.machine
        check(row["state"] == "queued", "unsafeState", 409)
        self.require_profile(row)
        sheet = measured_sheet(row["metadata"].get("source", {}))
        if sheet:
            check(sheet.fits(m.ctx()), "sheetBed", 409)
        if "review" in row["metadata"]:
            compare(row["metadata"]["review"], m.ctx(), m.key, m.revision)
        file = self.db.one("SELECT revision,hash FROM files WHERE id=?", row["file_id"])
        return (
            row["hash"],
            json.dumps(row["metadata"].get("review"), sort_keys=True),
            (sheet.width, sheet.height, sheet.margin) if sheet else None,
            m.key,
            m.revision,
            file["revision"] if file else None,
            file["hash"] if file else None,
        )

    def framing(self, key: str) -> bool:
        run, frame = self.machine.run, self.framed
        return bool(run and frame and frame.job == key and run.frame_ref == frame.reference)

    async def preflight(
        self, key: str, who: Principal, after_frame: str | None = None
    ) -> dict[str, Any]:
        if not self.machine.profile.simulated and self.machine.usb.active:
            self.machine.usb.require_owner(who)
        actor = who.id
        row = self.job(key)
        frame = self.framed if after_frame else None
        if after_frame:
            check(
                frame
                and frame.recheck
                and frame.job == key
                and frame.credential == who.key
                and frame.reference == after_frame == self.machine.completed_frame,
                "changedState",
                409,
            )
            # Consume before doing any asynchronous work. A lost reply or failed
            # follow-up requires a manual check and can never trigger a retry.
            self.framed = None
        try:
            ctx = self.machine.ctx()
            approval = Approval(
                actor, who.key, key, self.machine.epoch, time.monotonic(), self.current(row), ctx
            )
            if frame:
                check(
                    frame.offset == ctx.offset and frame.fingerprint == approval.fingerprint,
                    "changedState",
                    409,
                )
            async with self.worker:
                if ctx.physical:
                    program, report = await asyncio.to_thread(
                        physical_check, self.library, row["hash"], ctx
                    )
                    # Start the review period only once the check is complete.
                    # The original pose, epoch and credential must still match.
                    approval = replace(approval, program=program, stamp=time.monotonic())
                else:
                    report = await asyncio.to_thread(evaluate, self.library, row["hash"], ctx)
            self.verify(approval, key, who)
            recheck = report["program"]["startDependent"] is False and not row["metadata"].get(
                "review", {}
            ).get("placement")
            if frame:
                check(recheck and frame.bounds == tuple(report["frameBounds"]), "changedState", 409)
        except Problem as exc:
            self.db.execute("UPDATE jobs SET error=? WHERE id=? AND state='queued'", exc.code, key)
            self.db.audit(actor, "job.check", key, exc.code)
            raise
        while len(self.approvals) >= 32:
            self.approvals.pop(next(iter(self.approvals)))
        nonce = secrets.token_urlsafe(32)
        self.approvals[nonce] = replace(
            approval, emitting=bool(report["markBounds"]), recheck=recheck
        )
        self.db.execute(
            "UPDATE jobs SET total=?,estimate=?,error=NULL WHERE id=?",
            report["total"],
            report["seconds"],
            key,
        )
        self.db.audit(actor, "job.check", key)
        return {
            "approval": nonce,
            "frameRef": approval.frame_ref,
            "canRecheck": recheck,
            "expires": now() + int(120 - (time.monotonic() - approval.stamp)),
            "preview": report,
        }

    def verify(self, approval: Approval, key: str, who: Principal) -> dict[str, Any]:
        who.recheck(self.db)
        who.allow("operate")
        if approval.ctx.physical:
            self.machine.usb.require_owner(who)
        check(
            approval.actor == who.id
            and approval.credential == who.key
            and approval.job == key
            and self.machine.epoch == approval.epoch
            and time.monotonic() - approval.stamp < 120,
            "expired",
            409,
        )
        row = self.job(key)
        check(
            self.machine.ctx() == approval.ctx and self.current(row) == approval.fingerprint,
            "expired",
            409,
        )
        return row

    def reviewed(self, key: str, nonce: str, who: Principal) -> Approval:
        approval = self.approvals.get(nonce)
        if not approval:
            raise Problem("expired", 409)
        self.verify(approval, key, who)
        return approval

    async def approved(
        self,
        key: str,
        who: Principal,
        nonce: str,
        present: bool,
        frame: bool = False,
        *,
        local_token: str = "",
        protections: bool = False,
    ) -> None:
        actor = who.id
        check(present, "safety")
        m = self.machine
        action = "frame" if frame else "start"

        def local():
            return m.usb.validate(who, local_token, job=key, approval=nonce, action=action)

        approval = self.reviewed(key, nonce, who)
        physical = approval.ctx.physical
        if physical:
            check(protections, "safety")
            local()
        del self.approvals[nonce]
        row = self.job(key)
        program = approval.program
        async with self.worker:
            if physical:
                check(program, "integrity")
                assert program
                program.require(approval.ctx, row["hash"], row["total"], approval.emitting)
                # Re-read and hash the exact file. The serial owner will
                # independently bind these immutable bytes to this preflight.
                content = await asyncio.to_thread(self.library.read, row["hash"])
                total, seconds = program.count, program.seconds
                bounds = list(program.frame)
            else:
                content, report = await asyncio.to_thread(
                    prepare, self.library, row["hash"], approval.ctx
                )
                check(approval.emitting == bool(report["markBounds"]), "integrity")
                total, seconds = report["total"], report["seconds"]
                bounds = report["frameBounds"]
        self.verify(approval, key, who)
        if frame:
            if physical:
                plan = local()
                op = manual(
                    "frame",
                    plan.permission,
                    approval.ctx,
                    bounds=bounds,
                    speed=min(1200.0, approval.ctx.feed),
                )
                self.db.audit(actor, "usb.frame", key)
                run = Run(
                    "frame", "", "", op.count, 0, time.monotonic(), frame_ref=approval.frame_ref
                )
                m.usb.begin(run, op, plan)
            else:
                self.machine.control(
                    "frame",
                    actor,
                    bounds=bounds,
                    speed=min(1200.0, approval.ctx.feed),
                    frame_ref=approval.frame_ref,
                )
            self.framed = Framed(
                approval.frame_ref,
                key,
                who.key,
                approval.fingerprint,
                approval.ctx.offset,
                tuple(bounds),
                approval.recheck,
            )
            return
        if self.before_start:
            await self.before_start(key)
            self.verify(approval, key, who)
        run = Run("job", key, row["name"], total, seconds, time.monotonic())
        meta = {
            **row["metadata"],
            "position": approval.ctx.position,
            "offset": approval.ctx.offset,
            "simulationRate": None if physical else m.cfg.simulation_rate,
        }
        if physical:
            plan = local()
            check(m.usb.record and plan.emitting == approval.emitting, "changedState", 409)
            assert m.usb.record
            meta["resolution"] = asdict(physical)
            meta["commission"] = {
                "profile": m.usb.record.profileDigest,
                "settings": m.usb.record.settingsDigest,
                "stage": m.usb.record.stage,
            }
            op = Operation(
                "job",
                plan.permission,
                approval.ctx,
                content,
                row["hash"],
                run.total,
                approval.emitting,
                program=program,
            )
        else:
            m.allow("start")
        with self.db.atomic():
            changed = self.db.execute(
                "UPDATE jobs SET state='running',started=?,owner=?,metadata=? WHERE id=? AND state='queued'",
                now(),
                actor,
                json.dumps(meta, allow_nan=False),
                key,
            )
            check(changed.rowcount == 1, "unsafeState", 409)
            self.db.audit(actor, "job.start", key)
        if physical:
            try:
                m.usb.begin(run, op, plan)
            except Problem as exc:
                self.finish(run, "failed", exc.code)
                raise
        else:
            m.start(run, interpret(content, approval.ctx))
        self.approvals.clear()
        self.event(key, "running")

    def save_progress(self) -> None:
        """Bound writes and preserve coarse counters for crash diagnostics."""
        run = self.machine.run
        if (
            run
            and run.kind == "job"
            and not run.paused_at
            and time.monotonic() - max(run.started, self.last_checkpoint) >= 30
        ):
            try:
                self.checkpoint()
            except sqlite3.Error:
                self.machine.storage_fault()

    def checkpoint(self) -> None:
        if (run := self.machine.run) and run.kind == "job":
            elapsed = run.public(self.machine.cfg.simulation_rate)["elapsed"]
            self.db.execute(
                "UPDATE jobs SET state=?,accepted=?,sent=?,executed=?,duration=? WHERE id=?",
                self.machine.state.value,
                run.accepted,
                run.sent,
                run.executed,
                elapsed,
                run.id,
            )
            self.last_checkpoint = time.monotonic()

    def finish(self, run: Run, state: str, error: str | None) -> None:
        duration = run.public(self.machine.cfg.simulation_rate)["elapsed"]
        with self.db.atomic():
            self.db.execute(
                "UPDATE jobs SET state=?,finished=?,duration=?,sent=?,accepted=?,executed=?,error=? WHERE id=?",
                state,
                now(),
                duration,
                run.sent,
                run.accepted,
                run.executed,
                error,
                run.id,
            )
            if error and run.incident:
                row = self.db.get("SELECT metadata FROM jobs WHERE id=?", run.id)
                meta = json.loads(row["metadata"])
                meta["incident"] = run.incident
                self.db.execute("UPDATE jobs SET metadata=? WHERE id=?", json.dumps(meta), run.id)
            self.db.audit("scheduler", "job." + state, run.id, error or "ok")
        self.event(run.id, state, error)
