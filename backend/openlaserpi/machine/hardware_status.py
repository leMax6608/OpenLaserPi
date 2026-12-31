"""Read-only hardware diagnostics for REST and WebSocket clients.

The owner filters stale samples. Only the owning session sees its pending review.
This projection never grants permission or sends a controller command.
"""

import time
from dataclasses import asdict
from typing import TYPE_CHECKING, Any

from openlaserpi.safety.gate import REVIEW_NS
from openlaserpi.safety.policy import State

if TYPE_CHECKING:
    from openlaserpi.machine.direct import Direct


def hardware_status(link: "Direct", viewer: str) -> dict[str, Any]:
    m = link.m
    box, record = link.box, link.record
    view = box.view if box else None
    if (
        not box
        or box.ended.is_set()
        or box.abort.is_set()
        or box.failure
        or not view
        or not link._fresh(view)
    ):
        view = None
    fresh = bool(view and view.phase != "homing" and time.monotonic() - view.captured <= 1.5)
    ctx = view.ctx if view and fresh else None
    levels = view.levels if view else None
    owned = bool(viewer and link.owner == viewer and box)
    plan = link.review if owned else None
    now = time.monotonic_ns()
    pending_until = plan.permission.requested + REVIEW_NS if plan else 0
    confirmed_until = (
        min(pending_until, view.confirmed_until)
        if plan
        and view
        and view.generation == plan.permission.generation
        and view.confirmation == plan.permission.requested
        else 0
    )
    panel = bool(record and record.panel)
    return {
        "usb": {
            "owned": owned,
            "incident": asdict(link.incident) if link.incident and m.fault else None,
            "readback": link.readback if viewer and m.fault else None,
            "settingIssues": link.setting_issues if viewer and m.fault else None,
            "controllerCheck": link.controller_check if viewer and m.fault else None,
            "sessionSeconds": max(0, link.expires - int(time.time())) if owned else None,
            "sampleMs": max(0, int((time.monotonic() - view.captured) * 1000))
            if view and fresh
            else None,
            "steps": [ctx.physical.steps_x, ctx.physical.steps_y] if ctx and ctx.physical else None,
            "reviewMs": max(0, (pending_until - now) // 1_000_000),
            "confirmationMs": 0 if panel else max(0, (confirmed_until - now) // 1_000_000),
            "enabled": m.cfg.serial_control,
            "active": bool(box),
            "stage": record.stage if record else None,
            "method": record.method if record else None,
            "reference": record.reference if record else None,
            "phase": view.phase if view else None,
            "controller": view.controller if view and fresh else None,
            "raw": view.raw if view and fresh else None,
            "levels": asdict(levels) if levels else None,
            "request": plan.action if plan else None,
            "requestId": plan.reference if plan else None,
            "confirmed": not panel and now < confirmed_until,
            "panelReady": panel and now < confirmed_until,
            "uncertain": bool(
                m.fault
                or (
                    box
                    and (
                        box.abort.is_set()
                        or box.failure
                        or (not view and m.state != State.CONNECTING)
                    )
                )
            ),
            "resume": owned and m.normal_pause,
            "feedLimit": ctx.feed if ctx else None,
        },
        "connected": bool(view),
        "position": ctx.position if ctx else None,
        "offset": ctx.offset if ctx else None,
        "work": [round(p - o, 10) for p, o in zip(ctx.position, ctx.offset, strict=True)]
        if ctx
        else None,
        "feed": view.feed if view and fresh else None,
        "pwm": view.spindle if view and fresh else None,
        "air": view.air if view and fresh and m.profile.capabilities.air else None,
        "job": m.run.public(1) if m.run else None,
    }
