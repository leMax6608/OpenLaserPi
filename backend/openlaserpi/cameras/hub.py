"""One camera worker, demand-driven frames, private optional captures."""

import asyncio
import io
import logging
import os
import re
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from openlaserpi.authentication.service import Principal
from openlaserpi.cameras.alignment import Observations
from openlaserpi.cameras.imaging import Frame, capture, image
from openlaserpi.cameras.schema import Camera
from openlaserpi.core import Problem, check, digest, uid
from openlaserpi.database.store import Store, now
from PIL import Image, ImageOps
from pydantic import ValidationError

log = logging.getLogger(__name__)
MAX_STILLS = 300
MAX_BYTES = 64 * 1024**2
MAX_CLIP = 60


@dataclass
class Source:
    cfg: Camera
    revision: int
    profile: str
    profile_revision: int
    frame: Frame | None = None
    error: str | None = None
    next_at: float = 0
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    @property
    def fresh(self) -> bool:
        return bool(
            self.frame
            and not self.error
            and 0 <= time.time() - self.frame.timestamp <= self.cfg.stale_after
        )


def animated(items: list[tuple[Path, str]]) -> bytes:
    frames = []
    for path, sha in items:
        data = path.read_bytes()
        check(digest(data) == sha, "integrity")
        im = ImageOps.contain(image(data), (480, 320))
        frames.append(im.convert("P", palette=Image.Palette.ADAPTIVE, colors=128))
    check(len(frames) >= 2, "emptyFile")
    stream = io.BytesIO()
    frames[0].save(
        stream,
        format="GIF",
        save_all=True,
        append_images=frames[1:],
        duration=350,
        loop=0,
        optimize=False,
    )
    return stream.getvalue()


class Cameras:
    def __init__(self, db: Store):
        self.db = db
        self.generation = 0
        self.observations = Observations()
        self.root = db.root / "captures"
        self.root.mkdir(mode=0o700, exist_ok=True)
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="camera")
        self.sources: dict[str, Source] = {}
        self.recorders: dict[tuple[str, str], asyncio.Task[None]] = {}
        self.pending: set[asyncio.Task[None]] = set()
        self.rendering = False
        for row in db.all("SELECT id FROM records WHERE kind='cameras' LIMIT 4"):
            try:
                self.load(row["id"])
            except (Problem, ValidationError, KeyError, ValueError):
                log.warning("Skipped invalid camera entry")

    def get(self, key: str) -> Source:
        if key not in self.sources:
            raise Problem("notFound", 404)
        return self.sources[key]

    def load(self, key: str) -> None:
        record = self.db.record("cameras", key)
        data = record["data"]
        self.sources[key] = Source(
            Camera.model_validate(data["config"]),
            record["revision"],
            data["profile"],
            data["revision"],
        )

    def info(self, key: str, admin: bool = False) -> dict[str, Any]:
        src = self.get(key)
        cfg = src.cfg
        result = {
            "id": key,
            "name": cfg.name,
            "revision": src.revision,
            "provider": cfg.provider,
            "enabled": cfg.enabled,
            "fps": cfg.fps,
            "dashboard": cfg.dashboard,
            "available": src.fresh,
            "error": src.error,
            "timestamp": src.frame.timestamp if src.frame else None,
            "staleAfter": cfg.stale_after,
            "calibrated": bool(
                cfg.calibration and (cfg.provider == "chart" or cfg.calibration.inputSize)
            ),
            "sizeMismatch": bool(
                cfg.calibration
                and (
                    cfg.calibration.inputSize is None
                    and cfg.provider != "chart"
                    or src.fresh
                    and src.frame
                    and not src.frame.rectified
                )
            ),
            "profile": src.profile,
            "profileRevision": src.profile_revision,
            "recording": any(k == key for k, _ in self.recorders),
        }
        if admin:
            result["config"] = cfg.model_dump()
        return result

    @property
    def available(self) -> bool | None:
        physical = [
            src for src in self.sources.values() if src.cfg.enabled and src.cfg.provider != "chart"
        ]
        return any(src.fresh for src in physical) if physical else None

    def save(
        self,
        cfg: Camera,
        profile: str,
        profile_revision: int,
        actor: str,
        key: str = "",
        revision: int = 0,
        *,
        reviewed: bool = False,
    ):
        if key:
            current = self.get(key)
            check(current.revision == revision, "conflict", 409)
            prior = current.cfg
            if cfg.calibration and not reviewed:
                check(cfg.calibration == prior.calibration, "cameraReview", 409)
                check(
                    (
                        cfg.provider,
                        cfg.source,
                        cfg.rotation,
                        cfg.lens,
                        cfg.shape,
                        profile,
                        profile_revision,
                    )
                    == (
                        prior.provider,
                        prior.source,
                        prior.rotation,
                        prior.lens,
                        prior.shape,
                        current.profile,
                        current.profile_revision,
                    ),
                    "calibration",
                    409,
                )
        else:
            check(cfg.provider == "chart" or cfg.calibration is None, "cameraReview", 409)
            check(len(self.sources) < 4, "limit")
            key = uid()
        if cfg.enabled and cfg.provider != "chart":
            check(
                all(
                    id == key
                    or not src.cfg.enabled
                    or (cfg.provider, cfg.source) != (src.cfg.provider, src.cfg.source)
                    for id, src in self.sources.items()
                ),
                "inUse",
                409,
            )
        self.db.save(
            "cameras",
            key,
            cfg.name,
            {"config": cfg.model_dump(), "profile": profile, "revision": profile_revision},
            actor,
            revision,
        )
        self.cancel(key)
        self.load(key)
        self.generation += 1
        self.db.audit(actor, "camera.calibrate" if reviewed else "camera.save", key)
        return self.info(key, True)

    def cancel(self, key: str) -> None:
        for index, task in list(self.recorders.items()):
            if index[0] == key:
                task.cancel()
                self.recorders.pop(index, None)

    def remove(self, key: str, revision: int, actor: str) -> None:
        check(self.get(key).revision == revision, "conflict", 409)
        self.db.execute("DELETE FROM records WHERE kind='cameras' AND id=?", key)
        self.cancel(key)
        del self.sources[key]
        self.generation += 1
        self.db.audit(actor, "camera.delete", key)

    async def frame(self, key: str, force: bool = False) -> Frame:
        src = self.get(key)
        cfg = src.cfg
        check(cfg.enabled, "cameraOff", 409)
        async with src.lock:
            check(self.sources.get(key) is src, "conflict", 409)
            if time.monotonic() < src.next_at:
                if not force:
                    if src.frame and src.fresh:
                        return src.frame
                    raise Problem(src.error or "cameraFailed", 503)
                await asyncio.sleep(max(0, src.next_at - time.monotonic()))
            try:
                check(self.sources.get(key) is src, "conflict", 409)
                start = time.monotonic()
                frame = await asyncio.get_running_loop().run_in_executor(self.worker, capture, cfg)
                check(self.sources.get(key) is src, "conflict", 409)
                src.frame = frame
                src.next_at = max(start + 1 / cfg.fps, time.monotonic() + 0.04)
                src.error = None
                return frame
            except Exception as exc:
                src.frame = None
                src.error = exc.code if isinstance(exc, Problem) else "cameraFailed"
                src.next_at = time.monotonic() + 3
                raise Problem(src.error, 503) from exc

    def path(self, key: str) -> Path:
        check(re.fullmatch(r"[a-f0-9]{32}", key), "invalid")
        return self.root / (key + ".jpg")

    def delete(self, key: str) -> None:
        self.db.get("SELECT id FROM captures WHERE id=?", key)
        self.path(key).unlink(missing_ok=True)
        self.db.execute("DELETE FROM captures WHERE id=?", key)

    async def snapshot(
        self, key: str, kind: str, job: str = "", *, principal: Principal | None = None
    ) -> dict[str, Any]:
        frame = await self.frame(key, force=kind in ("before", "after"))
        if principal:
            principal.recheck(self.db)
        data = frame.jpeg
        check(shutil.disk_usage(self.root).free > len(data) + 64 * 1024**2, "storage", 507)
        while True:
            usage = self.db.get("SELECT count(*) n,coalesce(sum(size),0) bytes FROM captures")
            if usage["bytes"] + len(data) <= MAX_BYTES and usage["n"] < MAX_STILLS:
                break
            self.delete(self.db.get("SELECT id FROM captures ORDER BY created,rowid LIMIT 1")["id"])
        token = uid()
        path = self.path(token)
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
            self.db.execute(
                "INSERT INTO captures VALUES (?,?,?,?,?,?,?)",
                token,
                key,
                job,
                kind,
                now(),
                len(data),
                digest(data),
            )
        except OSError as exc:
            path.unlink(missing_ok=True)
            raise Problem("storage", 507) from exc
        return self.db.get("SELECT * FROM captures WHERE id=?", token)

    async def observe(self, key: str, kind: str, job: str) -> None:
        try:
            await self.snapshot(key, kind, job)
        except Exception:
            log.warning("Optional job capture unavailable")
            if key in self.sources:
                self.sources[key].error = "cameraFailed"

    async def before(self, job: str) -> None:
        tasks = [
            self.observe(key, "before", job)
            for key, src in self.sources.items()
            if src.cfg.enabled and src.cfg.snapshots
        ]
        if tasks:
            await asyncio.gather(*tasks)

    async def timelapse(self, key: str, job: str, interval: int) -> None:
        try:
            for _ in range(MAX_CLIP):
                await self.observe(key, "interval", job)
                await asyncio.sleep(interval)
        finally:
            self.recorders.pop((key, job), None)

    def job(self, event: dict[str, Any]) -> None:
        job = event["id"]
        for key, src in self.sources.items():
            cfg = src.cfg
            if not cfg.enabled:
                continue
            if event["state"] == "running":
                if cfg.interval:
                    self.recorders[(key, job)] = asyncio.create_task(
                        self.timelapse(key, job, cfg.interval)
                    )
            else:
                if task := self.recorders.pop((key, job), None):
                    task.cancel()
                if cfg.snapshots and len(self.pending) < 8:
                    task = asyncio.create_task(self.observe(key, "after", job))
                    self.pending.add(task)
                    task.add_done_callback(self.pending.discard)

    async def clip(self, key: str, job: str) -> bytes:
        check(not self.rendering, "limit", 429)
        entries = self.db.all(
            "SELECT id,hash FROM captures WHERE camera=? AND job=? AND job<>'' ORDER BY created,rowid LIMIT ?",
            key,
            job,
            MAX_CLIP,
        )
        items = [(self.path(row["id"]), row["hash"]) for row in entries]
        self.rendering = True
        try:
            return await asyncio.get_running_loop().run_in_executor(self.worker, animated, items)
        except OSError as exc:
            raise Problem("integrity") from exc
        finally:
            self.rendering = False

    async def close(self) -> None:
        tasks = [*self.recorders.values(), *self.pending]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self.worker.shutdown(wait=False, cancel_futures=True)
