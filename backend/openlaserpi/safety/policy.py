"""Fail-closed policy used by the only machine owner."""

from enum import StrEnum

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import check


class State(StrEnum):
    DISCONNECTED = "disconnected"
    CONNECTING = "connecting"
    IDLE = "idle"
    HOMING = "homing"
    RUNNING = "running"
    PAUSED = "paused"
    ABORTING = "aborting"
    ALARM = "alarm"
    FAULT = "fault"
    UNKNOWN = "unknown"


class Policy:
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
