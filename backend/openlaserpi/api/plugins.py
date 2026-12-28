"""Curated data packages always go through normal model and role checks."""

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, File, Request, UploadFile

from openlaserpi.api import cameras, machine, studio
from openlaserpi.authentication.service import Administrator, Operator, Reader
from openlaserpi.core import Problem, check
from openlaserpi.jobs.library import safe_name
from openlaserpi.plugins.catalog import Install, Manifest, Options, examples
from openlaserpi.service import Service

router = APIRouter(prefix="/api/plugins", tags=["plugins"])


@router.get("")
async def plugins(request: Request, who: Reader):
    svc: Service = request.app.state.service
    admin = who.role == "admin" and who.scope == "session"
    return {
        "api": 1,
        "errors": svc.plugins.errors,
        "items": [svc.plugins.describe(k, admin) for k in svc.plugins.entries],
    }


@router.get("/examples")
async def bundled(who: Administrator):
    return examples()


@router.post("/inspect")
async def inspect(request: Request, who: Administrator, data: Manifest):
    svc: Service = request.app.state.service
    existing = svc.plugins.entries.get(data.id)
    return {
        "manifest": data,
        "sha256": data.checksum,
        "revision": existing[0] if existing else 0,
        "provides": [k for k, v in data.contributes.model_dump().items() if v],
    }


@router.post("")
async def add(request: Request, who: Administrator, data: Install):
    return request.app.state.service.plugins.install(data, who.id)


@router.put("/{key}")
async def settings(request: Request, who: Administrator, key: str, revision: int, data: Options):
    return request.app.state.service.plugins.configure(key, revision, data, who.id)


@router.delete("/{key}")
async def remove(request: Request, who: Administrator, key: str, revision: int):
    request.app.state.service.plugins.remove(key, revision, who.id)
    return {"ok": True}


@router.post("/{key}/copy/{kind}")
async def copy(
    request: Request,
    who: Operator,
    key: str,
    kind: Literal["materials", "project", "profile", "camera"],
):
    svc: Service = request.app.state.service
    _, item = svc.plugins.get(key, True)
    data = item.manifest.contributes
    check(getattr(data, kind), "unsupported")
    if kind == "materials" and data.materials:
        result = await studio.import_recipes(request, who, data.materials)
    elif kind == "project" and data.project:
        result = await studio.create_project(request, who, data.project)
    else:
        who.allow("admin")
        if kind == "profile" and data.profile:
            result = await machine.create_profile(data.profile, who, request)
        elif kind == "camera" and data.camera:
            result = await cameras.add(request, who, data.camera)
        else:
            raise ValueError("Invalid contribution")
    svc.db.audit(who.id, "plugin.copy." + kind, key)
    return result


@router.post("/{key}/import")
async def load_csv(request: Request, who: Operator, key: str, file: Annotated[UploadFile, File()]):
    svc: Service = request.app.state.service
    revision, item = svc.plugins.get(key, True)
    importer = item.manifest.contributes.importer
    name = safe_name(file.filename or "")
    check(name.lower().endswith(".csv"), "format")
    if not importer:
        raise Problem("unsupported")
    async with svc.worker:
        data = await file.read(512 * 1024 + 1)
        project = await asyncio.to_thread(importer.project, data, svc.machine.key, name)
    check(svc.plugins.get(key, True)[0] == revision, "conflict", 409)
    return await studio.create_project(request, who, project)
