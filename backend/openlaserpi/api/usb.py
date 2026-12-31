"""High-level USB intents. The HTTP process can neither mint a local edge nor send text."""

import asyncio
import time
from dataclasses import replace
from typing import Any, Literal

from fastapi import APIRouter, Request
from pydantic import Field, StrictBool, StrictInt, ValidationError

from openlaserpi.authentication.service import Administrator, Operator
from openlaserpi.configuration.profiles import Baud
from openlaserpi.configuration.simulations import source
from openlaserpi.controllers import esp32
from openlaserpi.controllers.qualification import (
    REQUIRED,
    SettingProblem,
    installation_ranges,
    validate_limits,
)
from openlaserpi.core import Model, Problem, check, uid
from openlaserpi.database.store import now
from openlaserpi.machine.travel import TravelTarget
from openlaserpi.safety import commission, enrollment, local_key
from openlaserpi.safety.policy import State
from openlaserpi.service import Service
from openlaserpi.transport.readback import status_reply
from openlaserpi.transport.serial import ports

router = APIRouter(prefix="/api/machine/usb", tags=["supervised USB"])


class Stamp(Model):
    instance: str = Field(max_length=32)
    epoch: StrictInt = Field(ge=0)

    def verify(self, svc: Service, *, closing: bool = False) -> None:
        check(not svc.maintenance or closing, "maintenance", 503)
        check(
            svc.instance == self.instance and svc.machine.epoch == self.epoch, "changedState", 409
        )
        check(not svc.machine.profile.simulated, "physicalLocked", 403)


class PrepareMonitor(Stamp):
    panel: StrictBool = False


class Isolated(Stamp):
    present: StrictBool
    isolated: StrictBool


class OpenLink(Isolated):
    installation: commission.Fingerprint | None = None


class OpenMonitor(Isolated):
    ticket: str = Field(min_length=32, max_length=32, repr=False)


class Survey(Isolated):
    statusOnly: StrictBool = False
    ticket: str = Field(min_length=32, max_length=32, repr=False)
    baud: Baud


class Enrollment(Isolated):
    ticket: str = Field(max_length=32, repr=False)
    measured: StrictBool = False
    minX: commission.Coordinate
    minY: commission.Coordinate
    localKey: commission.Fingerprint | None = None
    panel: StrictBool = False
    pins: commission.Pins | None = None
    stage: Literal["motion", "laser"]
    reviewed: StrictBool


class Promotion(Isolated):
    """Reference a tested motion setup without accepting replacement hardware values."""

    ticket: str = Field(max_length=32, repr=False)
    stage: Literal["laser"]
    reviewed: StrictBool
    motion: commission.Fingerprint


class Plan(Stamp):
    action: Literal[
        "home", "origin", "jog", "return", "air", "start", "frame", "resume", "moveTo", "dryFrame"
    ]
    target: TravelTarget | None = None
    axis: Literal["X", "Y"] = "X"
    speed: float = Field(default=600, ge=1)
    delta: float = Field(default=0, ge=-100, le=100)
    enabled: StrictBool = False
    job: str = Field(default="", max_length=32)
    approval: str = Field(default="", max_length=100, repr=False)


class Execute(Stamp):
    token: str = Field(min_length=32, max_length=32, repr=False)
    present: StrictBool
    protections: StrictBool


@router.post("/open")
async def open_link(data: OpenLink, who: Operator, request: Request):
    svc: Service = request.app.state.service
    data.verify(svc)
    check(data.isolated and data.present, "isolateFirst", 409)
    svc.auth.limits.charge("serial:" + who.id, 6)
    svc.machine.usb.open(who, data.installation)
    return svc.snapshot(who)


@router.post("/close")
async def close_link(data: Stamp, who: Operator, request: Request):
    svc: Service = request.app.state.service
    data.verify(svc, closing=True)
    svc.machine.usb.close(who)
    return svc.snapshot(who)


@router.post("/recover")
async def recover(data: Isolated, who: Administrator, request: Request):
    svc: Service = request.app.state.service
    data.verify(svc, closing=True)
    check(data.isolated and data.present, "isolateFirst", 409)
    svc.machine.usb.recover(who)
    return svc.snapshot(who)


@router.post("/plan")
async def plan(data: Plan, who: Operator, request: Request):
    svc: Service = request.app.state.service
    data.verify(svc)
    emitting = False
    summary = None
    if data.action in ("start", "frame"):
        approval = svc.jobs.reviewed(data.job, data.approval, who)
        emitting = approval.emitting and data.action == "start"
        # Show the exact checked program at local confirmation. A frame follows
        # only the bounds, with the output disabled and its own travel timing.
        program = approval.program
        if not program:
            raise Problem("integrity", 409)
        row = svc.jobs.job(data.job)
        program.require(approval.ctx, row["hash"], row["total"], approval.emitting)
        summary = {
            "id": data.job,
            "name": row["name"],
            "material": row["metadata"].get("material", ""),
            "hash": program.checksum,
            "frameBounds": program.frame,
            "maxPower": program.peak_pwm if data.action == "start" else 0,
            "ceiling": program.context.power,
            "seconds": program.seconds if data.action == "start" else None,
        }
    else:
        check(not data.job and not data.approval, "invalid")
    review = svc.machine.usb.plan(
        who,
        emitting=emitting,
        target=data.target,
        **data.model_dump(exclude={"epoch", "instance", "target"}),
    )
    return {
        "token": review.token,
        "emitting": review.emitting,
        "action": review.action,
        "requestId": review.reference,
        **({"jobSummary": summary} if summary is not None else {}),
    }


@router.delete("/plan")
async def cancel_plan(who: Operator, request: Request, reference: str = ""):
    svc: Service = request.app.state.service
    link = svc.machine.usb
    if link.review and link.review.credential == who.key and link.review.reference == reference:
        link.clear()
    return {"ok": True}


@router.post("/execute")
async def execute(data: Execute, who: Operator, request: Request):
    svc: Service = request.app.state.service
    data.verify(svc)
    check(data.present and data.protections, "safety")
    svc.machine.usb.execute(who, data.token)
    return svc.snapshot(who)


@router.get("/trace")
async def trace(instance: str, epoch: int, who: Operator, request: Request):
    """Read only the in-memory ring for this open or failed connection."""
    svc: Service = request.app.state.service
    svc.auth.limits.charge("usb-trace:" + who.id, 60)
    check(len(instance) == 32 and 0 <= epoch <= 2**63 - 1, "invalid")
    Stamp(instance=instance, epoch=epoch).verify(svc)
    return svc.machine.usb.exchanges(who)


@router.get("/evidence")
async def evidence(instance: str, epoch: int, who: Administrator, request: Request):
    """Return a filtered copy of a completed check. A read never polls the controller."""
    svc: Service = request.app.state.service
    svc.auth.limits.charge("usb-evidence:" + who.id, 60)
    check(len(instance) == 32 and 0 <= epoch <= 2**63 - 1, "invalid")
    Stamp(instance=instance, epoch=epoch).verify(svc)
    current = svc.machine.usb.evidence()
    resolution = current.resolution
    return {
        "captured": current.captured,
        "firmware": current.firmware,
        "settings": {key: value for key, value in current.settings if key in REQUIRED},
        "named": {key: value for key, value in current.named if key in esp32.CHANNELS},
        "origin": current.origin,
        "minX": resolution.min_x,
        "minY": resolution.min_y,
        "feed": resolution.feed,
    }


@router.get("/installation")
async def installation(instance: str, epoch: int, who: Administrator, request: Request):
    """Observe a local installation without enumerating devices or opening a port."""
    svc: Service = request.app.state.service
    check(who.scope == "session", "usbSession", 403)
    check(svc.cfg.serial_control, "physicalLocked", 403)
    svc.auth.limits.charge("usb-installed:" + who.id, 45)
    check(len(instance) == 32 and 0 <= epoch <= 2**63 - 1, "invalid")
    stamp = Stamp(instance=instance, epoch=epoch)
    stamp.verify(svc)
    m = svc.machine
    check(not m.busy and m.state == State.DISCONNECTED, "unsafeState", 409)
    try:
        record = await asyncio.to_thread(commission.installed)
        record.bind(m.key, m.revision, m.profile)
        receipt = record.receipt()
    except (OSError, Problem):
        receipt = None
    who.recheck(svc.db)
    stamp.verify(svc)
    check(not m.busy and m.state == State.DISCONNECTED, "unsafeState", 409)
    return {"installation": receipt}


def panel_issue(local_session: bool, homing: bool, limits: bool) -> str | None:
    if not local_session:
        return "usbPanelLocal"
    if not homing or not limits:
        return "usbPanelHoming"
    return None


@router.get("/configuration")
async def configuration(who: Operator, request: Request):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("usb-config:" + who.id, 45)
    m = svc.machine
    check(who.scope == "session", "usbSession", 403)
    selected = (m.epoch, m.key, m.revision)
    admin = who.role == "admin"
    keys = []
    stage = None
    issue = None
    tested = False
    receipt = None
    motion = None
    method = None
    generation = None
    alternatives = None
    port_state: commission.PortState | None = None
    if svc.cfg.serial_control and m.profile.protocol == "grbl":
        try:
            # A saved port can be absent even before commissioning. Enumerate
            # without a ticket so hotplug never grants permission to open it.
            found = await asyncio.to_thread(ports) if m.profile.port else []
            port_state, _ = commission.inspect_port(m.profile.port, found)
            if admin:
                if m.profile.port:
                    generation = m.diagnostics.inventory(found)
                if port_state == "missing" and m.key not in svc.builtins:
                    alternatives = {
                        "found": len(found),
                        "ports": commission.replacement_ports(found),
                    }
                keys = await asyncio.to_thread(enrollment.available_keys)
            current = commission.installed()
            current.bind(m.key, m.revision, m.profile)
            current.device(m.profile, found)
            method = current.method
            if current.panel:
                check(who.local_session, "usbPanelLocal", 403)
            if current.localKey:
                await asyncio.to_thread(local_key.check_access, current.localKey)
            tested = svc.db.setting("usbMotion") == current.binding()
            check(current.stage == "motion" or tested, "motionReview", 409)
            stage = current.stage
            receipt = current.receipt()
            if admin and stage == "motion" and tested:
                motion = {
                    "minX": current.minX,
                    "minY": current.minY,
                    "key": current.localKey,
                    "pins": current.pins,
                }
        except Problem as exc:
            issue = exc.code
        except OSError:
            issue = "linkLost"
    who.recheck(svc.db)
    check(selected == (m.epoch, m.key, m.revision), "changedState", 409)
    caps = m.profile.capabilities
    reason = panel_issue(who.local_session, caps.homing, caps.limits)
    if issue == "legacyPanel":
        reason = issue
    return {
        "stage": stage,
        "portState": port_state,
        "alternatives": alternatives,
        "generation": generation,
        "installation": receipt,
        "motion": motion,
        "issue": issue,
        "tested": tested,
        "method": method,
        "panelAvailable": admin and reason is None,
        "panelIssue": reason if admin else None,
        "custom": m.key not in svc.builtins,
        "keys": keys,
        "profileId": m.key,
        "epoch": m.epoch,
        "instance": svc.instance,
    }


@router.post("/enroll")
async def enroll(data: Enrollment | Promotion, who: Administrator, request: Request):
    """Issue a review fingerprint only. No user in the web app can install this file."""
    svc: Service = request.app.state.service
    data.verify(svc)
    m = svc.machine
    check(
        svc.cfg.serial_enabled
        and svc.cfg.serial_control
        and m.key not in svc.builtins
        and m.profile.protocol == "grbl",
        "physicalLocked",
        403,
    )
    check(data.isolated and data.present and data.reviewed, "isolateFirst", 409)
    survey_ready(svc, data)
    check(
        not isinstance(data, Enrollment) or not data.measured or data.stage == "motion",
        "motionReview",
        409,
    )
    svc.auth.limits.charge("serial:" + who.id, 6)
    review_id = uid()
    if isinstance(data, Enrollment) and data.panel:
        caps = m.profile.capabilities
        reason = panel_issue(who.local_session, caps.homing, caps.limits)
        if reason:
            raise Problem(reason, 403)
        check(not data.pins and not data.localKey and data.stage == "motion", "invalid")
    if data.stage == "laser":
        active = commission.installed()
        review_id = active.reviewId
        if active.panel:
            check(isinstance(data, Promotion) and who.local_session, "usbPanelLocal", 403)
        active.bind(m.key, m.revision, m.profile)
        check(
            active.stage == "motion" and svc.db.setting("usbMotion") == active.binding(),
            "motionReview",
            409,
        )
        if isinstance(data, Promotion):
            check(data.motion == active.receipt(), "changedState", 409)
            data = Enrollment(
                **data.model_dump(exclude={"motion"}),
                minX=active.minX,
                minY=active.minY,
                panel=active.panel,
                localKey=active.localKey,
                pins=active.pins,
            )
        else:
            # Older clients submit these values explicitly. Reject a mismatch
            # before reading the machine, in addition to the complete binding check.
            check(
                (data.minX, data.minY, data.localKey, data.pins)
                == (active.minX, active.minY, active.localKey, active.pins),
                "motionReview",
                409,
            )
    assert isinstance(data, Enrollment)
    if data.localKey:
        keys = await asyncio.to_thread(enrollment.available_keys)
        check(any(k["id"] == data.localKey for k in keys), "keyUnavailable", 409)
    who.recheck(svc.db)
    survey_ready(svc, data)
    try:
        # Fail before accessing the device on a malformed/incomplete local profile.
        review = commission.Installation(
            version=1,
            stage=data.stage,
            profileId=m.key,
            reviewId=review_id,
            revision=m.revision,
            profileDigest=commission.identity(m.profile),
            reference="home" if m.profile.capabilities.homing else "fixture",
            localKey=data.localKey,
            panel=data.panel,
            pins=data.pins,
            minX=data.minX,
            minY=data.minY,
            settingsDigest="0" * 64,
            usbDigest="0" * 64,
        )
        review.bind(m.key, m.revision, m.profile)
    except ValidationError as exc:
        raise Problem("commissionProfile", 409) from exc
    if data.measured:
        devices = await asyncio.to_thread(ports)
        who.recheck(svc.db)
        survey_ready(svc, data)
        m.diagnostics.inventory(devices)
        saved = m.diagnostics.consume(data.ticket, who.key, m.epoch, survey=False, measured=True)
        check(
            commission.unique_device(m.profile.port, devices) == saved.device, "serialReview", 409
        )
        assert saved.measured is not None
        evidence = enrollment.measured_values(saved.measured, commission.usb(saved.device))
        svc.db.audit(who.id, "usb.measure.reuse", m.key)
    else:
        svc.db.audit(who.id, "usb.measure", m.key)
        task = m.diagnostics.begin(data.ticket, who.key, m.epoch, m.profile, qualify=True)
        evidence = await asyncio.shield(task)
    who.recheck(svc.db)
    survey_ready(svc, data)
    check(evidence["firmware"] == m.profile.firmware, "firmware", 409)
    proposed = commission.Installation.model_validate(
        {
            **review.model_dump(),
            "usbDigest": evidence["usbDigest"],
            "settingsDigest": evidence["settingsDigest"],
        }
    )
    candidate = enrollment.Candidate(
        record=proposed,
        created=now(),
        profile=m.profile,
        settings=evidence["settings"],
        named=evidence.get("named", {}),
    )
    try:
        code = candidate.save(svc.cfg.root)
    except Problem as exc:
        detail = esp32.rejection(
            exc.code, candidate.profile.firmware, candidate.settings, candidate.named
        )
        if detail:
            exc.context["controllerCheck"] = detail
        svc.db.audit(who.id, "usb.measure", m.key, exc.code)
        raise
    svc.db.audit(who.id, "usb.proposal." + data.stage, m.key)
    return {
        "code": code,
        "installation": proposed.receipt(),
        "stage": proposed.stage,
        "settings": candidate.settings,
        "named": candidate.named,
        "firmware": evidence["firmware"],
        "position": evidence["position"],
        "origin": evidence["origin"],
        "expires": candidate.created + 900,
    }


def survey_ready(svc: Service, stamp: Stamp) -> None:
    stamp.verify(svc)
    m = svc.machine
    check(
        svc.cfg.serial_enabled and svc.cfg.serial_control and m.profile.protocol == "grbl",
        "physicalLocked",
        403,
    )
    check(not m.busy and not m.fault and m.state == State.DISCONNECTED, "unsafeState", 409)
    check(svc.db.setting("usbActive") is None, "unsafeState", 409)


@router.get("/inventory")
async def inventory(instance: str, epoch: int, who: Administrator, request: Request):
    """Offer one-shot survey tickets for unique USB devices. Never open a port."""
    svc: Service = request.app.state.service
    check(len(instance) == 32 and 0 <= epoch <= 2**63 - 1, "invalid")
    stamp = Stamp(instance=instance, epoch=epoch)
    survey_ready(svc, stamp)
    svc.auth.limits.charge("ports:" + who.id, 30)
    devices = await asyncio.to_thread(ports)
    who.recheck(svc.db)
    survey_ready(svc, stamp)
    m = svc.machine
    generation = m.diagnostics.inventory(devices)
    _, _, frames = source(svc.db, m.key)
    _, selected = commission.inspect_port(m.profile.port, devices)
    eligible = []
    exclusions = {"duplicate": 0, "unsupported": 0, "overflow": max(0, len(devices) - 24)}
    for device in devices[:24]:
        try:
            commission.usb(device)
        except Problem:
            exclusions["unsupported"] += 1
            continue
        if commission.inspect_port(device["path"], devices)[1] is not device:
            exclusions["duplicate"] += 1
            continue
        eligible.append(
            {
                "path": device["path"],
                "saved": device is selected,
                "description": device.get("description", device["device"]),
                "ticket": m.diagnostics.review(who.key, m.epoch, device, survey=True),
            }
        )
    return {
        "ports": eligible,
        "exclusions": exclusions,
        "frames": frames,
        "named": esp32.CHANNELS,
        "generation": generation,
    }


@router.post("/monitor")
async def open_monitor(data: OpenMonitor, who: Administrator, request: Request):
    """Keep the saved device open for status only, independently of page navigation."""
    svc: Service = request.app.state.service
    survey_ready(svc, data)
    check(data.present and data.isolated, "isolateFirst", 409)
    svc.auth.limits.charge("serial:" + who.id, 6)
    svc.machine.diagnostics.connect(svc.machine, who, data.ticket)
    return svc.snapshot(who)


@router.delete("/monitor/{key}")
async def close_monitor(key: str, who: Administrator, request: Request):
    svc: Service = request.app.state.service
    current = svc.machine.diagnostics.monitor
    if not current or key != current.key:
        raise Problem("inspectionEnded", 409)
    current.stop.set()
    svc.db.audit(who.id, "usb.monitor.close", svc.machine.key)
    return svc.snapshot(who)


@router.get("/monitor/{key}")
async def monitor_report(key: str, who: Administrator, request: Request):
    """Use the verified replies from this connection without a second serial transaction."""
    svc: Service = request.app.state.service
    current = svc.machine.diagnostics.monitor
    if not current or key != current.key:
        raise Problem("inspectionEnded", 409)
    found = current.readings()
    return survey_result(
        {
            "settings": found.settings,
            "firmware": found.firmware,
            "state": found.report.state,
            "position": found.report.machine,
            "origin": found.origin,
            "named": found.named,
        }
    )


@router.post("/monitor/{key}/prepare")
async def prepare_monitor(key: str, data: PrepareMonitor, who: Administrator, request: Request):
    """Turn a recent, verified reading into one motion proposal without reopening USB."""
    svc: Service = request.app.state.service
    data.verify(svc)
    m = svc.machine
    current, task = m.diagnostics.monitor, m.diagnostics.pending
    if not current or key != current.key or not task:
        raise Problem("inspectionEnded", 409)
    check(current.owner == who.key, "usbOwner", 403)
    check(
        svc.cfg.serial_enabled
        and svc.cfg.serial_control
        and m.key not in svc.builtins
        and m.profile.protocol == "grbl",
        "physicalLocked",
        403,
    )
    check(
        not m.fault and m.state == State.DISCONNECTED and svc.db.setting("usbActive") is None,
        "unsafeState",
        409,
    )
    found = current.readings()
    check(time.monotonic() < current.review_until, "usbReviewExpired", 409)
    check(found.report.state == "Idle" or current.homing_lock, "alarm", 409)
    check(found.firmware == m.profile.firmware, "firmware", 409)
    # A monitoring survey also queries optional accessories. The control
    # channel never polls Air on a profile without that capability.
    if not m.profile.capabilities.air and "Air" in found.named:
        found = replace(found, named={k: v for k, v in found.named.items() if k != "Air"})
    try:
        limits = installation_ranges(found.settings, m.profile, found.named)
    except Problem as exc:
        detail = esp32.rejection(exc.code, found.firmware, found.settings, found.named)
        if detail:
            exc.context["controllerCheck"] = detail
        raise
    # Do not drop a working status link to show a form that cannot be used.
    info = await configuration(who, request)
    data.verify(svc)
    current.readings()
    check(
        info["portState"] == "detected" and current.generation == info["generation"],
        "serialReview",
        409,
    )
    check(not info["stage"] and not info["method"], "changedState", 409)
    if info["issue"] not in (None, "physicalLocked"):
        raise Problem(info["issue"], 409)
    caps = m.profile.capabilities
    if data.panel:
        check(info["panelAvailable"], info["panelIssue"] or "usbPanelLocal", 403)
    elif not (caps.door and caps.emergencyStop and caps.localEnable):
        check(caps.homing and caps.limits, "commissionProfile", 409)
        check(info["keys"], "usbLocalInput", 409)
    check(time.monotonic() < current.review_until, "usbReviewExpired", 409)
    current.stop.set()
    result = await asyncio.shield(task)
    check(result["ok"], "inspectionEnded", 409)
    closed = Stamp(instance=data.instance, epoch=data.epoch + 1)
    who.recheck(svc.db)
    survey_ready(svc, closed)
    devices = await asyncio.to_thread(ports)
    who.recheck(svc.db)
    survey_ready(svc, closed)
    m.diagnostics.inventory(devices)
    check(commission.unique_device(m.profile.port, devices) == current.device, "serialReview", 409)
    info["epoch"] = closed.epoch
    ticket = m.diagnostics.retain(current, m.epoch, found)
    svc.db.audit(who.id, "usb.monitor.prepare", m.key)
    info["prepared"] = {
        **({"panel": True} if data.panel else {}),
        "ticket": ticket,
        "limits": limits,
        "expires": now() + int(current.review_until - time.monotonic()),
    }
    return info


@router.post("/monitor/{key}/review")
async def review_monitor(key: str, data: Stamp, who: Administrator, request: Request):
    """Close the verified link before returning an editable, unsaved profile proposal."""
    svc: Service = request.app.state.service
    data.verify(svc)
    machine = svc.machine
    current, task = machine.diagnostics.monitor, machine.diagnostics.pending
    if not current or key != current.key or not task:
        raise Problem("inspectionEnded", 409)
    report = await monitor_report(key, who, request)
    check(not report["issue"], "usbSettings", 409)
    current.stop.set()
    svc.db.audit(who.id, "usb.monitor.review", machine.key)
    result = await asyncio.shield(task)
    who.recheck(svc.db)
    check(result["ok"], "inspectionEnded", 409)
    # A clean close advances the epoch exactly once. Inventory rechecks this
    # after enumeration and never opens a serial port.
    devices = await inventory(data.instance, data.epoch + 1, who, request)
    selected = [port for port in devices["ports"] if port["saved"]]
    check(len(selected) == 1 and current.generation == devices["generation"], "serialReview", 409)
    # The proposal uses the same data shape as a completed one-shot survey.
    # Retire all permits before returning it, including the selected identifier.
    ticket = selected[0]["ticket"]
    machine.diagnostics.consume(ticket, who.key, machine.epoch, survey=True)
    return {
        "epoch": machine.epoch,
        "report": report,
        "inventory": devices,
        "ticket": ticket,
    }


@router.post("/survey")
async def survey(data: Survey, who: Administrator, request: Request):
    """Measure without selecting a profile, opening a session or creating a local review."""
    svc: Service = request.app.state.service
    survey_ready(svc, data)
    check(data.present and data.isolated, "isolateFirst", 409)
    svc.auth.limits.charge("serial:" + who.id, 6)
    m = svc.machine
    target = m.key
    event = "usb.status" if data.statusOnly else "usb.survey"
    try:
        task = m.diagnostics.begin(
            data.ticket,
            who.key,
            m.epoch,
            m.profile,
            survey_baud=data.baud,
            status_only=data.statusOnly,
        )
        found = await asyncio.shield(task)
        who.recheck(svc.db)
        survey_ready(svc, data)
    except Problem as exc:
        svc.db.audit(who.id, event, target, exc.code)
        raise
    svc.db.audit(who.id, event, target)
    if data.statusOnly:
        return status_reply(found)
    return survey_result(found)


def survey_result(found: dict[str, Any]) -> dict[str, Any]:
    settings = found["settings"]
    named = found.get("named", {})
    issue = None
    setting_issues = None
    home = None
    extra: esp32.Review = {"controlIssues": {}, "powerTargets": {}}
    try:
        validate_limits(settings)
    except SettingProblem as exc:
        issue, setting_issues = exc.code, exc.failures
    try:
        if found["firmware"] == esp32.BUILD:
            extra = esp32.review(settings, named) or extra
            if not issue and settings[22] and "espHoming" not in extra["controlIssues"]:
                home = [esp32.travel(settings, named, i)[2] for i in range(2)]
        else:
            check(not named, "espReport", 409)
    except Problem as exc:
        issue = issue or exc.code
    return {
        **({"settingIssues": setting_issues} if setting_issues else {}),
        "firmware": found["firmware"],
        "settings": settings,
        "named": named,
        "state": found["state"],
        "position": found["position"],
        "origin": found["origin"],
        "issue": issue,
        **extra,
        "home": home,
    }
