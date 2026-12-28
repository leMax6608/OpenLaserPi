"""A bounded virtual GRBL board. One in-flight planner entry, no wall-clock I/O."""

import asyncio
import math
from collections import deque
from typing import Literal

from openlaserpi.controllers.grbl import DRAIN, HOLD, RESET, RESUME, STATUS, Grbl
from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Block, Point

Failure = Literal[
    "alarm", "reset", "linkLost", "timeout", "badFrame", "controllerError", "door", "stall"
]


class VirtualSerial:
    def __init__(self):
        self.open = True
        self.frames: deque[bytes] = deque(maxlen=32)
        self.tx: deque[bytes] = deque(maxlen=64)
        self.reply: bytes = b"ok\r\n"
        self.delay = 0.0
        self.blocked = False
        self.hold = False
        self.position: Point = (0, 0, 0)
        self.feed = 0.0
        self.pwm = 0.0
        self.air = False
        self.active: Block | None = None
        self.elapsed = 0.0
        self.adapter = Grbl()

    def write(self, payload: bytes) -> int:
        check(self.open, "linkLost")
        check(len(payload) <= 80, "lineLength")
        self.tx.append(payload)
        if payload == HOLD:
            self.hold = True
            self.feed = self.pwm = 0
        elif payload == RESUME:
            self.hold = False
        elif payload == RESET:
            self.hold = False
            self.active = None
            self.feed = self.pwm = 0
            self.air = False
            self.frames.clear()
            self.frames.append(b"Grbl 1.1h [Sim]\r\n")
        elif payload == STATUS:
            state = "Hold:0" if self.hold else "Run" if self.active else "Idle"
            xyz = ",".join(f"{n:.4f}" for n in self.position)
            self.frames.append(
                f"<{state}|MPos:{xyz}|FS:{self.feed:.1f},{self.pwm:.1f}>\r\n".encode()
            )
        elif payload == DRAIN and self.active:
            raise Problem("plannerBusy")
        else:
            check(len(self.frames) < 30, "plannerBusy")
            self.frames.append(self.reply)
        return len(payload)

    def readline(self, size: int) -> bytes:
        check(self.open, "linkLost")
        return self.frames.popleft()[:size] if self.frames else b""

    def close(self) -> None:
        self.open = False

    async def accept(self, block: Block | None) -> None:
        check(self.active is None, "plannerBusy")
        code = block.code.encode("ascii") + b"\n" if block else DRAIN
        self.write(code)
        if self.delay:
            await asyncio.sleep(self.delay)
        msg = self.adapter.parse(self.readline(512))
        if msg.kind != "ack":
            raise Problem(
                {"alarm": "alarm", "reset": "reset", "error": "controllerError"}.get(
                    msg.kind, "badFrame"
                )
            )
        if block:
            self.elapsed = 0.0
            self.air = block.air
            self.active = block
            self.advance(0.0)

    def advance(self, seconds: float) -> None:
        check(self.open, "linkLost")
        if not self.active or self.hold or self.blocked:
            return
        block = self.active
        self.elapsed += seconds
        self.feed, self.pwm = block.feed, block.pwm
        self.position = block.position(
            min(1.0, self.elapsed / block.duration) if block.duration else 1.0
        )
        if self.elapsed >= block.duration:
            self.active = None
            self.feed = self.pwm = 0.0

    async def drain(self) -> None:
        await self.accept(None)
        self.write(STATUS)
        event = self.adapter.parse(self.readline(512))
        check(
            event.kind == "status"
            and event.value.state == "Idle"
            and event.value.substate is None
            and event.value.spindle == 0
            and event.value.feed == 0
            and not event.value.pins
            and not event.value.accessories
            and event.value.machine is not None
            and math.dist(self.position, event.value.machine) <= 0.0001,
            "uncertain",
        )
