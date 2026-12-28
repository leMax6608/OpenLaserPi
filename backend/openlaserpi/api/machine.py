import asyncio
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

from openlaserpi.authentication.service import Administrator, Operator, Reader
from openlaserpi.configuration.profiles import Profile, builtin_profiles
from openlaserpi.controllers.simulator import Failure
from openlaserpi.core import Model, Problem, check, uid
from openlaserpi.machine.owner import State
from openlaserpi.transport.serial import ports, probe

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
    ]
    axis: Literal["X", "Y", "Z", "A"] = "X"
    delta: float = 0
    speed: float = 600
    enabled: bool = False


class Inject(Model):
    kind: Failure


class Query(Model):
    command: str = Field(max_length=8)


class Inspection(Model):
    isolated: bool


@router.get("/status")
async def status(who: Reader, request: Request):
    return request.app.state.service.snapshot()


@router.post("/machine/control")
async def control(data: Command, who: Operator, request: Request):
    svc = request.app.state.service
    check(not svc.maintenance or data.action in ("abort", "pause"), "maintenance", 503)
    try:
        svc.machine.control(actor=who.id, **data.model_dump())
        if data.action in ("pause", "resume"):
            svc.jobs.checkpoint()
    except Problem as exc:
        svc.db.audit(who.id, "control." + data.action, svc.machine.key, exc.code)
        raise
    return svc.snapshot()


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
    return svc.snapshot()


@router.get("/machine/ports")
async def devices(who: Administrator, request: Request):
    return {
        "ports": await asyncio.to_thread(ports),
        "enabled": request.app.state.service.cfg.serial_enabled,
    }


@router.post("/machine/inspect")
async def inspect(data: Inspection, who: Administrator, request: Request):
    svc = request.app.state.service
    machine = svc.machine
    check(
        svc.cfg.serial_enabled and data.isolated and not machine.profile.simulated,
        "physicalLocked",
        403,
    )
    check(not machine.busy and machine.state == State.DISCONNECTED, "unsafeState", 409)
    machine.inspecting = True
    svc.db.audit(who.id, "serial.inspect", machine.key)
    try:
        return await asyncio.to_thread(probe, machine.profile)
    finally:
        machine.inspecting = False


@router.get("/profiles")
async def list_profiles(who: Reader, request: Request):
    return request.app.state.service.profiles()


@router.post("/profiles")
async def create_profile(profile: Profile, who: Administrator, request: Request):
    svc = request.app.state.service
    key = uid()
    svc.db.audit(who.id, "profile.create", key)
    return svc.db.save("profiles", key, profile.name, profile.model_dump(), who.id)


@router.put("/profiles/{key}")
async def edit_profile(
    key: str, revision: int, profile: Profile, who: Administrator, request: Request
):
    svc = request.app.state.service
    check(key not in builtin_profiles(), "builtin", 409)
    check(svc.machine.key != key, "inUse", 409)
    check(revision >= 1, "conflict", 409)
    result = svc.db.save("profiles", key, profile.name, profile.model_dump(), who.id, revision)
    svc.db.audit(who.id, "profile.edit", key)
    return result


@router.delete("/profiles/{key}")
async def delete_profile(key: str, who: Administrator, request: Request):
    svc = request.app.state.service
    check(key not in builtin_profiles(), "builtin", 409)
    check(svc.machine.key != key, "inUse", 409)
    check(
        svc.db.execute("DELETE FROM records WHERE kind='profiles' AND id=?", key).rowcount,
        "notFound",
        404,
    )
    svc.db.audit(who.id, "profile.delete", key)
    return {"ok": True}


@router.post("/profiles/{key}/select")
async def select_profile(key: str, who: Administrator, request: Request):
    svc = request.app.state.service
    svc.machine.select(key)
    svc.db.set("profile", key)
    svc.db.audit(who.id, "profile.select", key)
    return svc.snapshot()
