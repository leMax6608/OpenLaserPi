"""Common service settings and public, language-independent failure codes."""

import hashlib
import json
import os
import secrets
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict

PACKAGE = Path(__file__).resolve().parent
ROOT = PACKAGE.parents[1]
PROFILES = PACKAGE / "profiles" if (PACKAGE / "profiles").exists() else ROOT / "profiles"
MIGRATIONS = (
    PACKAGE / "migrations" if (PACKAGE / "migrations").exists() else PACKAGE.parent / "migrations"
)


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class Problem(Exception):
    def __init__(self, code: str, status: int = 400, **context: Any):
        super().__init__(code)
        self.code, self.status, self.context = code, status, context


def check(ok: object, code: str, status: int = 400, **context: Any) -> None:
    if not ok:
        raise Problem(code, status, **context)


def uid() -> str:
    return secrets.token_hex(16)


def compact_json(data: Any) -> str:
    """One deterministic representation for project snapshots and review digests."""
    return json.dumps(data, allow_nan=False, separators=(",", ":"), ensure_ascii=True)


def search_key(text: str) -> str:
    """Compare equivalent Unicode spellings without renaming stored files."""
    return unicodedata.normalize("NFC", text.casefold())


def digest(value: bytes | str) -> str:
    return hashlib.sha256(value.encode() if isinstance(value, str) else value).hexdigest()


@dataclass(frozen=True)
class Config:
    root: Path
    web: Path
    secure: bool = False
    public_origin: str = ""
    max_file: int = 8 * 1024**2
    quota: int = 512 * 1024**2
    lifetime: int = 8 * 3600
    simulation_rate: float = 2.0
    serial_enabled: bool = False
    serial_control: bool = False
    maintenance: Path | None = None
    lan_cidr: str = ""
    host: str = "127.0.0.1"
    port: int = 8787

    @classmethod
    def from_env(cls) -> "Config":
        return cls(
            root=Path(os.getenv("OLP_DATA") or Path.home() / ".local/share/openlaserpi").resolve(),
            web=Path(os.getenv("OLP_WEB", str(ROOT / "frontend/dist"))).resolve(),
            secure=os.getenv("OLP_SECURE") == "1",
            public_origin=os.getenv("OLP_ORIGIN", "").rstrip("/"),
            max_file=min(32, max(1, int(os.getenv("OLP_MAX_FILE_MB", "8")))) * 1024**2,
            quota=max(32, int(os.getenv("OLP_STORAGE_MB", "512"))) * 1024**2,
            host=os.getenv("OLP_HOST", "127.0.0.1"),
            port=int(os.getenv("OLP_PORT", "8787")),
            lan_cidr=os.getenv("OLP_LAN_CIDR", "").strip(),
            maintenance=Path(os.environ["OLP_MAINTENANCE"])
            if os.getenv("OLP_MAINTENANCE")
            else None,
            serial_enabled=os.getenv("OLP_SERIAL_DIAGNOSTICS") == "1",
            serial_control=os.getenv("OLP_SERIAL_CONTROL") == "1",
        )
