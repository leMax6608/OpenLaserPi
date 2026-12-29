"""Serve versioned, precompressed application code without caching user data."""

import os
import re
from pathlib import Path

from starlette.datastructures import Headers
from starlette.exceptions import HTTPException
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

ASSET = re.compile(r"assets/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}\.(js|mjs|css|woff2)")
WEIGHT = re.compile(r"q\s*=\s*(0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)")


def encodings(headers: Headers) -> tuple[float, float]:
    """RFC 9110 section 12.5.3. Prefer identity when no preference is sent."""
    accepted: dict[str, float] = {}
    for value in headers.getlist("accept-encoding"):
        for item in value.lower().split(","):
            name, semicolon, weight = item.strip().partition(";")
            name = name.strip()
            if name not in ("gzip", "x-gzip", "identity", "*"):
                continue
            if name == "x-gzip":
                name = "gzip"
            match = WEIGHT.fullmatch(weight.strip())
            quality = (float(match[1]) if match else 0.0) if semicolon else 1.0
            accepted[name] = min(accepted.get(name, 1.0), quality)
    gzip = accepted.get("gzip", accepted.get("*", 0.0))
    identity = accepted.get("identity", 0.0 if accepted.get("*") == 0 else 1.0)
    return gzip, identity


class WebFiles(StaticFiles):
    """Sidecars are build artifacts only. Never compress dynamic or authenticated responses."""

    def __init__(self, directory: Path):
        super().__init__(directory=directory, html=True)
        self.compressed = frozenset(
            "assets/" + p.name.removesuffix(".gz")
            for p in (directory / "assets").glob("*.gz")
            if p.is_file() and not p.is_symlink() and p.with_suffix("").is_file()
        )

    async def get_response(self, path: str, scope: Scope) -> Response:
        name = path.replace(os.sep, "/")
        if name.endswith(".gz"):
            raise HTTPException(404)
        asset = ASSET.fullmatch(name)
        if not asset:
            # Release files can all have the same timestamp and length. A 304
            # based on those alone could keep an old shell after an upgrade.
            fresh = {
                **scope,
                "headers": [
                    (k, v)
                    for k, v in scope["headers"]
                    if k.lower() not in (b"if-none-match", b"if-modified-since")
                ],
            }
            response = await super().get_response(path, fresh)
            response.headers["Cache-Control"] = "no-store"
            return response

        headers = Headers(scope=scope)
        gzip, identity = encodings(headers)
        zipped = (
            gzip > 0
            and gzip >= identity
            and name in self.compressed
            and asset[1] != "woff2"
            and "range" not in headers
        )
        if not zipped and not identity:
            return Response(
                status_code=406, headers={"Vary": "Accept-Encoding", "Cache-Control": "no-store"}
            )
        response = await super().get_response(path + ".gz" if zipped else path, scope)
        if response.status_code in (200, 304):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            response.headers.add_vary_header("Accept-Encoding")
            if zipped:
                response.headers["Content-Encoding"] = "gzip"
                if response.status_code == 200:
                    response.headers["Content-Type"] = (
                        "text/css" if asset[1] == "css" else "text/javascript"
                    )
        return response
