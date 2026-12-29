"""One serial writer, bounded memory and immutable entries for the HTTP reader."""

import time
from collections import deque
from dataclasses import dataclass

LIMIT = 96


@dataclass(frozen=True, slots=True)
class Exchange:
    atMs: int
    command: str
    reply: str
    durationUs: int | None
    line: int | None


class Trace:
    """Only accepted outgoing commands and explicitly classified responses belong here."""

    def __init__(self) -> None:
        self._rows: deque[Exchange] = deque(maxlen=LIMIT)
        self._pending: tuple[int, str, int | None] | None = None
        self._previous = ""
        self._sampled = 0

    def snapshot(self) -> list[Exchange]:
        # Copy under the interpreter lock. Never block the writer on serialization.
        return list(self._rows)

    def add(
        self, command: str, reply: str, start: int | None = None, line: int | None = None
    ) -> None:
        delay = (time.monotonic_ns() - start) // 1000 if start is not None else None
        self._rows.append(Exchange(time.time_ns() // 1_000_000, command, reply, delay, line))

    def sent(self, command: str, source: int | None) -> None:
        self._pending = time.monotonic_ns(), command, source

    def finish(self, reply: str) -> None:
        if self._pending:
            start, command, line = self._pending
            self._pending = None
            self.add(command, reply, start if reply != "noReply" else None, line)

    def incident(self, kind: str, number: int) -> None:
        if kind == "error" and self._pending:
            self.finish(f"error:{number}")
        else:
            # An asynchronous alarm does not acknowledge the outstanding command.
            self.finish("noReply")
            self.add("", ("ALARM:" if kind == "alarm" else "error:") + str(number))

    def status(self, value: str, polled: int) -> None:
        if self._previous != value or polled - self._sampled >= 15_000_000_000:
            self._previous = value
            self._sampled = polled
            self.add("?", value, polled)
