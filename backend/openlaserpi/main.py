"""Local HTTP entry point. Use a single worker per data directory."""

import asyncio
import base64
import hashlib
import json
import logging
import os
import sqlite3
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse
from starlette.exceptions import HTTPException

from openlaserpi import VERSION
from openlaserpi.api import (
    accounts,
    cameras,
    hardware,
    integrations,
    jobs,
    machine,
    plugins,
    studio,
    system,
    usb,
)
from openlaserpi.authentication.http import Guard, origin_ok
from openlaserpi.authentication.service import Reader
from openlaserpi.core import Config, Problem
from openlaserpi.service import Service
from openlaserpi.web import WebFiles


class JsonLog(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        return json.dumps(
            {
                "time": self.formatTime(record),
                "level": record.levelname,
                "source": record.name,
                "message": record.getMessage()[:500],
            }
        )


def create_app(config: Config | None = None) -> FastAPI:
    cfg = config or Config.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.shutdown_complete = False
        app.state.service = Service(cfg)
        await app.state.service.mqtt.start()
        try:
            yield
        finally:
            await app.state.service.close()
            app.state.shutdown_complete = True

    app = FastAPI(
        title="OpenLaserPi",
        version=VERSION,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    # A sandboxed document has an opaque origin. Some engines therefore reject
    # external scripts even from 'self'. Bind a single, packaged bootstrap by hash.
    bootstrap = cfg.web / "pdf-frame.js"
    pdf_hash = None
    if bootstrap.is_file() and not bootstrap.is_symlink() and bootstrap.stat().st_size <= 32768:
        source = bootstrap.read_text(encoding="utf-8")
        if "</script" in source.lower():
            raise RuntimeError("Unexpected closing tag in PDF bootstrap")
        pdf_hash = base64.b64encode(hashlib.sha256(source.encode()).digest()).decode("ascii")
        frame = (
            '<!doctype html><html lang="en"><head><meta charset="utf-8">'
            "<title>OpenLaserPi</title></head><body><script>" + source + "</script></body></html>"
        )

        @app.get("/pdf-frame.html", include_in_schema=False)
        async def pdf_frame():
            return HTMLResponse(frame, headers={"Cache-Control": "no-store"})

    app.add_middleware(Guard, cfg=cfg, pdf_hash=pdf_hash)
    app.include_router(accounts.router)
    app.include_router(machine.router)
    app.include_router(usb.router)
    app.include_router(hardware.router)
    app.include_router(jobs.router)
    app.include_router(studio.router)
    app.include_router(integrations.router)
    app.include_router(cameras.router)
    app.include_router(plugins.router)
    app.include_router(system.router)

    @app.exception_handler(Problem)
    async def problem(request: Request, exc: Problem):
        return JSONResponse({"code": exc.code, **exc.context}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation(request: Request, exc: RequestValidationError):
        return JSONResponse(
            {
                "code": "invalid",
                "fields": [str(e["loc"][-1])[:40] for e in exc.errors()[:8] if e.get("loc")],
            },
            status_code=422,
        )

    @app.exception_handler(sqlite3.IntegrityError)
    async def duplicate(request: Request, exc: sqlite3.IntegrityError):
        return JSONResponse({"code": "conflict"}, status_code=409)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        return JSONResponse(
            {
                "code": {404: "notFound", 408: "transferTimeout", 413: "tooLarge"}.get(
                    exc.status_code, "invalid"
                )
            },
            status_code=exc.status_code,
        )

    @app.get("/api/health")
    async def health():
        svc: Service = app.state.service
        return {
            "ok": True,
            "version": VERSION,
            "maintenance": svc.maintenance,
            "safe": svc.safe if svc.maintenance else False,
        }

    @app.get("/api/openapi.json", include_in_schema=False)
    async def schema(who: Reader):
        return app.openapi()

    @app.websocket("/api/events")
    async def events(ws: WebSocket):
        svc: Service = ws.app.state.service
        header = ws.headers.get("authorization", "")
        if svc.restoring or not origin_ok(ws.headers, cfg, not header) or svc.clients >= 24:
            await ws.close(code=1008)
            return
        try:
            svc.auth.principal(ws)
        except Problem:
            await ws.close(code=1008)
            return
        svc.clients += 1
        try:
            await ws.accept()
            while True:
                if svc.restoring:
                    await ws.close(code=1012)
                    return
                viewer = svc.auth.principal(ws)
                async with asyncio.timeout(2):
                    packet = svc.snapshot(viewer)
                    if viewer.scope == "session":
                        packet["viewerId"] = viewer.id
                    await ws.send_json(packet)
                try:
                    async with asyncio.timeout(0.25 if svc.machine.busy else 1):
                        msg = await ws.receive()
                        if msg["type"] != "websocket.disconnect":
                            await ws.close(code=1008)
                        return
                except TimeoutError:
                    pass
        except Problem:
            await ws.close(code=1008)
        except (WebSocketDisconnect, TimeoutError, RuntimeError, OSError):
            pass
        finally:
            svc.clients -= 1

    if (cfg.web / "index.html").is_file():
        app.mount("/", WebFiles(cfg.web), name="web")
    return app


settings = Config.from_env()
app = create_app(settings)


def run() -> None:
    os.umask(0o077)
    handler = logging.StreamHandler()
    handler.setFormatter(JsonLog())
    logging.basicConfig(level=logging.INFO, handlers=[handler])
    cfg = uvicorn.Config(
        app,
        host=settings.host,
        port=settings.port,
        workers=1,
        proxy_headers=False,
        ws_max_size=1024,
        ws_max_queue=2,
        access_log=False,
        log_config=None,
    )
    server = uvicorn.Server(cfg)
    restart = False

    def request_exit(relaunch: bool) -> None:
        nonlocal restart
        restart = relaunch
        server.should_exit = True

    if os.getenv("OLP_MANAGED") == "1":
        app.state.request_exit = request_exit
    try:
        server.run()
    except KeyboardInterrupt:
        # Uvicorn replays SIGINT after its graceful shutdown. Only handle that
        # replay once our own cleanup has succeeded. Keep forced exits visible.
        if (
            not server.should_exit
            or server.force_exit
            or not getattr(app.state, "shutdown_complete", False)
        ):
            raise
        return
    if restart:
        # EX_TEMPFAIL requests a fresh process via the native systemd service.
        raise SystemExit(75)


if __name__ == "__main__":
    run()
