"""Authenticated single-frame pull, stills, timelapse and configuration."""

import asyncio

from fastapi import APIRouter, Request
from fastapi.responses import Response

from openlaserpi.authentication.service import Administrator, Operator, Reader
from openlaserpi.cameras.schema import Camera
from openlaserpi.core import check, digest
from openlaserpi.service import Service

router = APIRouter(prefix="/api", tags=["cameras"])


@router.get("/cameras")
async def cameras(request: Request, who: Reader):
    hub = request.app.state.service.cameras
    return [hub.info(key, who.role == "admin" and who.scope == "session") for key in hub.sources]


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


@router.get("/cameras/{key}/frame")
async def frame(request: Request, who: Reader, key: str, overlay: bool = False):
    svc: Service = request.app.state.service
    item = await svc.cameras.frame(key)
    src = svc.cameras.get(key)
    if overlay:
        check(
            item.rectified
            and src.profile == svc.machine.key
            and src.profile_revision == svc.machine.revision,
            "calibration",
            409,
        )
    return Response(
        content=item.rectified if overlay else item.jpeg,
        media_type="image/jpeg",
        headers={
            "X-OpenLaserPi-Frame": str(item.timestamp),
            "X-OpenLaserPi-Provider": src.cfg.provider,
        },
    )


@router.post("/cameras/{key}/snapshot")
async def snapshot(request: Request, who: Operator, key: str):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("picture:" + who.id, 24)
    row = await svc.cameras.snapshot(key, "manual")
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
