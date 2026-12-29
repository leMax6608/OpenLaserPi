import asyncio
import sqlite3
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field, StrictBool, StrictInt

from openlaserpi.authentication.service import Administrator, Operator, Reader
from openlaserpi.configuration import history as versions
from openlaserpi.configuration import simulations
from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers.reports import review
from openlaserpi.controllers.simulator import Failure
from openlaserpi.core import Model, Problem, check
from openlaserpi.database.revisions import Restore
from openlaserpi.machine.owner import State
from openlaserpi.machine.travel import TravelTarget
from openlaserpi.transport.serial import planned_queries, ports

router = APIRouter(prefix="/api", tags=["machine"])


class Command(Model):
    action: Literal[
        "connect",
        "disconnect",
        "recover",
        "pause",
        "resume",
        "abort",
        "home",
        "origin",
        "return",
        "air",
        "jog",
        "moveTo",
        "dryFrame",
    ]
    target: TravelTarget | None = None
    axis: Literal["X", "Y", "Z", "A"] = "X"
    delta: float = 0
    speed: float = 600
    angularSpeed: float = Field(default=180, ge=1, le=3600)
    enabled: StrictBool = False
    instance: str | None = Field(default=None, max_length=32)
    epoch: StrictInt | None = Field(default=None, ge=0)


class Inject(Model):
    kind: Failure


class Query(Model):
    command: str = Field(max_length=8)


class Inspection(Model):
    watch: StrictBool = False
    isolated: StrictBool
    ticket: str = Field(default="", max_length=32, repr=False)


@router.get("/status")
async def status(who: Reader, request: Request):
    return request.app.state.service.snapshot(who)


@router.post("/machine/control")
async def control(data: Command, who: Operator, request: Request):
    svc = request.app.state.service
    check(not svc.maintenance or data.action in ("abort", "pause"), "maintenance", 503)
    try:
        if not svc.machine.profile.simulated and data.action in ("pause", "abort"):
            svc.machine.usb.interrupt(who, data.action)
            return svc.snapshot(who)
        # A stale browser must not release a later hold or move a different selection.
        # A stop attempt remains available even when telemetry has been lost.
        if data.action not in ("pause", "abort"):
            svc.machine.allow(data.action)
            check(
                data.instance == svc.instance and data.epoch == svc.machine.epoch,
                "changedState",
                409,
            )
        svc.machine.control(
            actor=who.id,
            target=data.target,
            **data.model_dump(exclude={"epoch", "instance", "target"}),
        )
        if data.action in ("pause", "resume"):
            svc.jobs.checkpoint()
    except sqlite3.Error as exc:
        svc.machine.storage_fault()
        raise Problem("historyUnavailable", 503) from exc
    except Problem as exc:
        svc.db.audit(who.id, "control." + data.action, svc.machine.key, exc.code)
        raise
    return svc.snapshot(who)


@router.get("/machine/log")
async def console_log(who: Operator, request: Request):
    return list(request.app.state.service.machine.log)


@router.post("/machine/console")
async def console(data: Query, who: Operator, request: Request):
    svc = request.app.state.service
    reply = svc.machine.console(data.command)
    svc.db.audit(who.id, "console", data.command)
    return {"reply": reply}


@router.post("/machine/inject")
async def inject(data: Inject, who: Administrator, request: Request):
    svc = request.app.state.service
    svc.machine.inject(data.kind)
    svc.db.audit(who.id, "inject", data.kind)
    return svc.snapshot(who)


class SavedReport(Model):
    text: str = Field(max_length=32768, repr=False)


@router.post("/machine/reports")
async def report(data: SavedReport, who: Administrator, request: Request):
    request.app.state.service.auth.limits.charge("reports:" + who.id, 30)
    return review(data.text)


@router.get("/machine/ports")
async def devices(who: Administrator, request: Request, epoch: int | None = None):
    svc = request.app.state.service
    svc.auth.limits.charge("ports:" + who.id, 30)
    machine = svc.machine
    found = await asyncio.to_thread(ports)
    selected = [dev for dev in found if machine.profile.port in (dev["path"], dev["device"])]
    ticket = None
    if (
        svc.cfg.serial_enabled
        and not svc.maintenance
        and not machine.profile.simulated
        and not machine.busy
        and machine.state == State.DISCONNECTED
        and epoch == machine.epoch
        and len(selected) == 1
    ):
        ticket = machine.diagnostics.review(who.key, machine.epoch, selected[0])
    return {
        "ports": found,
        "enabled": svc.cfg.serial_enabled,
        "ticket": ticket,
        "queries": planned_queries(machine.profile.protocol) if ticket else [],
    }


@router.post("/machine/inspect")
async def inspect(data: Inspection, who: Administrator, request: Request):
    svc = request.app.state.service
    machine = svc.machine
    svc.auth.limits.charge("serial:" + who.id, 6)
    try:
        check(
            svc.cfg.serial_enabled and data.isolated and not machine.profile.simulated,
            "physicalLocked",
            403,
        )
        check(not machine.busy and machine.state == State.DISCONNECTED, "unsafeState", 409)
        svc.db.audit(who.id, "serial.observe" if data.watch else "serial.inspect", machine.key)
        task = machine.diagnostics.begin(
            data.ticket, who.key, machine.epoch, machine.profile, data.watch
        )
        observation = machine.diagnostics.observation
        try:
            if observation:
                while not task.done():
                    await asyncio.wait({task}, timeout=0.25)
                    who.recheck(svc.db)
                    check(not await request.is_disconnected(), "inspectionEnded", 409)
                    check(not svc.maintenance, "maintenance", 503)
            result = await asyncio.shield(task)
            who.recheck(svc.db)
            return result
        finally:
            if observation:
                observation.stop.set()
    except Problem as exc:
        svc.db.audit(who.id, "serial.denied", machine.key, exc.code)
        raise


@router.delete("/machine/observation/{key}")
async def cancel_inspection(key: str, request: Request, who: Administrator):
    service = request.app.state.service
    service.machine.diagnostics.cancel(key)
    service.db.audit(who.id, "serial.close", service.machine.key)
    return {"ok": True}


@router.get("/profiles")
async def list_profiles(who: Reader, request: Request):
    return request.app.state.service.profiles()


@router.post("/profiles")
async def create_profile(profile: Profile, who: Administrator, request: Request):
    svc = request.app.state.service
    row = versions.save_new(svc.db, profile, who.id)
    svc.profiles_revision += 1
    return row


@router.get("/profiles/{key}/simulation")
async def simulation_options(key: str, who: Administrator, request: Request):
    return simulations.options(request.app.state.service.db, key)


@router.post("/profiles/{key}/simulation")
async def simulation_copy(
    key: str, data: simulations.Simulation, who: Administrator, request: Request
):
    svc = request.app.state.service
    result = simulations.derive(svc.db, who.id, key, data)
    svc.profiles_revision += 1
    if result["presets"]:
        svc.materials_revision += 1
    return result


def inactive_profile(request: Request, key: str) -> None:
    service = request.app.state.service
    check(key not in service.builtins, "builtin", 409)
    check(service.machine.key != key, "inUse", 409)


@router.get("/profiles/{key}/history")
async def profile_history(key: str, who: Administrator, request: Request):
    svc = request.app.state.service
    check(key not in svc.builtins, "builtin", 409)
    return versions.history(svc.db, key)


@router.post("/profiles/{key}/restore")
async def restore_profile(key: str, data: Restore, who: Administrator, request: Request):
    svc = request.app.state.service
    inactive_profile(request, key)
    data.check_request()
    result = versions.replace(svc.db, key, data.revision, who.id, data.source)
    svc.profiles_revision += 1
    return result


@router.put("/profiles/{key}")
async def edit_profile(
    key: str, revision: int, profile: Profile, who: Administrator, request: Request
):
    svc = request.app.state.service
    inactive_profile(request, key)
    result = versions.replace(svc.db, key, revision, who.id, profile)
    svc.profiles_revision += 1
    return result


@router.delete("/profiles/{key}")
async def delete_profile(key: str, revision: int, who: Administrator, request: Request):
    svc = request.app.state.service
    inactive_profile(request, key)
    versions.remove(svc.db, key, revision, who.id)
    svc.profiles_revision += 1
    return {"ok": True}


@router.post("/profiles/{key}/select")
async def select_profile(
    key: str,
    who: Administrator,
    request: Request,
    revision: int | None = None,
    instance: str | None = None,
    epoch: int | None = None,
):
    svc = request.app.state.service
    if instance is not None or epoch is not None:
        check(instance == svc.instance and epoch == svc.machine.epoch, "changedState", 409)
    if revision is not None:
        check(svc.db.record("profiles", key)["revision"] == revision, "conflict", 409)
    svc.machine.select(key)
    svc.db.set("profile", key)
    svc.db.audit(who.id, "profile.select", key)
    return svc.snapshot(who)
