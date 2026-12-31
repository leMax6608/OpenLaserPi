"""One-shot diagnostic permits are scoped to a session, selection and USB device."""

import asyncio
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from openlaserpi.authentication.service import Principal
from openlaserpi.configuration.profiles import Baud, Profile
from openlaserpi.controllers.qualification import Evidence
from openlaserpi.core import Problem, check, compact_json, digest, uid
from openlaserpi.machine.monitor import Monitor
from openlaserpi.safety import commission, enrollment
from openlaserpi.transport.observation import Observation
from openlaserpi.transport.serial import probe

if TYPE_CHECKING:
    from openlaserpi.machine.owner import Machine


@dataclass(frozen=True)
class Review:
    session: str
    epoch: int
    expires: float
    device: dict[str, str]
    survey: bool
    measured: Evidence | None = None


class Diagnostics:
    def __init__(self) -> None:
        self.reviews: OrderedDict[str, Review] = OrderedDict()
        self._inventory = ""
        self._generation = ""
        self.observation: Observation | None = None
        self.monitor: Monitor | None = None
        self.monitor_error: dict[str, Any] | None = None
        self.pending: asyncio.Task[dict[str, Any]] | None = None

    @property
    def busy(self) -> bool:
        return self.monitor is not None or bool(self.pending and not self.pending.done())

    def inventory(self, devices: list[dict[str, str]]) -> str:
        """Invalidate outstanding reviews after an observed USB topology change."""
        signature = digest(compact_json(sorted(compact_json(d) for d in devices)))
        if signature != self._inventory:
            self._inventory = signature
            self._generation = uid()
            self.reviews.clear()
        # This marker cannot authorize a read and reveals no stable identifier.
        return self._generation

    def review(
        self, session: str, epoch: int, device: dict[str, str], *, survey: bool = False
    ) -> str:
        key = uid()
        self.reviews[key] = Review(session, epoch, time.monotonic() + 120, device.copy(), survey)
        if len(self.reviews) > 32:
            self.reviews.popitem(last=False)
        return key

    def retain(self, link: Monitor, epoch: int, data: Evidence) -> str:
        """One short-lived motion proposal. This identifier cannot authorize serial I/O."""
        check(not self.busy and link.generation == self._generation, "serialReview", 409)
        check(time.monotonic() < link.review_until, "usbReviewExpired", 409)
        ticket = uid()
        self.reviews.clear()
        self.reviews[ticket] = Review(
            link.owner, epoch, link.review_until, link.device.copy(), False, data
        )
        return ticket

    def consume(
        self, ticket: str, session: str, epoch: int, *, survey: bool, measured: bool = False
    ) -> Review:
        check(not self.busy, "unsafeState", 409)
        review = self.reviews.pop(ticket, None)
        if (
            not review
            or review.survey != survey
            or (review.measured is not None) != measured
            or review.session != session
            or review.epoch != epoch
            or time.monotonic() >= review.expires
        ):
            raise Problem("serialReview", 409)
        self.reviews.clear()
        return review

    def connect(self, machine: "Machine", who: Principal, ticket: str) -> None:
        review = self.consume(ticket, who.key, machine.epoch, survey=True)
        check(
            machine.profile.port in (review.device["path"], review.device["device"]),
            "serialReview",
            409,
        )
        machine.db.audit(who.id, "usb.monitor", machine.key)
        machine.epoch += 1
        self.monitor_error = None
        self.monitor = Monitor(self._generation, who.key, review.device)
        # Presentation only. A monitor can never become a control session.
        try:
            commission.installed().bind(machine.key, machine.revision, machine.profile)
        except Problem:
            pass
        else:
            self.monitor.enrolled = True
        self.pending = asyncio.create_task(self.monitor.run(machine, who, review.device))
        self.pending.add_done_callback(self._finished)

    def begin(
        self,
        ticket: str,
        session: str,
        epoch: int,
        profile: Profile,
        watch: bool = False,
        *,
        qualify: bool = False,
        survey_baud: Baud | None = None,
        status_only: bool = False,
    ) -> asyncio.Task[dict[str, Any]]:
        review = self.consume(ticket, session, epoch, survey=survey_baud is not None)
        self.monitor_error = None
        # The owning task must survive a disconnected HTTP client until the port closes.
        if qualify or survey_baud is not None:
            if survey_baud is not None:
                profile = profile.model_copy(
                    update={"port": review.device["path"], "baud": survey_baud}
                )
            check(not watch and profile.protocol == "grbl", "capability")
            self.observation = None
            if status_only:
                check(survey_baud is not None and not qualify, "capability")
                work = asyncio.to_thread(
                    enrollment.measure, profile, review.device, status_only=True
                )
            elif survey_baud is not None:
                work = asyncio.to_thread(enrollment.measure, profile, review.device, survey=True)
            else:
                work = asyncio.to_thread(enrollment.measure, profile, review.device)
        elif status_only:
            check(not watch and profile.protocol == "grbl", "capability")
            self.observation = None
            work = asyncio.to_thread(probe, profile, review.device, status_only=True)
        elif watch:
            check(profile.protocol == "grbl", "capability")
            self.observation = Observation()
            work = asyncio.to_thread(probe, profile, review.device, self.observation)
        else:
            self.observation = None
            work = asyncio.to_thread(probe, profile, review.device)
        task = asyncio.create_task(work)
        self.pending = task
        task.add_done_callback(self._finished)
        return task

    def _finished(self, task: asyncio.Task[dict[str, Any]]) -> None:
        if not task.cancelled():
            task.exception()
        if self.pending is task:
            self.pending = None
            self.observation = None
            self.monitor = None

    def cancel(self, key: str) -> None:
        current = self.observation
        if not current or current.key != key or not self.busy:
            raise Problem("inspectionEnded", 409)
        current.stop.set()

    async def close(self) -> None:
        if self.monitor:
            self.monitor.stop.set()
        if self.observation:
            self.observation.stop.set()
        if self.pending:
            await asyncio.gather(self.pending, return_exceptions=True)
        self.reviews.clear()
