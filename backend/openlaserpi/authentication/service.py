"""Opaque, revocable sessions. API credentials cannot grant administration."""

import asyncio
import hashlib
import hmac
import secrets
import time
from collections import OrderedDict, deque
from dataclasses import dataclass, replace
from ipaddress import ip_address, ip_network
from typing import Annotated, Literal

from fastapi import Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool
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


class SignIn(Login):
    password: str = Field(default="", max_length=256, repr=False)
    nameOnly: StrictBool = False
    pairing: StrictBool = False


class Registration(Login):
    password: str = Field(default="", max_length=256, repr=False)
    passwordless: StrictBool = False
    nameOnly: StrictBool = False


class Reauthenticate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(max_length=256, repr=False)


class ChangePassword(Reauthenticate):
    replacement: str = Field(default="", max_length=256, repr=False)
    passwordless: StrictBool = False
    nameOnly: StrictBool = False


class AssignRole(Reauthenticate):
    role: Role


class Preferences(Model):
    language: Language
    theme: Theme


class NewToken(Model):
    name: str = Field(min_length=1, max_length=50)
    scope: Literal["read", "operate"] = "read"
    days: int = Field(ge=1, le=90, default=30)


class NewUser(Registration):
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
    passwordless: bool = False
    name_only: bool = False
    local_session: bool = False

    def public(self) -> dict[str, str | bool]:
        return {"nameOnly": True} | self._fields() if self.name_only else self._fields()

    def _fields(self) -> dict[str, str | bool]:
        return {
            k: getattr(self, k)
            for k in ("id", "name", "role", "language", "theme", "scope", "passwordless")
        }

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
    return hmac.compare_digest(stored.removesuffix(":device"), actual)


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


@dataclass
class Pairing:
    source: Principal
    fingerprint: str
    expires: float
    attempts: int = 5


_LOCAL_NETWORKS = tuple(
    ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7")
)


def direct_local(request: HTTPConnection) -> bool:
    # Only the actual peer counts. A configured proxy cannot opt in on behalf of its users.
    if (
        not request.client
        or request.app.state.service.cfg.public_origin
        or any(
            h in request.headers
            for h in (
                "forwarded",
                "x-forwarded-for",
                "x-forwarded-host",
                "x-real-ip",
                "x-forwarded-proto",
            )
        )
    ):
        return False
    host = request.client.host
    if host == "testclient":
        return request.url.hostname == "testserver"
    try:
        addr = ip_address(host)
    except ValueError:
        return False
    return addr.is_loopback or any(addr in net for net in _LOCAL_NETWORKS)


class Auth:
    def __init__(self, db: Store, cfg: Config):
        self.db = db
        self.cfg = cfg
        self.limits = Limits()
        self.hash_lock = asyncio.Lock()
        self.pairings: OrderedDict[str, Pairing] = OrderedDict()
        self.setup_key = db.root / "private" / "setup-code"
        if not self.ready() and not self.setup_key.exists():
            self.setup_key.write_text(secrets.token_urlsafe(18))
            self.setup_key.chmod(0o600)

    def ready(self) -> bool:
        return bool(self.db.one("SELECT 1 FROM users LIMIT 1"))

    async def confirm(
        self, who: Principal, password: str, *, switch_to_local: bool = False
    ) -> None:
        check(who.scope == "session", "forbidden", 403)
        if who.name_only or (switch_to_local and who.passwordless and not password):
            who.recheck(self.db)
            check(not password, "invalid")
            return
        check(password, "invalid", 422)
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
        hashed, _ = await self.enroll(user.password, False)
        return hashed

    async def enroll(
        self,
        password: str,
        passwordless: bool,
        *,
        name_only: bool = False,
        request: Request | None = None,
    ) -> tuple[str, str]:
        if name_only:
            check(not passwordless and not password, "invalid")
            check(request is not None and direct_local(request), "localSignInOnly", 403)
            # Unique marker for revocation/race checks. No reusable secret or empty password hash.
            return secrets.token_hex(16) + ":local", ""
        check(not (passwordless and password), "invalid")
        check(passwordless or password, "chooseSignIn")
        recovery = "olp-recover-" + secrets.token_urlsafe(24) if passwordless else ""
        async with self.hash_lock:
            hashed = await asyncio.to_thread(password_hash, recovery or password)
        # Keep the legacy salt prefix readable for installations rolled back to an older build.
        return hashed + (":device" if passwordless else ""), recovery

    def pair(self, who: Principal) -> str:
        check(who.scope == "session" and who.passwordless, "forbidden", 403)
        who.recheck(self.db)
        self.limits.charge("pair:" + who.id, 5)
        code = f"{secrets.randbelow(10**12):012d}"
        self.pairings[who.id] = Pairing(who, digest(code), time.monotonic() + 180)
        self.pairings.move_to_end(who.id)
        if len(self.pairings) > 64:
            self.pairings.popitem(last=False)
        self.db.audit(who.id, "pair.issue")
        return code

    def consume(self, key: str, code: str) -> bool:
        # No await between checking the issuing session and consuming the challenge.
        pending = self.pairings.get(key)
        if not pending:
            return False
        pending.attempts -= 1
        if pending.attempts == 0:
            del self.pairings[key]
        if not hmac.compare_digest(pending.fingerprint, digest(code)):
            return False
        self.pairings.pop(key, None)
        if pending.expires <= time.monotonic():
            return False
        try:
            pending.source.recheck(self.db)
        except Problem:
            return False
        return True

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

    def session(self, response: Response, key: str) -> dict[str, str | bool]:
        stored = self.db.get("SELECT password FROM users WHERE id=?", key)["password"]
        lifetime = 30 * 86400 if stored.endswith((":device", ":local")) else self.cfg.lifetime
        raw = self.issue(key, "session", "", lifetime)
        response.set_cookie(
            COOKIE,
            raw,
            httponly=True,
            samesite="strict",
            secure=self.cfg.secure,
            max_age=lifetime,
        )
        return self.authenticate(raw).public()

    def authenticate(self, raw: str | None, bearer: bool = False) -> Principal:
        if not raw or len(raw) > 100:
            raise Problem("unauthorized", 401)
        hashed = digest(raw)
        row = self.db.one(
            """SELECT u.id,u.name,u.role,u.language,u.theme,c.scope,substr(u.password,-7)=':device' AS passwordless,substr(u.password,-6)=':local' AS name_only FROM users u
           JOIN credentials c ON u.id=c.user WHERE c.hash=? AND c.expires>? AND u.disabled=0""",
            hashed,
            now(),
        )
        if row is None or (row["scope"] == "session") == bearer:
            raise Problem("unauthorized", 401)
        return Principal(
            **{
                **row,
                "passwordless": bool(row["passwordless"]),
                "name_only": bool(row["name_only"]),
            },
            key=hashed,
        )

    def principal(self, request: HTTPConnection) -> Principal:
        headers = request.headers.getlist("authorization")
        if not headers:
            who = self.authenticate(request.cookies.get(COOKIE))
        else:
            check(len(headers) == 1 and headers[0].startswith("Bearer "), "unauthorized", 401)
            who = self.authenticate(headers[0].removeprefix("Bearer "), True)
        if who.name_only:
            check(direct_local(request), "localSignInOnly", 403)
        # Cookies are shared across tabs. An old editor must not silently
        # start issuing commands or writing files as a different operator.
        # This optional precondition never grants access or chooses an account.
        expected = request.headers.getlist("x-openlaserpi-account")
        check(not expected or expected == [who.id], "unauthorized", 401)
        if who.scope == "session" and not who.name_only and direct_local(request):
            return replace(who, local_session=True)
        return who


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
