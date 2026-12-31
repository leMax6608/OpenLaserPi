import asyncio
import secrets
import time
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import Field, StrictBool

from openlaserpi.authentication.service import (
    COOKIE,
    Administrator,
    AssignRole,
    Auth,
    ChangePassword,
    Login,
    NewToken,
    NewUser,
    Preferences,
    Reader,
    Registration,
    SignIn,
    direct_local,
    verify,
)
from openlaserpi.configuration.profiles import Language, Profile, Theme
from openlaserpi.configuration.simulations import label_hints
from openlaserpi.core import Model, Problem, check, digest, uid
from openlaserpi.database.store import now

router = APIRouter(prefix="/api", tags=["accounts"])


class EditUser(Login):
    password: str = Field(max_length=256, repr=False)
    replacement: str | None = Field(default=None, min_length=1, max_length=256, repr=False)


class Dashboard(Model):
    compactBed: StrictBool = False
    recent: StrictBool = True
    health: StrictBool = True
    camera: StrictBool = True
    tools: StrictBool = True


class Setup(Registration):
    language: Language
    theme: Theme = "system"
    mode: Literal["simulation", "diagnostics"]
    profile: str = Field(max_length=64)
    custom: Profile | None = None
    safety: StrictBool
    code: str = Field(default="", max_length=80, repr=False)


def remote(request: Request) -> bool:
    return (
        bool(request.app.state.service.cfg.public_origin)
        or not request.client
        or request.client.host not in ("127.0.0.1", "::1", "testclient")
        or request.url.hostname not in ("127.0.0.1", "localhost", "::1", "testserver")
    )


def attempt(request: Request) -> Auth:
    auth: Auth = request.app.state.service.auth
    auth.limits.charge("login:" + (request.client.host if request.client else "?"), 10)
    return auth


@router.get("/setup")
async def first_run(request: Request):
    svc = request.app.state.service
    if svc.auth.ready():
        return {"ready": True}
    return {
        "ready": False,
        "codeRequired": remote(request),
        "profiles": svc.profiles(),
        "labelHints": label_hints(),
        "diagnostics": svc.cfg.serial_enabled,
    }


@router.post("/setup")
async def setup(data: Setup, request: Request, response: Response):
    svc = request.app.state.service
    auth = attempt(request)
    started = time.perf_counter()
    check(not auth.ready(), "configured", 409)
    if remote(request):
        check(
            secrets.compare_digest(auth.setup_key.read_bytes(), data.code.encode()), "pairing", 403
        )
    check(data.safety, "safety")
    profile = data.custom or Profile.model_validate(
        auth.db.record("profiles", data.profile)["data"]
    )
    check(profile.simulated == (data.mode == "simulation"), "profileMismatch")
    hashed, recovery = await auth.enroll(
        data.password, data.passwordless, name_only=data.nameOnly, request=request
    )
    enrolled = time.perf_counter()
    with auth.db.atomic():
        check(not auth.ready(), "configured", 409)
        key = auth.add(data, hashed, "admin", data.language, data.theme)
        pid = data.profile
        if data.custom:
            pid = uid()
            auth.db.save("profiles", pid, profile.name, profile.model_dump(), key)
        auth.db.set("profile", pid)
        auth.db.audit(key, "setup", pid)
        if data.nameOnly:
            auth.db.audit(key, "login.nameOnly")
        result = auth.session(response, key)
    auth.setup_key.unlink(missing_ok=True)
    svc.machine.select(pid)
    response.headers["Server-Timing"] = (
        f"setup-account;dur={(enrolled - started) * 1000:.1f}, "
        f"setup-save;dur={(time.perf_counter() - enrolled) * 1000:.1f}"
    )
    return {**result, **({"recoveryKey": recovery} if recovery else {})}


@router.post("/login")
async def login(data: SignIn, request: Request, response: Response):
    auth = attempt(request)
    account = auth.db.one("SELECT id,password FROM users WHERE name=? AND disabled=0", data.name)
    check(
        bool(data.password) != data.nameOnly and not (data.nameOnly and data.pairing),
        "invalid",
        422,
    )
    if data.nameOnly:
        check(direct_local(request), "localSignInOnly", 403)
        valid = bool(account and account["password"].endswith(":local"))
    elif data.pairing:
        valid = bool(
            account
            and account["password"].endswith(":device")
            and auth.consume(account["id"], data.password)
        )
    else:
        async with auth.hash_lock:
            valid = await asyncio.to_thread(
                verify, data.password, account["password"] if account else ""
            )
    if (
        not valid
        or not account
        or not auth.db.one(
            "SELECT 1 FROM users WHERE id=? AND password=? AND disabled=0",
            account["id"],
            account["password"],
        )
    ):
        auth.db.audit("anonymous", "login", "", "denied")
        raise Problem("badLogin", 401)
    previous = request.cookies.get(COOKIE)
    if previous:
        auth.db.execute(
            "DELETE FROM credentials WHERE hash=? AND scope='session'", digest(previous)
        )
    auth.db.audit(account["id"], "login")
    return auth.session(response, account["id"])


@router.get("/me")
async def me(who: Reader):
    return who.public()


@router.post("/logout")
async def logout(who: Reader, request: Request, response: Response):
    request.app.state.service.db.execute("DELETE FROM credentials WHERE hash=?", who.key)
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.put("/me")
async def preferences(data: Preferences, who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    request.app.state.service.db.execute(
        "UPDATE users SET language=?,theme=? WHERE id=?", data.language, data.theme, who.id
    )
    return {**who.public(), **data.model_dump()}


@router.get("/me/dashboard")
async def dashboard(who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    return Dashboard.model_validate(request.app.state.service.db.setting("dashboard/" + who.id, {}))


@router.get("/me/overview")
async def overview(who: Reader, request: Request):
    """Keep waiting work independent of the optional recent history panel."""
    check(who.scope == "session", "forbidden", 403)
    svc = request.app.state.service
    db = svc.db
    return {
        "queued": db.get("SELECT count(*) n FROM jobs WHERE state='queued'")["n"],
        "first": db.one(
            "SELECT id,name,hash,state FROM jobs WHERE state='queued' ORDER BY created,rowid LIMIT 1"
        ),
        "quota": svc.cfg.quota,
        "used": sum(db.usage().values()),
    }


@router.get("/me/recent")
async def recent(who: Reader, request: Request):
    """One bounded overview read. Skip geometry, file contents and history aggregates."""
    check(who.scope == "session", "forbidden", 403)
    db = request.app.state.service.db
    return {
        "projects": db.all(
            "SELECT id,name,updated FROM records WHERE kind='projects' "
            "ORDER BY updated DESC,rowid DESC LIMIT 3"
        ),
        "files": db.all(
            "SELECT id,name,kind,created,size FROM files ORDER BY created DESC,rowid DESC LIMIT 4"
        ),
        "jobs": db.all(
            "SELECT id,name,state,created,hash FROM jobs ORDER BY created DESC,rowid DESC LIMIT 4"
        ),
    }


@router.put("/me/dashboard")
async def dashboard_preferences(data: Dashboard, who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    request.app.state.service.db.set("dashboard/" + who.id, data.model_dump())
    return data


@router.post("/me/pair")
async def pair_browser(who: Reader, request: Request):
    auth: Auth = request.app.state.service.auth
    return {"code": auth.pair(who), "seconds": 180}


@router.post("/me/password")
async def change_password(data: ChangePassword, who: Reader, request: Request, response: Response):
    auth: Auth = request.app.state.service.auth
    await auth.confirm(who, data.password, switch_to_local=data.nameOnly)
    hashed, recovery = await auth.enroll(
        data.replacement, data.passwordless, name_only=data.nameOnly, request=request
    )
    with auth.db.atomic():
        who.recheck(auth.db)
        auth.db.execute("UPDATE users SET password=? WHERE id=?", hashed, who.id)
        auth.db.execute("DELETE FROM credentials WHERE user=?", who.id)
        auth.db.audit(who.id, "password.change")
        if data.nameOnly:
            auth.db.audit(who.id, "login.nameOnly")
            return auth.session(response, who.id)
        if recovery:
            return {**auth.session(response, who.id), "recoveryKey": recovery}
    response.delete_cookie(COOKIE, secure=auth.cfg.secure, httponly=True, samesite="strict")
    return {"ok": True}


@router.get("/me/sessions")
async def list_sessions(who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    return request.app.state.service.db.all(
        """SELECT created,expires,hash=? AS current FROM credentials
           WHERE user=? AND scope='session' AND expires>? ORDER BY current DESC, created DESC""",
        who.key,
        who.id,
        now(),
    )


@router.delete("/me/sessions")
async def revoke_sessions(who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    db = request.app.state.service.db
    revoked = db.execute(
        "DELETE FROM credentials WHERE user=? AND scope='session' AND hash<>?", who.id, who.key
    ).rowcount
    request.app.state.service.auth.pairings.pop(who.id, None)
    db.audit(who.id, "session.revokeOthers")
    return {"revoked": revoked}


@router.get("/users")
async def users(who: Administrator, request: Request):
    rows = request.app.state.service.db.all(
        "SELECT id,name,language,role,disabled,substr(password,-6)=':local' AS nameOnly FROM users ORDER BY name"
    )
    return [{**row, "nameOnly": bool(row["nameOnly"])} for row in rows]


@router.post("/users")
async def new_user(data: NewUser, who: Administrator, request: Request):
    auth: Auth = request.app.state.service.auth
    hashed, recovery = await auth.enroll(
        data.password, data.passwordless, name_only=data.nameOnly, request=request
    )
    who.recheck(auth.db)
    key = auth.add(data, hashed, data.role, data.language)
    auth.db.audit(who.id, "user.create", key)
    if data.nameOnly:
        auth.db.audit(who.id, "login.nameOnly", key)
    return {"id": key, **({"recoveryKey": recovery} if recovery else {})}


@router.put("/users/{key}/access")
async def edit_user(key: str, data: EditUser, who: Reader, request: Request):
    auth: Auth = request.app.state.service.auth
    check(key == who.id or who.role == "admin", "forbidden", 403)
    check(key != who.id or data.replacement is None, "selfLock", 409)
    await auth.confirm(who, data.password)
    hashed = (await auth.enroll(data.replacement, False))[0] if data.replacement else None
    with auth.db.atomic():
        who.recheck(auth.db)
        check(
            auth.db.execute("UPDATE users SET name=? WHERE id=?", data.name, key).rowcount,
            "notFound",
            404,
        )
        if hashed:
            auth.db.execute("UPDATE users SET password=? WHERE id=?", hashed, key)
            auth.db.execute("DELETE FROM credentials WHERE user=?", key)
            auth.db.audit(who.id, "user.password.reset", key)
        auth.db.audit(who.id, "user.rename", key)
    return {"ok": True}


@router.put("/users/{key}")
async def disable_user(key: str, disabled: bool, who: Administrator, request: Request):
    db = request.app.state.service.db
    check(key != who.id, "selfLock")
    check(
        db.execute("UPDATE users SET disabled=? WHERE id=?", disabled, key).rowcount,
        "notFound",
        404,
    )
    db.execute("DELETE FROM credentials WHERE user=?", key)
    db.audit(who.id, "user.disable" if disabled else "user.enable", key)
    return {"ok": True}


@router.put("/users/{key}/role")
async def change_role(key: str, data: AssignRole, who: Administrator, request: Request):
    auth: Auth = request.app.state.service.auth
    check(who.id != key, "selfRole", 403)
    await auth.confirm(who, data.password)
    with auth.db.atomic():
        check(
            auth.db.execute("UPDATE users SET role=? WHERE id=?", data.role, key).rowcount,
            "notFound",
            404,
        )
        auth.db.execute("DELETE FROM credentials WHERE user=?", key)
        auth.db.audit(who.id, "user.role." + data.role, key)
    return {"ok": True}


@router.get("/tokens")
async def tokens(request: Request, who: Reader):
    check(who.scope == "session", "forbidden", 403)
    return request.app.state.service.db.all(
        "SELECT substr(hash,1,16) id,name,scope,expires,created FROM credentials WHERE user=? AND scope!='session' AND expires>?",
        who.id,
        now(),
    )


@router.post("/tokens")
async def issue_token(data: NewToken, who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    who.allow(data.scope)
    auth: Auth = request.app.state.service.auth
    auth.db.audit(who.id, "token.issue", data.scope)
    return {"token": auth.issue(who.id, data.scope, data.name, data.days * 86400)}


@router.delete("/tokens/{key}")
async def revoke_token(key: str, who: Reader, request: Request):
    check(who.scope == "session", "forbidden", 403)
    db = request.app.state.service.db
    check(
        db.execute(
            "DELETE FROM credentials WHERE user=? AND substr(hash,1,16)=? AND scope!='session'",
            who.id,
            key,
        ).rowcount,
        "notFound",
        404,
    )
    db.audit(who.id, "token.revoke")
    return {"ok": True}
