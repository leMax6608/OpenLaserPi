import asyncio
import logging
from typing import Any

from openlaserpi.authentication.service import Auth, Principal
from openlaserpi.cameras.hub import Cameras
from openlaserpi.configuration.profiles import builtin_profiles, seed_profiles
from openlaserpi.core import Config, uid
from openlaserpi.database.store import Store, now
from openlaserpi.integrations.mqtt import Publisher
from openlaserpi.jobs.library import Library
from openlaserpi.jobs.scheduler import Scheduler
from openlaserpi.machine.owner import Machine
from openlaserpi.materials.schema import seed_recipes
from openlaserpi.plugins.catalog import Catalog
from openlaserpi.projects.index import ProjectIndex
from openlaserpi.system.health import build_info, health
from openlaserpi.system.vault import Vault

logger = logging.getLogger(__name__)


class Service:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.db = Store(cfg.root, cfg.quota)
        seed_profiles(self.db)
        seed_recipes(self.db)
        self.builtins = set(builtin_profiles())
        self.auth = Auth(self.db, cfg)
        self.build = build_info(cfg.web)
        self.host = health(cfg.root)
        self.clients = 0
        self.writers = 0
        self.uploads = 0
        self.readers = 0
        self.locked = False
        self.restoring = False
        self.stopping = False
        self.worker = asyncio.Semaphore(2)
        self.measurement = asyncio.Lock()
        self.vault = Vault(cfg)
        self.library = Library(self.db, cfg)
        self.attach()
        self.publisher = asyncio.create_task(self.external())
        self.poller = asyncio.create_task(self.monitor())

    def attach(self) -> None:
        self.degraded: set[str] = set()
        self.instance = uid()
        self.sequence = 0
        self.catalog_revision = 0
        self.projects = ProjectIndex(self.cfg.root)
        self.project_preview = asyncio.Lock()
        self.materials_revision = 0
        self.profiles_revision = 0
        self.machine = Machine(self.db, self.cfg)
        self.jobs = Scheduler(self.db, self.machine, self.library, self.worker)
        self.cameras = Cameras(self.db)
        self.jobs.observers.append(self.cameras.job)
        self.jobs.before_start = self.cameras.before
        self.plugins = Catalog(self.db)
        self.jobs.observers.append(self.plugin_event)
        self.mqtt = Publisher(self.db)
        self.jobs.observers.append(self.mqtt.job)

    async def detach(self) -> None:
        await self.machine.shutdown()
        await self.cameras.close()
        await self.mqtt.close()

    @property
    def maintenance(self) -> bool:
        return (
            self.stopping
            or self.locked
            or bool(self.cfg.maintenance and self.cfg.maintenance.exists())
        )

    @property
    def safe(self) -> bool:
        return self.quiet and not self.writers and not self.locked

    @property
    def quiet(self) -> bool:
        return (
            not self.machine.busy
            and not self.cameras.pending
            and not self.cameras.recorders
            and not self.cameras.rendering
            and self.machine.run is None
            and (
                self.machine.profile.simulated
                or (self.machine.state == "disconnected" and self.machine.wire is None)
            )
            and self.db.setting("usbActive") is None
            and self.machine.state in ("idle", "disconnected")
            and self.machine.fault is None
        )

    def profiles(self) -> list[dict[str, Any]]:
        rows = self.db.all(
            "SELECT id FROM records WHERE kind='profiles' AND (owner!='system' OR id='simulator' OR id=?) ORDER BY name",
            self.machine.key,
        )
        return [
            {**self.db.record("profiles", row["id"]), "builtin": row["id"] in self.builtins}
            for row in rows
        ]

    def unavailable(self, feature: str) -> None:
        if feature not in self.degraded:
            logger.warning("Optional component unavailable: %s", feature)
            self.degraded.add(feature)

    def snapshot(self, viewer: Principal | None = None) -> dict[str, Any]:
        # Optional data must never prevent an authoritative machine frame.
        try:
            camera = self.cameras.available
            self.degraded.discard("camera")
        except Exception:
            camera = None
            self.unavailable("camera")
        try:
            tools, notices = self.plugins.tools(), self.plugins.notices()
            self.degraded.discard("plugins")
        except Exception:
            tools, notices = [], []
            self.unavailable("plugins")
        self.sequence += 1
        operator = (
            viewer.key
            if viewer and viewer.scope == "session" and viewer.role in {"admin", "operator"}
            else ""
        )
        return {
            "instance": self.instance,
            "sequence": self.sequence,
            "catalogRevision": self.catalog_revision,
            "camerasRevision": self.cameras.generation,
            "materialsRevision": self.materials_revision,
            "profilesRevision": self.profiles_revision,
            "machine": {
                **self.machine.snapshot(operator),
                "profileBuiltin": self.machine.key in self.builtins,
            },
            "host": {**self.host, **self.build},
            "camera": camera,
            "tools": tools,
            "notices": notices,
            "degraded": sorted(self.degraded),
            "time": now(),
        }

    def plugin_event(self, event: dict[str, Any]) -> None:
        try:
            for topic in self.plugins.event(event):
                if self.mqtt.connection:
                    self.mqtt.connection.publish("events/" + topic, event, important=True)
        except Exception:
            logger.warning("Extension event delivery failed")

    async def external(self) -> None:
        while True:
            await asyncio.sleep(1)
            if self.restoring:
                continue
            self.jobs.save_progress()
            try:
                if self.mqtt.connection:
                    self.mqtt.report(self.snapshot())
                    if self.mqtt.error == "brokerLost":
                        self.unavailable("mqtt")
                        continue
                self.degraded.discard("mqtt")
            except Exception:
                self.unavailable("mqtt")

    async def monitor(self) -> None:
        while True:
            try:
                self.host = await asyncio.to_thread(health, self.cfg.root, 0.15)
            except Exception:
                logger.warning("Host health unavailable")
                self.host = {}
            await asyncio.sleep(4)

    async def close(self) -> None:
        self.poller.cancel()
        self.publisher.cancel()
        await asyncio.gather(self.poller, self.publisher, return_exceptions=True)
        await self.detach()
        self.db.close()
