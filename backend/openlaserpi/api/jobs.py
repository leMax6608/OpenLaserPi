import asyncio
import json
from typing import Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import Field, StrictBool, StrictInt

from openlaserpi.api import intake
from openlaserpi.authentication.service import Operator, Reader
from openlaserpi.background import finish
from openlaserpi.core import Model, check, search_key
from openlaserpi.database.store import now
from openlaserpi.gcode.model import Context, Resolution
from openlaserpi.jobs import moves
from openlaserpi.jobs.catalog import ACTIVE, STATS, Search, board, comparison
from openlaserpi.jobs.library import UPLOAD_RESERVE, VISIBLE, safe_name
from openlaserpi.jobs.processes import settings_page
from openlaserpi.jobs.review import ExportReview, measured_sheet
from openlaserpi.jobs.scheduler import COLUMNS, evaluate
from openlaserpi.jobs.source import SourceQuery, excerpt

router = APIRouter(prefix="/api", tags=["library"])


class Folder(Model):
    name: str = Field(max_length=150)


class RenameFolder(Folder):
    previous: str = Field(max_length=150)


class Change(Folder):
    revision: int | None = Field(default=None, ge=1)
    folder: str = Field(default="", max_length=150)
    duplicate: bool = False


class CheckOrigin(Model):
    instance: str = Field(min_length=32, max_length=32)
    epoch: StrictInt = Field(ge=0)

    def verify(self, request: Request) -> None:
        svc = request.app.state.service
        check(
            self.instance == svc.instance and self.epoch == svc.machine.epoch, "changedState", 409
        )


class Inspection(CheckOrigin):
    afterFrame: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")


class PreviewStamp(Model):
    revision: int = Field(ge=1)
    instance: str = Field(max_length=64)
    epoch: int = Field(ge=0)


class Queue(Model):
    reuse: StrictBool = False
    preview: PreviewStamp | None = None
    review: ExportReview | None = None
    file: str = Field(max_length=64)
    material: str = Field(default="", max_length=100)
    project: str = Field(default="", max_length=100)


class Approval(Model):
    approval: str = Field(max_length=100)
    present: StrictBool
    localToken: str = Field(default="", max_length=32, repr=False)
    protections: StrictBool = False


@router.get("/files")
async def files(
    request: Request,
    who: Reader,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0, le=5000),
    folder: str | None = Query(default=None, max_length=150),
    search: str = Query(default="", max_length=150),
    kind: Literal["gcode", "design"] | None = None,
    sort: Literal["created", "size", "name", "used"] = "created",
):
    svc = request.app.state.service
    filters = []
    args = []
    if folder is not None:
        filters.append("folder=?")
        args.append(folder)
    if search:
        filters.append("instr(casefold(name),?)>0")
        args.append(search_key(search))
    if kind:
        filters.append("kind=?")
        args.append(kind)
    where = " AND ".join(filters) or "1"
    order = {
        "created": "created DESC",
        "name": "casefold(name) ASC,name ASC",
        "size": "size DESC",
        "used": "used DESC,created DESC",
    }[sort]
    total = svc.db.get(f"SELECT count(*) n FROM files WHERE {where}", *args)["n"]
    return {
        "files": svc.db.all(
            f"SELECT {VISIBLE} FROM files WHERE {where} ORDER BY {order},rowid DESC LIMIT ? OFFSET ?",
            *args,
            limit,
            offset,
        ),
        "total": total,
        "offset": offset,
        "limit": limit,
        "folders": [
            r["name"] for r in svc.db.all("SELECT name FROM folders ORDER BY casefold(name),name")
        ],
        "usage": svc.library.usage(),
        "quota": svc.cfg.quota,
        "maxFile": svc.cfg.max_file,
        "uploadReserve": UPLOAD_RESERVE,
    }


@router.get("/files/{key}")
async def metadata(request: Request, who: Reader, key: str):
    return request.app.state.service.library.file(key)


@router.post("/folders")
async def add_folder(request: Request, who: Operator, data: Folder):
    svc = request.app.state.service
    check(svc.db.get("SELECT count(*) n FROM folders")["n"] < 256, "limit")
    svc.db.execute("INSERT INTO folders VALUES(?,?)", safe_name(data.name), now())
    return {"ok": True}


@router.put("/folders")
async def rename_folder(request: Request, who: Operator, data: RenameFolder):
    db = request.app.state.service.db
    name, previous = safe_name(data.name), safe_name(data.previous)
    with db.atomic():
        check(
            db.execute("UPDATE folders SET name=? WHERE name=?", name, previous).rowcount,
            "notFound",
            404,
        )
        count = 0
        if name != previous:
            count = db.execute(
                "UPDATE files SET folder=?,revision=revision+1 WHERE folder=?", name, previous
            ).rowcount
            db.audit(who.id, "folder.rename")
    return {"ok": True, "moved": count}


@router.delete("/folders")
async def delete_folder(request: Request, who: Operator, name: str):
    svc = request.app.state.service
    check(not svc.db.one("SELECT 1 FROM files WHERE folder=?", name), "folderNotEmpty", 409)
    check(svc.db.execute("DELETE FROM folders WHERE name=?", name).rowcount, "notFound", 404)
    return {"ok": True}


@router.post("/files", openapi_extra=intake.upload_schema("folder"))
async def upload(request: Request, who: Operator, collision: Literal["reject", "keep"] = "reject"):
    svc = request.app.state.service
    async with intake.upload(request, who, "folder") as (file, name, folder), svc.worker:
        return await svc.library.add(name, folder, file.file, who, keep=collision == "keep")


@router.post("/files/move/check")
async def check_move(request: Request, who: Operator, data: moves.Move):
    svc = request.app.state.service
    svc.auth.limits.charge("files.move:" + who.id, 120)
    return list(moves.plan(svc.db, data))


@router.post("/files/move/apply")
async def apply_move(request: Request, who: Operator, data: moves.Move):
    return {"moved": moves.apply(request.app.state.service.db, data, who.id)}


@router.put("/files/{key}")
async def change(request: Request, who: Operator, key: str, data: Change):
    svc = request.app.state.service
    if data.revision is not None:
        check(svc.library.file(key)["revision"] == data.revision, "conflict", 409)
    row = svc.library.change(key, data.name, data.folder, data.duplicate, who.id)
    svc.db.audit(who.id, "file.duplicate" if data.duplicate else "file.rename", key)
    return row


@router.delete("/files/{key}")
async def delete(
    request: Request, who: Operator, key: str, revision: int | None = Query(default=None, ge=1)
):
    svc = request.app.state.service
    if revision is not None:
        check(svc.library.file(key)["revision"] == revision, "conflict", 409)
    svc.library.delete(key)
    svc.db.audit(who.id, "file.delete", key)
    return {"ok": True}


@router.post("/source/{kind}/{key}")
async def source(
    request: Request, who: Reader, kind: Literal["files", "jobs"], key: str, query: SourceQuery
):
    """Read-only. Keep search text out of URL histories and access logs."""
    svc = request.app.state.service
    svc.auth.limits.charge("source:" + who.id, 90)

    def verify() -> None:
        if kind == "files":
            row = svc.library.file(key)
            check(row["kind"] == "gcode", "compiled")
        else:
            row = svc.db.get("SELECT hash FROM jobs WHERE id=?", key)
        check(row["hash"] == query.hash, "conflict", 409)

    verify()
    async with svc.worker:
        who.recheck(svc.db)
        verify()
        result = await asyncio.to_thread(excerpt, svc.library, query)
    who.recheck(svc.db)
    verify()
    return result


@router.get("/files/{key}/uses")
async def file_uses(request: Request, who: Reader, key: str, offset: int = 0):
    check(0 <= offset < 2**31, "invalid")
    svc = request.app.state.service
    source, design = svc.library.origin(key)
    saved = None
    if project := source.get("projectId"):
        saved = svc.db.one(
            "SELECT id,name,revision,olp_digest(data) AS digest FROM records WHERE kind='projects' AND id=?",
            project,
        )
        if saved:
            saved["same"] = (
                saved.pop("digest") == source.get("projectDigest", design)
                and source.get("projectRevision") == saved["revision"]
            )
    items = svc.db.all(
        """SELECT id,name,state,created,json_extract(metadata,'$.fileRevision') revision
        FROM jobs WHERE file_id=? ORDER BY created DESC,rowid DESC LIMIT 26 OFFSET ?""",
        key,
        offset,
    )
    return {
        "saved": saved,
        "archive": bool(design),
        "name": source.get("project"),
        "revision": source.get("projectRevision"),
        "items": items[:25],
        "more": len(items) > 25,
    }


@router.get("/files/{key}/design")
async def file_design(request: Request, who: Reader, key: str):
    library = request.app.state.service.library
    _, design = library.origin(key)
    check(design, "notFound", 404)
    return Response(
        library.design(design),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="design-{design[:12]}.openlaserpi.json"'
        },
    )


@router.get("/files/{key}/download")
async def download_file(request: Request, who: Reader, key: str):
    lib = request.app.state.service.library
    row = lib.file(key)
    async with request.app.state.service.worker:
        await asyncio.to_thread(lib.verify, row["hash"])
    return FileResponse(
        lib.path(row["hash"]), media_type="application/octet-stream", filename=row["name"]
    )


@router.get("/files/{key}/preview")
async def file_preview(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    row = svc.library.file(key)
    check(row["kind"] == "gcode", "compiled")
    ctx = svc.machine.ctx()
    if sheet := measured_sheet(svc.library.origin(key)[0]):
        check(sheet.fits(ctx), "sheetBed", 409)
    epoch = svc.machine.epoch
    async with svc.worker:
        report = await asyncio.to_thread(evaluate, svc.library, row["hash"], ctx)
    check(epoch == svc.machine.epoch and svc.machine.ctx() == ctx, "expired", 409)
    check(svc.library.file(key)["revision"] == row["revision"], "conflict", 409)
    return JSONResponse(
        {**report, "epoch": epoch, "revision": row["revision"], "instance": svc.instance}
    )


@router.post("/jobs/search")
async def search_jobs(data: Search, request: Request, who: Reader):
    """Keep operator search text out of browser history and proxy request paths."""
    svc = request.app.state.service
    svc.auth.limits.charge("job-search:" + who.id, 100)
    async with svc.worker:
        who.recheck(svc.db)
        payload = await finish(asyncio.to_thread(board, svc.db.root / "state.sqlite", data))
    who.recheck(svc.db)
    return Response(content=payload, media_type="application/json")


@router.get("/jobs")
async def jobs(
    request: Request,
    who: Reader,
    limit: int = 200,
    offset: int = 0,
    view: Literal["all", "queue", "history", "board"] = "all",
):
    svc = request.app.state.service
    check(1 <= limit <= 500 and 0 <= offset < 2**63, "invalid")
    if view == "board":
        return await search_jobs(Search(limit=min(100, limit), offset=offset), request, who)
    condition = {"all": "1", "history": f"NOT ({ACTIVE})", "queue": ACTIVE}[view]
    return {
        "items": svc.db.all(
            f"SELECT {COLUMNS} FROM jobs WHERE {condition} ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?",
            limit,
            offset,
        ),
        "stats": svc.db.get(f"SELECT {STATS} FROM jobs"),
    }


@router.post("/jobs")
async def queue(request: Request, who: Operator, data: Queue):
    svc = request.app.state.service
    check(
        (data.review is None and not data.reuse) or data.preview is not None, "exportPreview", 409
    )
    if stamp := data.preview:
        check(stamp.instance == svc.instance and stamp.epoch == svc.machine.epoch, "expired", 409)
        check(stamp.revision == svc.library.file(data.file)["revision"], "conflict", 409)
    return svc.jobs.queue(
        data.file, who.id, data.material, data.project, data.review, reuse=data.reuse
    )


@router.get("/jobs/{key}")
async def detail(request: Request, who: Reader, key: str, includeDesign: bool = True):
    svc = request.app.state.service
    record = svc.jobs.job(key)
    if record.get("file_id"):
        record["currentFile"] = svc.db.one(
            "SELECT name,revision FROM files WHERE id=? AND hash=?",
            record["file_id"],
            record["hash"],
        )
    if saved := record["metadata"].get("source", {}).get("projectId"):
        record["currentProject"] = svc.db.one(
            "SELECT id,name,revision FROM records WHERE kind='projects' AND id=?", saved
        )
    if includeDesign and record["design_hash"]:
        async with svc.worker:
            body = svc.library.design(record["design_hash"])

            def expand():
                record["metadata"]["source"]["design"] = json.loads(body)
                return JSONResponse(record)

            return await asyncio.to_thread(expand)
    return record


@router.get("/jobs/{key}/comparison")
async def compare_history(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    svc.auth.limits.charge("job-comparison:" + who.id, 100)
    async with svc.worker:
        who.recheck(svc.db)
        data = await finish(
            asyncio.to_thread(
                comparison, svc.db.root / "state.sqlite", key, svc.cfg.simulation_rate
            )
        )
    who.recheck(svc.db)
    return data


@router.get("/jobs/{key}/design")
async def original_design(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    design = svc.jobs.job(key)["design_hash"]
    check(design, "notFound", 404)
    return Response(
        svc.library.design(design),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="design-{design[:12]}.openlaserpi.json"'
        },
    )


@router.get("/jobs/{key}/processes")
async def job_processes(
    request: Request,
    who: Reader,
    key: str,
    offset: int = Query(0, ge=0, le=1000),
    limit: int = Query(6, ge=1, le=20),
):
    svc = request.app.state.service
    record = svc.jobs.job(key)
    design = record["design_hash"]
    check(design, "notFound", 404)
    async with svc.worker:
        body = svc.library.design(design)
        return await asyncio.to_thread(settings_page, body, record["profile"], offset, limit)


@router.get("/jobs/{key}/download")
async def download_job(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    job = svc.jobs.job(key)
    async with svc.worker:
        await asyncio.to_thread(svc.library.verify, job["hash"])
    return FileResponse(
        svc.library.path(job["hash"]), media_type="application/octet-stream", filename=job["name"]
    )


@router.get("/jobs/{key}/preview")
async def job_preview(request: Request, who: Reader, key: str):
    svc = request.app.state.service
    row = svc.jobs.job(key)
    profile = row["profile"]["data"]
    meta = row["metadata"]
    pending = "position" not in meta
    epoch = svc.machine.epoch
    if pending:
        svc.jobs.current(row)
        ctx = svc.machine.ctx()
    else:
        physical = Resolution(**meta["resolution"]) if meta.get("resolution") else None
        ctx = Context(
            tuple(meta["position"]),
            tuple(meta["offset"]),
            profile["width"],
            profile["height"],
            min(physical.feed, profile["maxFeed"]) if physical else profile["maxFeed"],
            profile["maxPower"],
            profile["capabilities"]["air"],
            physical,
        )
    async with svc.worker:
        report = await asyncio.to_thread(evaluate, svc.library, row["hash"], ctx)
    if pending:
        check(epoch == svc.machine.epoch and svc.machine.ctx() == ctx, "expired", 409)
        svc.jobs.current(svc.jobs.job(key))
    return JSONResponse(report)


@router.post("/jobs/{key}/repeat")
async def repeat(request: Request, who: Operator, key: str, origin: CheckOrigin | None = None):
    svc = request.app.state.service
    if origin is not None:
        origin.verify(request)
        if not svc.machine.profile.simulated:
            svc.machine.usb.require_owner(who)
    return svc.jobs.repeat(key, who.id, for_review=origin is not None)


@router.post("/jobs/{key}/preflight")
async def preflight(request: Request, who: Operator, key: str, origin: Inspection | None = None):
    svc = request.app.state.service
    if origin is not None:
        origin.verify(request)
    return JSONResponse(await svc.jobs.preflight(key, who, origin.afterFrame if origin else None))


@router.post("/jobs/{key}/{operation}")
async def approve(
    request: Request, who: Operator, key: str, operation: Literal["start", "frame"], data: Approval
):
    svc = request.app.state.service
    await svc.jobs.approved(
        key,
        who,
        data.approval,
        data.present,
        operation == "frame",
        local_token=data.localToken,
        protections=data.protections,
    )
    return svc.snapshot(who)


@router.delete("/jobs/{key}")
async def dequeue(request: Request, who: Operator, key: str):
    svc = request.app.state.service
    row = svc.jobs.job(key)
    check(row["state"] == "queued" and not svc.jobs.framing(key), "unsafeState", 409)
    with svc.db.atomic():
        svc.db.execute("DELETE FROM jobs WHERE id=?", key)
        svc.db.gc_design(row["design_hash"])
    svc.library.gc(row["hash"])
    svc.db.audit(who.id, "job.remove", key)
    return {"ok": True}
