"""Observe independently enforced protection. Never switch power or simulate a contact."""

import time
from dataclasses import astuple
from typing import Literal, Protocol

from openlaserpi.core import Problem, check
from openlaserpi.safety.inputs import Inputs, Levels

MAX_GAP_NS = 250_000_000
MIN_PRESS_NS = 75_000_000
MAX_PRESS_NS = 5_000_000_000
VALID_NS = 15_000_000_000
REVIEW_NS = 60_000_000_000

Mode = Literal["motion", "laser"]


class LocalEnable(Protocol):
    stage: Mode
    generation: int
    connected: bool
    referenced: bool
    levels: Levels | None

    def poll(self, active: Mode | None = None) -> Levels | None: ...
    def valid(self, after: int) -> bool: ...
    def expires(self, after: int) -> int: ...
    def consume(self, mode: Mode, after: int, generation: int) -> None: ...
    def close(self) -> None: ...


class Panel:
    """One-use browser intents for a separately commissioned control station.

    No GPIO or keyboard is observed. Never publish physical feedback or claim
    operator presence. Each request expires and can be consumed only once.
    """

    levels: Levels | None = None

    def __init__(self, stage: Mode):
        self.stage = stage
        self.connected = False
        self.referenced = False
        self.generation = 0
        self.stamp = time.monotonic_ns()
        self.consumed = 0
        self.closed = False

    def poll(self, active: Mode | None = None) -> None:
        now = time.monotonic_ns()
        if self.closed or not 0 <= now - self.stamp <= MAX_GAP_NS:
            self.close()
            raise Problem("localStale", 503)
        self.stamp = now
        if active == "laser":
            check(self.stage == "laser" and self.referenced, "isolateFirst", 409)

    def valid(self, after: int) -> bool:
        now = time.monotonic_ns()
        return (
            self.connected
            and not self.closed
            and self.consumed < after < self.stamp
            and 0 <= now - self.stamp <= MAX_GAP_NS
            and now - after < REVIEW_NS
        )

    def expires(self, after: int) -> int:
        return after + REVIEW_NS if self.valid(after) else 0

    def consume(self, mode: Mode, after: int, generation: int) -> None:
        self.poll(mode)
        check(self.valid(after) and generation == self.generation, "usbReviewExpired", 409)
        self.consumed = after

    def close(self) -> None:
        self.closed = True
        self.connected = False


class Gate:
    """Single worker only. All times use CLOCK_MONOTONIC, including Linux edges."""

    levels: Levels | None

    def __init__(self, source: Inputs, stage: Mode):
        self.source = source
        self.stage = stage
        self.tripped = False
        self.connected = False
        self.referenced = False
        self.generation = 0
        self.down = 0
        self.confirmed: tuple[int, int] | None = None
        self.levels, changes = source.sample()
        self.stamp = time.monotonic_ns()
        check(not changes and self.isolated(self.levels), "isolateFirst", 409)

    @staticmethod
    def isolated(levels: Levels) -> bool:
        return bool(
            levels.protection
            and levels.isolated
            and not any((levels.enable, levels.armed, levels.confirm))
        )

    def _invalidate(self) -> None:
        self.confirmed = None
        self.down = 0
        self.generation += 1

    def poll(self, active: Mode | None = None) -> Levels:
        check(not self.tripped, "interlock", 409)
        try:
            return self._sample(active)
        except Exception:
            self.tripped = True
            self._invalidate()
            raise

    def _sample(self, active: Mode | None) -> Levels:
        current, changes = self.source.sample()
        now = time.monotonic_ns()
        check(0 <= now - self.stamp <= MAX_GAP_NS, "localStale", 503)
        assert self.levels is not None
        previous = list(astuple(self.levels))
        last = self.stamp
        for edge in changes:
            index, high, when = edge.index, edge.high, edge.time_ns
            check(
                last <= when <= now and 0 <= index < 6 and previous[index] != high,
                "gpioLost",
                503,
            )
            previous[index] = high
            last = when
            state = Levels(*previous)
            # Even a short open-and-close between polls breaks the chain.
            check(state.protection, "interlock", 409)
            check(self.connected, "isolateFirst", 409)
            check(index != 1 or high, "lostEnable", 409)
            if index in (1, 2, 3):
                check(active is None, "lostEnable", 409)
                self._invalidate()
            if index == 5 and not active:
                check(not self.referenced, "datumChanged", 409)
                self._invalidate()
            if index == 4:
                self.confirmed = None
                if high:
                    self.down = when if state.enable and state.mode else 0
                else:
                    if self.down and MIN_PRESS_NS <= when - self.down <= MAX_PRESS_NS:
                        self.confirmed = self.down, when
                    self.down = 0
            self._mode(state, active)
        check(tuple(previous) == astuple(current), "gpioLost", 503)
        self._mode(current, active)
        if not self.connected:
            check(self.isolated(current), "isolateFirst", 409)
        self.stamp = now
        self.levels = current
        return current

    def _mode(self, levels: Levels, active: Mode | None) -> None:
        check(levels.protection and not (levels.isolated and levels.armed), "interlock", 409)
        if levels.armed:
            check(self.stage == "laser" and self.referenced and levels.enable, "isolateFirst", 409)
        if active:
            check(levels.enable and levels.mode == active, "lostEnable", 409)

    def valid(self, after: int) -> bool:
        return bool(
            not self.tripped
            and self.confirmed
            and self.confirmed[0] > after
            and 0 <= time.monotonic_ns() - self.confirmed[1] < VALID_NS
            and self.levels is not None
            and not self.levels.confirm
        )

    def expires(self, after: int) -> int:
        return self.confirmed[1] + VALID_NS if self.confirmed and self.valid(after) else 0

    def consume(self, mode: Mode, after: int, generation: int) -> None:
        state = self.poll()
        check(state.enable and state.mode == mode, "enableRequired", 409)
        check(self.generation == generation, "changedState", 409)
        check(self.valid(after), "localConfirm", 409)
        self.confirmed = None

    def close(self) -> None:
        self._invalidate()
        self.tripped = True
        self.connected = False
        self.source.close()
