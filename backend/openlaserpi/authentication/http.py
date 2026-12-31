"""Same-origin browser boundary, upload caps and secure response headers."""

import asyncio
import time
from ipaddress import ip_address, ip_network
from urllib.parse import urlsplit

from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.requests import HTTPConnection
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from openlaserpi.core import Config, Problem


def origin_ok(headers: Headers, cfg: Config, required: bool = False) -> bool:
    host = headers.get("host", "")
    raw = headers.get("origin", "")
    try:
        url = urlsplit("http://" + host)
        if not host or url.username or url.password or url.path or url.query or url.fragment:
            return False
        name = url.hostname or ""
        if name not in ("localhost", "testserver", "openlaserpi.local"):
            if not cfg.public_origin or urlsplit(cfg.public_origin).netloc != host:
                address = ip_address(name)
                if not (address.is_private or address.is_loopback):
                    return False
        expected = cfg.public_origin or ("https://" if cfg.secure else "http://") + host
        return (not required and not raw) or (raw == expected and urlsplit(expected).netloc == host)
    except ValueError:
        return False


class Guard:
    def __init__(self, app: ASGIApp, cfg: Config, pdf_hash: str | None = None):
        self.app, self.cfg = app, cfg
        self.network = ip_network(cfg.lan_cidr) if cfg.lan_cidr else None
        self.pdf_scripts = f"'sha256-{pdf_hash}' blob:" if pdf_hash else "'none'"

    def permitted(self, scope: Scope) -> bool:
        if self.network is None:
            return True
        client = scope.get("client")
        if not client:
            return False
        try:
            address = ip_address(client[0])
            return address.is_loopback or address in self.network
        except ValueError:
            return False

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket") and not self.permitted(scope):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            else:
                await JSONResponse({"code": "forbidden"}, status_code=403)(scope, receive, send)
            return
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        method = scope["method"]
        url = scope["path"]
        size = 0
        cap = 64 * 1024
        if url in ("/api/files", "/api/studio/import"):
            cap = self.cfg.max_file + 65536
        elif url == "/api/system/backups/import":
            cap = self.cfg.quota + 512 * 1024**2
        elif url.startswith("/api/plugins/") and url.endswith("/import"):
            cap = 512 * 1024 + 65536
        elif url.startswith(
            (
                "/api/projects",
                "/api/studio/projects",
                "/api/studio/",
                "/api/plugins",
                "/api/materials/import",
                "/api/materials/inspect",
            )
        ):
            cap = 5 * 1024**2
        elif url in ("/api/login", "/api/machine/control"):
            cap = 4096
        elif url in ("/api/files/move/check", "/api/files/move/apply"):
            cap = 512 * 1024
        elif url == "/api/machine/reports":
            cap = 256 * 1024

        deadline = time.monotonic() + (600 if url == "/api/system/backups/import" else 180)

        async def limited() -> Message:
            nonlocal size
            if method in ("GET", "HEAD"):
                return await receive()
            try:
                async with asyncio.timeout(min(30, deadline - time.monotonic())):
                    message = await receive()
            except TimeoutError as exc:
                raise HTTPException(408) from exc
            size += len(message.get("body", b""))
            if size > cap:
                # FastAPI preserves HTTPException during its own JSON decoding.
                raise HTTPException(413)
            return message

        async def secure(message: Message) -> None:
            if message["type"] == "http.response.start":
                if (
                    method in ("POST", "PUT", "DELETE")
                    and 200 <= message["status"] < 300
                    and url not in ("/api/jobs/search", "/api/files/move/check")
                    and url.startswith(
                        (
                            "/api/files",
                            "/api/folders",
                            "/api/jobs",
                            "/api/studio/generate",
                            "/api/projects",
                            "/api/studio/projects",
                        )
                    )
                ):
                    scope["app"].state.service.catalog_revision += 1
                if (
                    method in ("POST", "PUT", "DELETE")
                    and 200 <= message["status"] < 300
                    and url.startswith(("/api/materials", "/api/studio/materials"))
                    and url != "/api/materials/inspect"
                ):
                    scope["app"].state.service.materials_revision += 1
                out = MutableHeaders(scope=message)
                out["Content-Security-Policy"] = (
                    "default-src 'self'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                    "object-src 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; worker-src 'self' blob:"
                )
                out["X-Content-Type-Options"] = "nosniff"
                out["Referrer-Policy"] = "no-referrer"
                if url == "/pdf-frame.html":
                    # The converter runs under an opaque origin, even when opened directly.
                    out["Content-Security-Policy"] = (
                        f"default-src 'none'; script-src {self.pdf_scripts}; worker-src blob:; "
                        "img-src data: blob:; connect-src 'none'; base-uri 'none'; "
                        "form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts"
                    )
                    out["X-Frame-Options"] = "SAMEORIGIN"
                else:
                    out["X-Frame-Options"] = "DENY"
                out["Permissions-Policy"] = "geolocation=(), camera=(), microphone=()"
                if url.startswith("/api"):
                    out["Cache-Control"] = "no-store"
                if self.cfg.secure:
                    out["Strict-Transport-Security"] = "max-age=31536000"
            await send(message)

        try:
            if not origin_ok(headers, self.cfg):
                raise Problem("originDenied", 403)
            if (
                method not in ("GET", "HEAD")
                and headers.get("x-openlaserpi") != "1"
                and not headers.get("authorization", "").startswith("Bearer ")
            ):
                raise Problem("csrf", 403)
            length = headers.get("content-length", "0")
            if not length.isdecimal() or len(length) > 12 or int(length) > cap:
                raise Problem("tooLarge", 413)
            if url.startswith("/api") and url != "/api/machine/control":
                client = scope.get("client")
                scope["app"].state.service.auth.limits.charge(
                    "http:" + (client[0] if client else "?"), 600
                )
            svc = scope["app"].state.service
            write = method not in ("GET", "HEAD")
            read = not write and url.startswith("/api/") and url != "/api/health"
            if (read and svc.restoring) or (write and svc.locked):
                raise Problem("maintenance", 503)
            if write and svc.maintenance and url != "/api/machine/control":
                raise Problem("maintenance", 503)
            if write:
                if url.startswith("/api/") and url not in ("/api/login", "/api/setup"):
                    # Before JSON buffering. Endpoint dependencies authenticate
                    # again after the body arrives and check route permissions.
                    who = svc.auth.principal(HTTPConnection(scope))
                    if cap > 65536 and url != "/api/system/backups/import":
                        who.allow("operate")
                if svc.writers >= 8 and url != "/api/machine/control":
                    raise Problem("transferBusy", 429)
                svc.writers += 1
            if read:
                svc.readers += 1
            try:
                await self.app(scope, limited, secure)
            finally:
                if write:
                    svc.writers -= 1
                if read:
                    svc.readers -= 1
        except Problem as exc:
            await JSONResponse({"code": exc.code}, status_code=exc.status)(scope, receive, secure)
