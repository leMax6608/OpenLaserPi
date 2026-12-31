import asyncio
import sqlite3
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field, StrictBool, StrictInt

from openlaserpi.authentication.service import Administrator, Operator, Reader
from openlaserpi.configuration import history as versions
from openlaserpi.configuration import impact, simulations
from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers.reports import review
from openlaserpi.controllers.simulator import Failure
from openlaserpi.core import Model, Problem, check
from openlaserpi.database.revisions import Restore
from openlaserpi.machine.owner import State
from openlaserpi.machine.travel import TravelTarget
from openlaserpi.safety import commission
from openlaserpi.service import Service
from openlaserpi.transport.readback import status_reply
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


class ProfileSelection(Model):
    profile: Profile
    instance: str = Field(min_length=32, max_length=32)
    epoch: StrictInt = Field(ge=0)


class PortSelection(Model):
    """Replace only a missing port from the current passive inventory."""

    port: str = Field(min_length=1, max_length=250)
    generation: str = Field(min_length=32, max_length=32)
    instance: str = Field(min_length=32, max_length=32)
    epoch: StrictInt = Field(ge=0)


class Inspection(Model):
    statusOnly: StrictBool = False
    watch: StrictBool = False
    isolated: StrictBool
    ticket: str = Field(default="", max_length=32, repr=False)


@router.get("/machine/labels")
async def nameplates(who: Administrator):
    return simulations.label_hints()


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
    who.recheck(svc.db)
    generation = machine.diagnostics.inventory(found)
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
        "generation": generation,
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
        if data.statusOnly:
            check(not data.watch and machine.profile.protocol == "grbl", "capability")
        event = (
            "serial.status"
            if data.statusOnly
            else "serial.observe"
            if data.watch
            else "serial.inspect"
        )
        svc.db.audit(who.id, event, machine.key)
        task = machine.diagnostics.begin(
            data.ticket,
            who.key,
            machine.epoch,
            machine.profile,
            data.watch,
            status_only=data.statusOnly,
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
            return status_reply(result) if data.statusOnly else result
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


def _presence(rows, inspect: bool, control: bool):
    # Enumerate OS metadata once. No inventory invalidation, review ticket,
    # serial connection, enrollment, or transfer of physical-device identifiers.
    devices = None
    if inspect and any(r["data"]["port"] and r["data"]["protocol"] != "simulator" for r in rows):
        try:
            devices = ports()
        except (Problem, OSError):
            pass
    installed = None
    if control:
        try:
            installed = commission.installed()
        except (Problem, OSError):
            pass
    result = {}
    for row in rows:
        profile = Profile.model_validate(row["data"])
        if profile.simulated:
            continue
        state: str = (
            commission.inspect_port(profile.port, devices)[0]
            if devices is not None
            else "unknown"
            if profile.port
            else "unselected"
        )
        stage: str | None = None
        if installed and installed.profileId == row["id"]:
            try:
                installed.bind(row["id"], row["revision"], profile)
                stage = installed.stage
                if devices is not None and state == "detected":
                    try:
                        installed.device(profile, devices)
                    except Problem:
                        state = "changed"
            except Problem:
                stage = "stale"
        result[row["id"]] = {
            "revision": row["revision"],
            "port": state,
            "stage": stage,
            "enabled": control,
        }
    return result


@router.get("/profiles/presence")
async def presence(request: Request, who: Reader):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("profiles.presence:" + who.id, 30)
    check(who.scope == "session", "usbSession", 403)
    rows = svc.profiles()
    version = svc.profiles_revision
    result = await asyncio.to_thread(
        _presence, rows, svc.cfg.serial_enabled, svc.cfg.serial_control
    )
    who.recheck(svc.db)
    check(version == svc.profiles_revision, "conflict", 409)
    return result


@router.get("/profiles/{key}/impact")
async def profile_impact(request: Request, key: str, who: Administrator):
    return impact.affected(request.app.state.service.db, who.id, key)


@router.post("/profiles")
async def create_profile(profile: Profile, who: Administrator, request: Request):
    svc = request.app.state.service
    row = versions.save_new(svc.db, profile, who.id)
    svc.profiles_revision += 1
    return row


def choose_profile(
    svc: Service, actor: str, selection: str | Profile, revision: int | None = None
) -> None:
    """Commit the selection and audit before replacing the idle machine in memory.

    This runs synchronously on the machine owner's event loop. No port acquisition,
    probing, future or task switch is permitted between checking and applying.
    """
    check(not svc.maintenance, "maintenance", 503)
    svc.machine.require_selectable()
    with svc.db.atomic():
        if isinstance(selection, Profile):
            row = versions.insert_in_transaction(svc.db, selection, actor)
        else:
            row = svc.db.record("profiles", selection)
            check(revision is None or row["revision"] == revision, "conflict", 409)
            Profile.model_validate(row["data"])
        key = row["id"]
        svc.db.set("profile", key)
        svc.db.audit(actor, "profile.select", key)
    svc.machine.select(key)
    if isinstance(selection, Profile):
        svc.profiles_revision += 1


@router.post("/profiles/select-new")
async def select_new(data: ProfileSelection, who: Administrator, request: Request):
    svc: Service = request.app.state.service
    check(data.instance == svc.instance and data.epoch == svc.machine.epoch, "changedState", 409)
    choose_profile(svc, who.id, data.profile)
    return svc.snapshot(who)


def require_editable(
    svc: Service, key: str, revision: int, data: ProfileSelection | PortSelection
) -> None:
    machine = svc.machine
    check(not svc.maintenance, "maintenance", 503)
    check(key not in svc.builtins, "builtin", 409)
    check(
        key == machine.key
        and data.instance == svc.instance
        and data.epoch == machine.epoch
        and revision == machine.revision,
        "changedState",
        409,
    )
    machine.require_selectable()
    check(
        machine.state == State.DISCONNECTED and not machine.profile.simulated,
        "unsafeState",
        409,
    )


@router.put("/profiles/{key}/selected")
async def update_selected(
    key: str,
    revision: int,
    data: ProfileSelection | PortSelection,
    who: Administrator,
    request: Request,
):
    """Edit a custom, disconnected physical profile without a round trip through simulation."""
    svc: Service = request.app.state.service
    require_editable(svc, key, revision, data)
    if isinstance(data, PortSelection):
        check(who.scope == "session", "usbSession", 403)
        check(
            svc.cfg.serial_control and svc.machine.profile.protocol == "grbl", "physicalLocked", 403
        )
        svc.auth.limits.charge("ports:" + who.id, 30)
        found = await asyncio.to_thread(ports)
        who.recheck(svc.db)
        require_editable(svc, key, revision, data)
        machine = svc.machine
        check(svc.db.setting("usbActive") is None, "unsafeState", 409)
        check(
            machine.diagnostics.inventory(found) == data.generation
            and commission.inspect_port(machine.profile.port, found)[0] == "missing"
            and any(p["path"] == data.port for p in commission.replacement_ports(found)),
            "serialReview",
            409,
        )
        profile = machine.profile.model_copy(update={"port": data.port})
    else:
        profile = data.profile
        check(not profile.simulated, "unsafeState", 409)
    # The version history and audit are committed atomically. No task switch is
    # allowed before invalidating device tickets, offsets and stale selections.
    versions.replace(svc.db, key, revision, who.id, profile)
    svc.machine.select(key)
    svc.profiles_revision += 1
    return svc.snapshot(who)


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
    choose_profile(svc, who.id, key, revision)
    return svc.snapshot(who)
