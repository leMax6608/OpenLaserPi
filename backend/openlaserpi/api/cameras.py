"""Authenticated single-frame pull, stills, timelapse and configuration."""

import asyncio
import time
from functools import lru_cache

from fastapi import APIRouter, Request
from fastapi.responses import Response
from pydantic import ValidationError

from openlaserpi.authentication.service import Administrator, Operator, Principal, Reader
from openlaserpi.cameras.alignment import (
    Compare,
    Context,
    Freeze,
    Observation,
    Purpose,
    SetCorners,
    discrepancy,
)
from openlaserpi.cameras.imaging import Frame, capture, homography
from openlaserpi.cameras.schema import Calibration, Camera
from openlaserpi.core import Problem, check, digest
from openlaserpi.service import Service

router = APIRouter(prefix="/api", tags=["cameras"])


@router.get("/cameras")
async def cameras(request: Request, who: Reader):
    hub = request.app.state.service.cameras
    return [hub.info(key, who.role == "admin" and who.scope == "session") for key in hub.sources]


@lru_cache(maxsize=1)
def example_frame() -> bytes:
    return capture(Camera(name="Chart", provider="chart", enabled=True)).jpeg


@router.get("/cameras/example")
async def example(request: Request, who: Reader):
    # This fixed chart does not read or create a camera configuration.
    image = await asyncio.to_thread(example_frame)
    who.recheck(request.app.state.service.db)
    return Response(
        content=image, media_type="image/jpeg", headers={"X-OpenLaserPi-Provider": "chart"}
    )


@router.post("/cameras")
async def add(request: Request, who: Administrator, data: Camera):
    svc: Service = request.app.state.service
    return svc.cameras.save(data, svc.machine.key, svc.machine.revision, who.id)


@router.put("/cameras/{key}")
async def edit(request: Request, who: Administrator, key: str, revision: int, data: Camera):
    svc: Service = request.app.state.service
    return svc.cameras.save(data, svc.machine.key, svc.machine.revision, who.id, key, revision)


@router.delete("/cameras/{key}")
async def delete(request: Request, who: Administrator, key: str, revision: int):
    request.app.state.service.cameras.remove(key, revision, who.id)
    return {"ok": True}


def context(svc: Service, who: Principal, key: str) -> Context:
    src = svc.cameras.get(key)
    machine = svc.machine
    width, height = machine.profile.width, machine.profile.height
    check(width and height, "calibration", 409)
    assert width is not None and height is not None
    return Context(
        who.key,
        key,
        src.revision,
        machine.key,
        machine.revision,
        width,
        height,
        src.cfg.provider == "chart",
    )


def picture(svc: Service, key: str, item: Frame, overlay: bool, **headers: str):
    src = svc.cameras.get(key)
    if overlay:
        check(
            src.profile == svc.machine.key and src.profile_revision == svc.machine.revision,
            "calibration",
            409,
        )
        check(item.rectified, "cameraSize", 409)
    return Response(
        content=item.rectified if overlay else item.jpeg,
        media_type="image/jpeg",
        headers={
            "X-OpenLaserPi-Frame": str(item.timestamp),
            "X-OpenLaserPi-Age": str(max(0, round((time.time() - item.timestamp) * 1000))),
            "X-OpenLaserPi-Provider": src.cfg.provider,
            "X-OpenLaserPi-Revision": str(src.revision),
            **headers,
        },
    )


@router.get("/cameras/{key}/frame")
async def frame(
    request: Request, who: Reader, key: str, overlay: bool = False, revision: int | None = None
):
    svc: Service = request.app.state.service
    src = svc.cameras.get(key)
    check(revision is None or revision == src.revision, "conflict", 409)
    item = await svc.cameras.frame(key)
    who.recheck(svc.db)
    return picture(svc, key, item, overlay)


@router.post("/cameras/{key}/freeze")
async def freeze(request: Request, who: Administrator, key: str, data: Freeze):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("picture:" + who.id, 24)
    ctx = context(svc, who, key)
    check(
        data.instance == svc.instance
        and (data.revision, data.profile, data.profileRevision)
        == (ctx.revision, ctx.profile, ctx.profile_revision),
        "cameraReview",
        409,
    )
    item = await svc.cameras.frame(key)
    who.recheck(svc.db)
    check(ctx == context(svc, who, key), "cameraReview", 409)
    response = picture(svc, key, item, data.purpose == "alignment")
    response.headers["X-OpenLaserPi-Review"] = svc.cameras.observations.add(ctx, data.purpose, item)
    return response


async def verify(
    svc: Service, who: Principal, key: str, ticket: str, purpose: Purpose
) -> Observation:
    svc.auth.limits.charge("compare:" + who.id, 40)
    seen = svc.cameras.observations
    seen.get(ticket, context(svc, who, key), purpose)
    latest = await svc.cameras.frame(key)
    who.recheck(svc.db)
    item = seen.get(ticket, context(svc, who, key), purpose)
    check(item.matches(latest), "cameraSize", 409)
    return item


@router.post("/cameras/{key}/calibrate")
async def calibrate(request: Request, who: Administrator, key: str, data: SetCorners):
    svc: Service = request.app.state.service
    item = await verify(svc, who, key, data.ticket, "corners")
    ctx = item.context
    try:
        calibration = Calibration(corners=data.corners, inputSize=item.source)
        homography(calibration.corners, item.pixels, item.pixels)
    except ValidationError as exc:
        raise Problem("calibration", 400) from exc
    cfg = svc.cameras.get(key).cfg.model_copy(update={"calibration": calibration})
    saved = svc.cameras.save(
        cfg, ctx.profile, ctx.profile_revision, who.id, key, ctx.revision, reviewed=True
    )
    svc.cameras.observations.active.pop(data.ticket, None)
    return saved


@router.post("/cameras/{key}/alignment")
async def alignment(request: Request, who: Administrator, key: str, data: Compare):
    svc: Service = request.app.state.service
    item = await verify(svc, who, key, data.ticket, "alignment")
    return discrepancy(item, data.marks)


@router.post("/cameras/{key}/snapshot")
async def snapshot(request: Request, who: Operator, key: str, revision: int | None = None):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("picture:" + who.id, 24)
    check(revision is None or revision == svc.cameras.get(key).revision, "conflict", 409)
    row = await svc.cameras.snapshot(key, "manual", principal=who)
    svc.db.audit(who.id, "camera.snapshot", row["id"])
    return row


@router.get("/captures")
async def library(request: Request, who: Reader):
    return request.app.state.service.db.all(
        "SELECT * FROM captures ORDER BY created DESC,rowid DESC LIMIT 300"
    )


@router.get("/captures/{key}")
async def still(request: Request, who: Reader, key: str):
    svc: Service = request.app.state.service
    row = svc.db.get("SELECT * FROM captures WHERE id=?", key)
    file = svc.cameras.path(key)
    check(file.is_file(), "notFound", 404)
    data = await asyncio.to_thread(file.read_bytes)
    check(row["hash"] == digest(data), "integrity")
    return Response(data, media_type="image/jpeg")


@router.delete("/captures/{key}")
async def remove(request: Request, who: Administrator, key: str):
    svc: Service = request.app.state.service
    svc.cameras.delete(key)
    svc.db.audit(who.id, "camera.removeCapture", key)
    return {"ok": True}


@router.get("/cameras/{key}/timelapse/{job}")
async def clip(request: Request, who: Reader, key: str, job: str):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("timelapse:" + who.id, 4)
    check(not svc.machine.busy, "unsafeState", 409)
    return Response(
        await svc.cameras.clip(key, job),
        media_type="image/gif",
        headers={"Content-Disposition": "attachment; filename=timelapse.gif"},
    )
