import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import Field, StrictBool

from openlaserpi.authentication.service import Operator, Reader
from openlaserpi.core import Model, check
from openlaserpi.database.store import now
from openlaserpi.gcode.model import Context
from openlaserpi.jobs.library import VISIBLE, safe_name, validate_upload
from openlaserpi.jobs.scheduler import COLUMNS, evaluate

router = APIRouter(prefix="/api", tags=["library"])


class Folder(Model):
    name: str = Field(max_length=150)


class Change(Folder):
    folder: str = Field(default="", max_length=150)
    duplicate: bool = False


class Queue(Model):
    file: str = Field(max_length=64)
    material: str = Field(default="", max_length=100)
    project: str = Field(default="", max_length=100)


class Approval(Model):
    approval: str = Field(max_length=100)
    present: StrictBool


@router.get("/files")
async def files(request: Request, who: Reader, limit: int = Query(default=5000, ge=1, le=5000)):
    svc = request.app.state.service
    return {
        "files": svc.db.all(
            f"SELECT {VISIBLE} FROM files ORDER BY created DESC,rowid DESC LIMIT ?", limit
        ),
        "folders": [r["name"] for r in svc.db.all("SELECT name FROM folders ORDER BY name")],
        "usage": svc.library.usage(),
        "quota": svc.cfg.quota,
        "maxFile": svc.cfg.max_file,
    }


@router.post("/folders")
async def add_folder(request: Request, who: Operator, data: Folder):
    svc = request.app.state.service
    check(svc.db.get("SELECT count(*) n FROM folders")["n"] < 256, "limit")
    svc.db.execute("INSERT INTO folders VALUES(?,?)", safe_name(data.name), now())
    return {"ok": True}


@router.delete("/folders")
async def delete_folder(request: Request, who: Operator, name: str):
    svc = request.app.state.service
    check(not svc.db.one("SELECT 1 FROM files WHERE folder=?", name), "folderNotEmpty", 409)
    check(svc.db.execute("DELETE FROM folders WHERE name=?", name).rowcount, "notFound", 404)
    return {"ok": True}


@router.post("/files")
async def upload(
    request: Request,
    who: Operator,
    file: Annotated[UploadFile, File()],
    folder: Annotated[str, Form()] = "",
):
    svc = request.app.state.service
    name = safe_name(file.filename or "")
    async with svc.worker:
        data = await file.read(svc.cfg.max_file + 1)
        check(len(data) <= svc.cfg.max_file, "tooLarge", 413)
        kind = await asyncio.to_thread(validate_upload, name, data)
    result = svc.library.add(name, folder, kind, data, who.id)
    svc.db.audit(who.id, "file.upload", result["id"])
    return result


@router.put("/files/{key}")
async def change(request: Request, who: Operator, key: str, data: Change):
    svc = request.app.state.service
    row = svc.library.change(key, data.name, data.folder, data.duplicate, who.id)
    svc.db.audit(who.id, "file.duplicate" if data.duplicate else "file.rename", key)
    return row


@router.delete("/files/{key}")
async def delete(request: Request, who: Operator, key: str):
    svc = request.app.state.service
    svc.library.delete(key)
    svc.db.audit(who.id, "file.delete", key)
    return {"ok": True}


@router.get("/files/{key}/download")
async def download_file(request: Request, who: Reader, key: str):
    lib = request.app.state.service.library
    row = lib.file(key)
    await asyncio.to_thread(lib.read, row["hash"])
    return FileResponse(
        lib.path(row["hash"]), media_type="application/octet-stream", filename=row["name"]
    )


@router.get("/files/{key}/preview")
async def file_preview(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    row = svc.library.file(key)
    check(row["kind"] == "gcode", "compiled")
    ctx = svc.machine.ctx()
    async with svc.worker:
        _, report = await asyncio.to_thread(evaluate, svc.library, row["hash"], ctx)
    return report


@router.get("/jobs")
async def jobs(
    request: Request,
    who: Reader,
    limit: int = 200,
    offset: int = 0,
    view: Literal["all", "queue", "history"] = "all",
):
    svc = request.app.state.service
    check(1 <= limit <= 500 and 0 <= offset < 2**63, "invalid")
    active = "state IN ('queued','running','paused','aborting')"
    condition = {"all": "1", "history": f"NOT ({active})", "queue": active}[view]
    return {
        "items": svc.db.all(
            f"SELECT {COLUMNS} FROM jobs WHERE {condition} ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?",
            limit,
            offset,
        ),
        "stats": svc.db.get(f"""SELECT count(*) total,count(*) FILTER(WHERE state='completed') completed,
            count(*) FILTER(WHERE state='queued') queued,count(*) FILTER(WHERE state='failed') failed,
            count(*) FILTER(WHERE NOT ({active})) history,
            coalesce(sum(duration),0) duration FROM jobs"""),
    }


@router.post("/jobs")
async def queue(request: Request, who: Operator, data: Queue):
    return request.app.state.service.jobs.queue(data.file, who.id, data.material, data.project)


@router.get("/jobs/{key}")
async def detail(request: Request, who: Reader, key: str):
    return request.app.state.service.jobs.job(key)


@router.get("/jobs/{key}/download")
async def download_job(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    job = svc.jobs.job(key)
    await asyncio.to_thread(svc.library.read, job["hash"])
    return FileResponse(
        svc.library.path(job["hash"]), media_type="application/octet-stream", filename=job["name"]
    )


@router.get("/jobs/{key}/preview")
async def job_preview(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    row = svc.jobs.job(key)
    profile = row["profile"]["data"]
    meta = row["metadata"]
    if "position" not in meta:
        ctx = svc.machine.ctx()
    else:
        ctx = Context(
            tuple(meta["position"]),
            tuple(meta["offset"]),
            profile["width"],
            profile["height"],
            profile["maxFeed"],
            profile["maxPower"],
            profile["capabilities"]["air"],
        )
    async with svc.worker:
        _, report = await asyncio.to_thread(evaluate, svc.library, row["hash"], ctx)
    return report


@router.post("/jobs/{key}/repeat")
async def repeat(request: Request, who: Operator, key: str):
    return request.app.state.service.jobs.repeat(key, who.id)


@router.post("/jobs/{key}/preflight")
async def preflight(request: Request, who: Operator, key: str):
    return await request.app.state.service.jobs.preflight(key, who)


@router.post("/jobs/{key}/{operation}")
async def approve(
    request: Request, who: Operator, key: str, operation: Literal["start", "frame"], data: Approval
):
    svc = request.app.state.service
    await svc.jobs.approved(key, who, data.approval, data.present, operation == "frame")
    return svc.snapshot()


@router.delete("/jobs/{key}")
async def dequeue(request: Request, who: Operator, key: str):
    svc = request.app.state.service
    row = svc.jobs.job(key)
    check(row["state"] == "queued", "unsafeState", 409)
    svc.db.execute("DELETE FROM jobs WHERE id=?", key)
    svc.library.gc(row["hash"])
    svc.db.audit(who.id, "job.remove", key)
    return {"ok": True}
