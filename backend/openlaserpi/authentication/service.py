"""Opaque, revocable sessions. API credentials cannot grant administration."""

import asyncio
import hashlib
import hmac
import secrets
import time
from collections import OrderedDict, deque
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.requests import HTTPConnection

from openlaserpi.configuration.profiles import Language, Role, Theme
from openlaserpi.core import Config, Model, Problem, check, digest, uid
from openlaserpi.database.store import Store, now

COOKIE = "olp_session"


class Login(BaseModel):
    # Passwords are never stripped or normalized.
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=48, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(min_length=1, max_length=256, repr=False)


class Reauthenticate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=256, repr=False)


class ChangePassword(Reauthenticate):
    replacement: str = Field(min_length=1, max_length=256, repr=False)


class AssignRole(Reauthenticate):
    role: Role


class Preferences(Model):
    language: Language
    theme: Theme


class NewToken(Model):
    name: str = Field(min_length=1, max_length=50)
    scope: Literal["read", "operate"] = "read"
    days: int = Field(ge=1, le=90, default=30)


class NewUser(Login):
    role: Role
    language: Language = "en"


@dataclass(frozen=True)
class Principal:
    id: str
    name: str
    role: str
    language: str
    theme: str
    scope: str
    key: str

    def public(self) -> dict[str, str]:
        return {k: getattr(self, k) for k in ("id", "name", "role", "language", "theme", "scope")}

    def recheck(self, db: Store) -> int:
        """Revalidate a credential and return its actual expiry on the server."""
        row = db.one(
            """SELECT c.expires FROM credentials c JOIN users u ON c.user=u.id
                 WHERE c.hash=? AND c.user=? AND c.expires>? AND c.scope=?
                 AND u.role=? AND u.disabled=0""",
            self.key,
            self.id,
            now(),
            self.scope,
            self.role,
        )
        if row is None:
            raise Problem("unauthorized", 401)
        return int(row["expires"])

    def allow(self, permission: str) -> None:
        if permission == "read":
            return
        if (
            permission == "operate"
            and self.role in ("operator", "admin")
            and self.scope in ("session", "operate")
        ):
            return
        check(self.role == "admin" and self.scope == "session", "forbidden", 403)


def password_hash(password: str, salt: bytes | None = None) -> str:
    rand = salt or secrets.token_bytes(16)
    raw = hashlib.scrypt(
        password.encode(), salt=rand, n=2**15, r=8, p=3, dklen=32, maxmem=48 * 1024**2
    )
    return rand.hex() + ":" + raw.hex()


def verify(password: str, stored: str) -> bool:
    actual = password_hash(password, bytes.fromhex(stored.split(":")[0]) if stored else None)
    return hmac.compare_digest(stored, actual)


class Limits:
    def __init__(self):
        self.buckets: OrderedDict[str, deque[float]] = OrderedDict()

    def charge(self, key: str, limit: int, period: int = 60) -> None:
        stamp = time.monotonic()
        bucket = self.buckets.setdefault(key, deque())
        self.buckets.move_to_end(key)
        if len(self.buckets) > 1024:
            self.buckets.popitem(last=False)
        while bucket and stamp - bucket[0] > period:
            bucket.popleft()
        check(len(bucket) < limit, "rate", 429)
        bucket.append(stamp)


class Auth:
    def __init__(self, db: Store, cfg: Config):
        self.db = db
        self.cfg = cfg
        self.limits = Limits()
        self.hash_lock = asyncio.Lock()
        self.setup_key = db.root / "private" / "setup-code"
        if not self.ready() and not self.setup_key.exists():
            self.setup_key.write_text(secrets.token_urlsafe(18))
            self.setup_key.chmod(0o600)

    def ready(self) -> bool:
        return bool(self.db.one("SELECT 1 FROM users LIMIT 1"))

    async def confirm(self, who: Principal, password: str) -> None:
        check(who.scope == "session", "forbidden", 403)
        self.limits.charge("confirm:" + who.id, 6)
        async with self.hash_lock:
            who.recheck(self.db)
            stored = self.db.get("SELECT password FROM users WHERE id=?", who.id)["password"]
            valid = await asyncio.to_thread(verify, password, stored)
            who.recheck(self.db)
        if not valid:
            self.db.audit(who.id, "confirm", "", "denied")
            raise Problem("badLogin", 403)

    async def hash_new(self, user: Login) -> str:
        check(len(user.password.strip()) >= 12, "passwordShort")
        async with self.hash_lock:
            return await asyncio.to_thread(password_hash, user.password)

    def add(self, user: Login, hashed: str, role: str, language: str, theme: str = "system") -> str:
        key = uid()
        self.db.execute(
            "INSERT INTO users VALUES (?,?,?,?,?,?,0)",
            key,
            user.name,
            hashed,
            role,
            language,
            theme,
        )
        return key

    def issue(self, key: str, scope: str, name: str, life: int) -> str:
        raw = "olp_" + secrets.token_urlsafe(32)
        self.db.execute("DELETE FROM credentials WHERE expires<=?", now())
        count = self.db.get(
            "SELECT count(*) n FROM credentials WHERE user=? AND scope=?", key, scope
        )
        check(count["n"] < 50, "limit", 429)
        self.db.execute(
            "INSERT INTO credentials VALUES(?,?,?,?,?,?)",
            digest(raw),
            key,
            scope,
            name,
            now() + life,
            now(),
        )
        return raw

    def session(self, response: Response, key: str) -> dict[str, str]:
        raw = self.issue(key, "session", "", self.cfg.lifetime)
        response.set_cookie(
            COOKIE,
            raw,
            httponly=True,
            samesite="strict",
            secure=self.cfg.secure,
            max_age=self.cfg.lifetime,
        )
        return self.authenticate(raw).public()

    def authenticate(self, raw: str | None, bearer: bool = False) -> Principal:
        if not raw or len(raw) > 100:
            raise Problem("unauthorized", 401)
        hashed = digest(raw)
        row = self.db.one(
            """SELECT u.id,u.name,u.role,u.language,u.theme,c.scope FROM users u
           JOIN credentials c ON u.id=c.user WHERE c.hash=? AND c.expires>? AND u.disabled=0""",
            hashed,
            now(),
        )
        if row is None or (row["scope"] == "session") == bearer:
            raise Problem("unauthorized", 401)
        return Principal(**row, key=hashed)

    def principal(self, request: HTTPConnection) -> Principal:
        headers = request.headers.getlist("authorization")
        if not headers:
            return self.authenticate(request.cookies.get(COOKIE))
        check(len(headers) == 1 and headers[0].startswith("Bearer "), "unauthorized", 401)
        return self.authenticate(headers[0].removeprefix("Bearer "), True)


def require(permission: str):
    async def authorize(request: Request) -> Principal:
        auth: Auth = request.app.state.service.auth
        who = auth.principal(request)
        who.allow(permission)
        return who

    return authorize


Reader = Annotated[Principal, Depends(require("read"))]
Operator = Annotated[Principal, Depends(require("operate"))]
Administrator = Annotated[Principal, Depends(require("admin"))]
