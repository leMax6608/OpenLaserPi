"""Fail-closed policy used by the only machine owner."""

from enum import StrEnum

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import check
from openlaserpi.safety.commission import Installation


class State(StrEnum):
    DISCONNECTED = "disconnected"
    CONNECTING = "connecting"
    IDLE = "idle"
    REFERENCE = "unreferenced"
    HOMING = "homing"
    RUNNING = "running"
    PAUSED = "paused"
    ABORTING = "aborting"
    ALARM = "alarm"
    FAULT = "fault"
    UNKNOWN = "unknown"


class Policy:
    @staticmethod
    def physical(
        record: Installation | None,
        profile: Profile,
        state: State,
        action: str,
        *,
        emitting: bool = False,
    ) -> None:
        # The worker independently verifies the installation, live controller
        # and a fresh local input at the last possible point before dispatch.
        check(record and profile.protocol == "grbl", "physicalLocked", 403)
        assert record
        allowed = {
            "connect": {State.DISCONNECTED},
            "disconnect": {State.REFERENCE, State.IDLE},
            "home": {State.REFERENCE, State.IDLE},
            "resume": {State.PAUSED},
            "pause": {State.RUNNING},
            **{
                name: {State.IDLE}
                for name in (
                    "preflight",
                    "start",
                    "jog",
                    "return",
                    "origin",
                    "frame",
                    "air",
                    "moveTo",
                    "dryFrame",
                )
            },
        }
        check(state in allowed.get(action, set()), "unsafeState", 409)
        check(
            not emitting or (record.stage == "laser" and action in ("start", "resume")),
            "motionOnly",
            409,
        )
        if action == "air":
            check(profile.capabilities.air, "capability")

    @staticmethod
    def authorize(
        profile: Profile,
        state: State,
        action: str,
        normal_pause: bool = False,
        interlock: bool = False,
    ) -> None:
        # No software-supplied profile, acknowledgement or pin report provides
        # independent proof of a functioning, local physical safety chain.
        check(profile.simulated, "physicalLocked", 403)
        permitted: dict[str, set[State]] = {
            "connect": {State.DISCONNECTED},
            "disconnect": {State.IDLE},
            "recover": {State.ALARM, State.FAULT, State.UNKNOWN},
            "abort": {State.RUNNING, State.PAUSED, State.HOMING},
            "pause": {State.RUNNING},
            "resume": {State.PAUSED},
            "jog": {State.IDLE},
            "moveTo": {State.IDLE},
            "dryFrame": {State.IDLE},
            "home": {State.IDLE},
            "origin": {State.IDLE},
            "return": {State.IDLE},
            "frame": {State.IDLE},
            "air": {State.IDLE},
            "start": {State.IDLE},
            "preflight": {State.IDLE},
            "console": {State.IDLE},
        }
        check(state in permitted.get(action, set()), "unsafeState", 409)
        if action == "resume":
            check(normal_pause, "resumeBlocked", 409)
        if action not in ("abort", "pause", "disconnect", "recover", "connect"):
            check(interlock, "interlock", 409)
        if action == "air":
            check(profile.capabilities.air, "capability")
        if action == "home":
            check(profile.capabilities.homing, "capability")
