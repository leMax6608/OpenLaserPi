"""One-shot diagnostic permits are scoped to a session, selection and USB device."""

import asyncio
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Problem, check, uid
from openlaserpi.transport.serial import probe


@dataclass(frozen=True)
class Review:
    session: str
    epoch: int
    expires: float
    device: dict[str, str]


class Diagnostics:
    def __init__(self) -> None:
        self.reviews: OrderedDict[str, Review] = OrderedDict()
        self.pending: asyncio.Task[dict[str, Any]] | None = None

    @property
    def busy(self) -> bool:
        return bool(self.pending and not self.pending.done())

    def review(self, session: str, epoch: int, device: dict[str, str]) -> str:
        key = uid()
        self.reviews[key] = Review(session, epoch, time.monotonic() + 120, device.copy())
        if len(self.reviews) > 32:
            self.reviews.popitem(last=False)
        return key

    def begin(
        self, ticket: str, session: str, epoch: int, profile: Profile
    ) -> asyncio.Task[dict[str, Any]]:
        check(not self.busy, "unsafeState", 409)
        review = self.reviews.pop(ticket, None)
        if (
            not review
            or review.session != session
            or review.epoch != epoch
            or time.monotonic() >= review.expires
        ):
            raise Problem("serialReview", 409)
        self.reviews.clear()
        # The owning task must survive a disconnected HTTP client until the port closes.
        task = asyncio.create_task(asyncio.to_thread(probe, profile, review.device))
        self.pending = task
        task.add_done_callback(self._finished)
        return task

    def _finished(self, task: asyncio.Task[dict[str, Any]]) -> None:
        if not task.cancelled():
            task.exception()
        if self.pending is task:
            self.pending = None

    async def close(self) -> None:
        if self.pending:
            await asyncio.gather(self.pending, return_exceptions=True)
        self.reviews.clear()
