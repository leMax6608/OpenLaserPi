"""Administrator's local observation log. Independent of controller selection and permissions."""

from typing import Annotated

from fastapi import APIRouter, Query, Request

from openlaserpi.authentication.service import Administrator
from openlaserpi.configuration import evidence
from openlaserpi.core import check
from openlaserpi.safety.policy import State
from openlaserpi.service import Service
from openlaserpi.system import measurements

router = APIRouter(prefix="/api/profiles/{key}/validation", tags=["hardware documentation"])
Number = Annotated[int, Query(ge=1, le=2_147_483_647)]


@router.get("")
async def observations(
    key: str,
    who: Administrator,
    request: Request,
    profileRevision: Annotated[int | None, Query(ge=1, le=2_147_483_647)] = None,
):
    return evidence.read(request.app.state.service.db, key, profileRevision)


@router.put("")
async def record(key: str, data: evidence.Edit, who: Administrator, request: Request):
    return evidence.change(request.app.state.service.db, key, who.id, data)


@router.delete("")
async def clear(
    key: str, profileRevision: Number, revision: Number, who: Administrator, request: Request
):
    match = evidence.Match(profileRevision=profileRevision, revision=revision)
    return evidence.change(request.app.state.service.db, key, who.id, match, reset=True)


@router.post("/report")
async def report(key: str, data: evidence.Transcript, who: Administrator, request: Request):
    svc = request.app.state.service
    svc.auth.limits.charge("reports:" + who.id, 30)
    return evidence.change(svc.db, key, who.id, data)


@router.post("/host")
async def measure_host(key: str, data: evidence.Match, who: Administrator, request: Request):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("measure:" + who.id, 6)
    check(not svc.measurement.locked(), "measureBusy", 409)
    start = svc.instance

    async def observe() -> measurements.Mode:
        check(not await request.is_disconnected(), "measureFailed", 409)
        check(start == svc.instance and not svc.maintenance, "maintenance", 503)
        who.recheck(svc.db)
        # Discard stale work as soon as the current sample returns. The final
        # transaction still checks both revisions before persisting anything.
        evidence.guard(svc.db, key, data)
        machine = svc.machine
        if machine.profile.simulated and machine.state == State.RUNNING and machine.run is not None:
            return "simulation"
        if not machine.busy and machine.state in (State.IDLE, State.DISCONNECTED):
            return "idle"
        return "mixed"

    async with svc.measurement:
        result = await measurements.measure(svc.cfg.root, observe)
        await observe()
        return evidence.change(svc.db, key, who.id, data, result)


@router.get("/summary")
async def summary(
    key: str, profileRevision: Number, revision: Number, who: Administrator, request: Request
) -> evidence.Summary:
    return evidence.summary(request.app.state.service.db, key, profileRevision, revision)
