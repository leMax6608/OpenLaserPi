"""Restricted, explicit maintenance operations and a diagnostics allowlist."""

import asyncio
import platform
import sqlite3
import tempfile
from collections.abc import AsyncIterator, Awaitable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal, TypeVar

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from openlaserpi import VERSION
from openlaserpi.authentication.service import Administrator, Principal
from openlaserpi.authentication.service import verify as check_password
from openlaserpi.core import Problem, check
from openlaserpi.database.store import now
from openlaserpi.service import Service
from openlaserpi.system import releases
from openlaserpi.system.vault import available, vault_errors

router = APIRouter(prefix="/api/system", tags=["maintenance"])
T = TypeVar("T")


class Reauthenticate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=256, repr=False)


class Restore(Reauthenticate):
    confirmation: Literal["RESTORE"]
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


async def verify(svc: Service, who: Principal, password: str) -> None:
    svc.auth.limits.charge("confirm:" + who.id, 6)
    stored = svc.db.get("SELECT password FROM users WHERE id=?", who.id)["password"]
    async with svc.auth.hash_lock:
        valid = await asyncio.to_thread(check_password, password, stored)
    if not valid:
        svc.db.audit(who.id, "confirm", "", "denied")
        raise Problem("badLogin", 403)


async def finish(work: Awaitable[T]) -> T:
    """Hold the maintenance lock until disk writes end, even on client cancellation."""
    task = asyncio.ensure_future(work)
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        await task
        raise


@asynccontextmanager
async def exclusive(svc: Service, who: Principal, replacing: bool = False) -> AsyncIterator[None]:
    check(svc.writers == 1 and not svc.maintenance, "maintenance", 409)
    check(svc.quiet, "unsafeState", 409)
    check(
        svc.db.one("SELECT 1 FROM credentials WHERE hash=? AND expires>?", who.key, now()),
        "unauthorized",
        401,
    )
    svc.locked = True
    svc.restoring = replacing
    svc.jobs.approvals.clear()
    try:
        if replacing:
            for _ in range(100):
                if not svc.readers:
                    break
                await asyncio.sleep(0.05)
            check(not svc.readers, "maintenance", 409)
        with vault_errors():
            yield
    finally:
        svc.restoring = False
        svc.locked = False


@router.get("")
async def diagnostics(request: Request, who: Administrator):
    svc: Service = request.app.state.service
    db = svc.db
    return {
        "version": 1,
        "time": now(),
        "host": svc.host,
        "runtime": {
            "platform": platform.system(),
            "architecture": platform.machine(),
            "python": platform.python_version(),
            "sqlite": sqlite3.sqlite_version,
            "schema": db.execute("PRAGMA user_version").fetchone()[0],
        },
        "machine": {
            "simulation": svc.machine.profile.simulated,
            "state": svc.machine.state,
            "fault": svc.machine.fault,
        },
        "storage": {
            "usage": svc.library.usage(),
            "quota": svc.cfg.quota,
            "maxFile": svc.cfg.max_file,
            "database": db.execute("PRAGMA page_size").fetchone()[0]
            * db.execute("PRAGMA page_count").fetchone()[0],
            "captures": db.get("SELECT coalesce(sum(size),0) n FROM captures")["n"],
        },
        "maintenance": svc.maintenance,
        "serialDiagnostics": svc.cfg.serial_enabled,
        "managed": hasattr(request.app.state, "request_exit"),
        "events": db.all("SELECT time,event,result FROM audit ORDER BY id DESC LIMIT 100"),
    }


@router.get("/backups")
async def backups(request: Request, who: Administrator):
    svc: Service = request.app.state.service
    with vault_errors():
        return await asyncio.to_thread(svc.vault.list)


@router.post("/backups")
async def create(request: Request, who: Administrator):
    svc: Service = request.app.state.service
    async with exclusive(svc, who):
        result = await finish(asyncio.to_thread(svc.vault.create))
        svc.db.audit(who.id, "backup.create", result["id"])
        return result


@router.post("/backups/import")
async def upload(request: Request, who: Administrator):
    svc: Service = request.app.state.service
    vault = svc.vault
    length = int(request.headers.get("content-length", "0"))
    check(0 < length <= vault.limit, "tooLarge", 413)
    async with exclusive(svc, who):
        available(vault.path, length * 3)
        with tempfile.TemporaryDirectory(dir=vault.path, prefix=".stage-") as tmp:
            src = Path(tmp) / "upload"
            written = 0
            try:
                async with asyncio.timeout(600):
                    with src.open("xb") as target:
                        async for part in request.stream():
                            written += len(part)
                            check(written <= length, "tooLarge", 413)
                            if part:
                                await finish(asyncio.to_thread(target.write, part))
            except TimeoutError as exc:
                raise Problem("backupTimeout", 408) from exc
            check(written == length, "integrity")
            result = await finish(asyncio.to_thread(vault.import_archive, src))
            svc.db.audit(who.id, "backup.import", result["id"])
            return result


@router.get("/backups/{key}")
async def download(request: Request, key: str, who: Administrator):
    svc: Service = request.app.state.service
    return FileResponse(
        svc.vault.resolve(key),
        media_type="application/octet-stream",
        filename="OpenLaserPi-" + key + ".olpb",
    )


@router.post("/backups/{key}/inspect")
async def inspect(request: Request, key: str, who: Administrator):
    svc: Service = request.app.state.service
    async with exclusive(svc, who):
        return await finish(asyncio.to_thread(svc.vault.inspect, key))


async def replace(svc: Service, key: str, sha: str, actor: str):
    result = await asyncio.to_thread(svc.vault.restore, key, sha, svc.mqtt.device)
    await svc.detach()
    svc.attach()
    svc.db.audit(actor, "backup.restore", key)
    return result


@router.post("/backups/{key}/restore")
async def restore(request: Request, key: str, data: Restore, who: Administrator):
    svc: Service = request.app.state.service
    await verify(svc, who, data.password)
    async with exclusive(svc, who, replacing=True):
        return await finish(replace(svc, key, data.sha256, who.id))


@router.delete("/backups/{key}")
async def remove(request: Request, key: str, who: Administrator):
    svc: Service = request.app.state.service
    async with exclusive(svc, who):
        await finish(asyncio.to_thread(svc.vault.delete, key))
        svc.db.audit(who.id, "backup.delete", key)
        return {"ok": True}


class Update(Reauthenticate):
    version: str = Field(max_length=60)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    channel: Literal["stable", "preview"]
    confirmation: Literal["UPDATE"]


class Stop(Reauthenticate):
    confirmation: Literal["RESTART", "STOP"]


@router.post("/releases")
async def releases_list(
    request: Request, who: Administrator, channel: Literal["stable", "preview"] = "stable"
):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("releases:" + who.id, 8)
    try:
        entries = await asyncio.to_thread(releases.discover, channel == "preview")
    except (releases.Unavailable, releases.InvalidRelease) as exc:
        raise Problem("releaseCheck", 502) from exc
    return {
        "current": VERSION,
        "channel": channel,
        "checked": now(),
        "latest": entries[0].summary() if entries else None,
        "newer": bool(
            entries and releases.version_key(entries[0].version) > releases.version_key(VERSION)
        ),
    }


def prepare(svc: Service, data: Update):
    try:
        check(releases.version_key(data.version) > releases.version_key(VERSION), "releaseInvalid")
        check(data.channel == "preview" or "-" not in data.version, "releaseInvalid")
        entry = releases.official(data.version, data.sha256)
        available(svc.cfg.root, releases.MAX_EXPANDED + entry.size)
        folder = svc.cfg.root / "updates"
        target = releases.download(entry, folder)
        for file in folder.glob("openlaserpi-*-server.tar.gz"):
            if file != target and file.is_file():
                file.unlink()
        backup = svc.vault.create(recovery=True)
        return {"release": entry.summary(), "backup": backup}
    except releases.InvalidRelease as exc:
        raise Problem("releaseInvalid") from exc
    except releases.Unavailable as exc:
        raise Problem("releaseCheck", 502) from exc


@router.post("/updates")
async def stage(request: Request, who: Administrator, data: Update):
    svc: Service = request.app.state.service
    check(hasattr(request.app.state, "request_exit"), "unmanaged", 409)
    await verify(svc, who, data.password)
    async with exclusive(svc, who):
        result = await finish(asyncio.to_thread(prepare, svc, data))
        svc.db.audit(who.id, "update.stage", data.version)
        return result


@router.post("/service")
async def service(request: Request, who: Administrator, data: Stop):
    svc: Service = request.app.state.service
    check(hasattr(request.app.state, "request_exit"), "unmanaged", 409)
    await verify(svc, who, data.password)
    async with exclusive(svc, who):
        svc.db.audit(who.id, "service." + data.confirmation.lower())
        svc.stopping = True
        request.app.state.request_exit(data.confirmation == "RESTART")
    return {"ok": True}
