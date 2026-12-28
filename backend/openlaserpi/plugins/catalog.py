"""Versioned, declarative extensions. No imports, scripts, shell or transport access."""

import json
import logging
import re
import time
from typing import Annotated, Any, Literal

from openlaserpi.cameras.schema import Camera
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import PROFILES, Model, Problem, check, digest
from openlaserpi.database.store import Store
from openlaserpi.materials.schema import Collection, Process
from openlaserpi.projects.paths import normalise
from openlaserpi.projects.schema import Layer, Project, Shape
from pydantic import Field, StringConstraints, ValidationError, model_validator

log = logging.getLogger(__name__)
Plain = Annotated[
    str, StringConstraints(min_length=1, max_length=300, pattern=r"^[^<>\x00-\x1f]+$")
]
Stage = Literal["running", "completed", "aborted", "failed", "interrupted"]
Threshold = Annotated[float, Field(gt=0, le=1e9)]


class Text(Model):
    en: Plain
    de: Plain


class Meter(Model):
    metric: Literal["cpu", "temperature", "memory", "disk", "feed", "pwm"]
    threshold: Threshold


class Analysis(Model):
    metric: Literal["seconds", "burn", "travel", "total"]
    threshold: Threshold


class Csv(Model):
    separator: Literal[",", ";"] = ","
    unit: Literal["mm", "in"]
    closed: bool = False

    def project(self, content: bytes, machine: str, name: str) -> Project:
        check(0 < len(content) <= 512 * 1024 and content.isascii(), "format")
        rows = content.decode("ascii").splitlines()
        check(2 <= len(rows) <= 10000, "limit")
        points = []
        scale = 25.4 if self.unit == "in" else 1.0
        for line, row in enumerate(rows, 1):
            values = row.split(self.separator)
            check(
                len(values) == 2
                and all(re.fullmatch(r"[+-]?\d{1,5}(?:\.\d{1,8})?", x.strip()) for x in values),
                "format",
                line=line,
            )
            points.append((float(values[0]) * scale, float(values[1]) * scale))
        if self.closed and points[0] != points[-1]:
            points.append(points[0])
        x = min(p[0] for p in points)
        y = min(p[1] for p in points)
        paths, w, h = normalise([points])
        check(-10000 <= x <= 10000 and -10000 <= y <= 10000 and max(w, h) <= 5000, "bounds")
        layer = Layer(
            id="csv",
            name="CSV",
            process="engrave",
            cut=Process(operation="cut", speed=500, power=0),
            engrave=Process(operation="line", speed=900, power=0),
        )
        shape = Shape(
            id="poly",
            name=name[:96],
            kind="path",
            layer=layer.id,
            x=x,
            y=y,
            width=w,
            height=h,
            paths=paths,
            source=name,
        )
        return Project(
            version=1, name=shape.name, machineId=machine, layers=[layer], objects=[shape]
        )


class Contribution(Model):
    dashboard: Meter | None = None
    analysis: Analysis | None = None
    notifications: list[Stage] = Field(default_factory=list, max_length=5)
    mqttEvent: Literal["lighting", "exhaust", "notification"] | None = None
    importer: Csv | None = None
    profile: Profile | None = None
    camera: Camera | None = None
    materials: Collection | None = None
    project: Project | None = None

    @model_validator(mode="after")
    def data_only(self):
        if not any(self.model_dump().values()):
            raise ValueError("Empty manifest")
        if self.camera and (
            self.camera.enabled
            or self.camera.snapshots
            or self.camera.interval
            or self.camera.dashboard
            or self.camera.calibration
            or self.camera.provider == "network"
        ):
            raise ValueError("Camera templates must be local and inactive")
        if self.profile and self.profile.port:
            raise ValueError("No serial target in an extension")
        if self.materials and any(p.status == "tested" for p in self.materials.presets):
            raise ValueError("User validation cannot be imported from a plugin")
        return self


class Manifest(Model):
    api: Literal[1]
    id: str = Field(min_length=3, max_length=72, pattern=r"^[a-z][a-z0-9.-]*[a-z0-9]$")
    version: str = Field(pattern=r"^(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})$")
    name: Text
    description: Text
    contributes: Contribution

    @property
    def checksum(self) -> str:
        return digest(
            json.dumps(self.model_dump(), sort_keys=True, allow_nan=False, separators=(",", ":"))
        )

    @property
    def number(self) -> tuple[int, ...]:
        return tuple(map(int, self.version.split(".")))

    @model_validator(mode="after")
    def limits(self):
        if (
            len(self.model_dump_json().encode()) > 128 * 1024
            or max(len(self.name.en), len(self.name.de)) > 72
        ):
            raise ValueError("Manifest too large")
        return self


class Install(Model):
    manifest: Manifest
    sha256: str = Field(min_length=64, max_length=64)
    revision: int = Field(default=0, ge=0)
    approved: bool = False


class Options(Model):
    enabled: bool = False
    dashboardLimit: Threshold | None = None
    analysisLimit: Threshold | None = None
    notifications: bool = True
    mqtt: bool = False


class Installed(Model):
    manifest: Manifest
    options: Options


class Catalog:
    def __init__(self, db: Store):
        self.db = db
        self.entries: dict[str, tuple[int, Installed]] = {}
        self.last: list[dict[str, Any]] = []
        self.until = 0.0
        self.errors = 0
        for row in db.all("SELECT * FROM records WHERE kind='plugins' LIMIT 25"):
            try:
                entry = Installed.model_validate_json(row["data"])
                check(row["id"] == "plugin." + entry.manifest.id, "invalid")
                self.entries[entry.manifest.id] = (row["revision"], entry)
            except (ValidationError, Problem):
                self.errors += 1
                log.warning("Skipped invalid plugin data")

    def get(self, key: str, active: bool = False) -> tuple[int, Installed]:
        if key not in self.entries:
            raise Problem("notFound", 404)
        item = self.entries[key]
        check(not active or item[1].options.enabled, "pluginDisabled", 409)
        return item

    def describe(self, key: str, admin: bool = False) -> dict[str, Any]:
        revision, installed = self.get(key)
        plugin = installed.manifest
        result = {
            "id": key,
            "name": plugin.name,
            "description": plugin.description,
            "version": plugin.version,
            "revision": revision,
            "options": installed.options,
            "provides": [k for k, v in plugin.contributes.model_dump().items() if v],
            "analysis": plugin.contributes.analysis,
            "dashboard": plugin.contributes.dashboard,
        }
        if admin:
            result.update({"manifest": plugin.model_dump(), "sha256": plugin.checksum})
        return result

    def save(self, item: Installed, revision: int, actor: str, event: str) -> dict[str, Any]:
        key = item.manifest.id
        result = self.db.save(
            "plugins", "plugin." + key, item.manifest.name.en, item.model_dump(), actor, revision
        )
        self.entries[key] = (result["revision"], item)
        self.db.audit(actor, "plugin." + event, key)
        return self.describe(key, True)

    def install(self, request: Install, actor: str) -> dict[str, Any]:
        manifest = request.manifest
        check(request.approved and manifest.checksum == request.sha256, "pluginApproval", 409)
        existing = self.entries.get(manifest.id)
        if existing:
            check(request.revision == existing[0], "conflict", 409)
            check(manifest.number > existing[1].manifest.number, "pluginVersion", 409)
        else:
            check(len(self.entries) < 24 and not request.revision, "limit")
        return self.save(
            Installed(manifest=manifest, options=Options()),
            request.revision,
            actor,
            "update" if existing else "install",
        )

    def configure(self, key: str, revision: int, options: Options, actor: str) -> dict[str, Any]:
        rev, item = self.get(key)
        check(revision == rev, "conflict", 409)
        check(not options.mqtt or item.manifest.contributes.mqttEvent, "invalid")
        return self.save(
            Installed(manifest=item.manifest, options=options), revision, actor, "configure"
        )

    def remove(self, key: str, revision: int, actor: str) -> None:
        rev, _ = self.get(key)
        check(rev == revision, "conflict", 409)
        self.db.execute("DELETE FROM records WHERE kind='plugins' AND id=?", "plugin." + key)
        del self.entries[key]
        self.db.audit(actor, "plugin.remove", key)

    def tools(self) -> list[dict[str, Any]]:
        result = []
        for key, (_, item) in self.entries.items():
            if not item.options.enabled:
                continue
            contrib = item.manifest.contributes
            for kind, rule, limit in (
                ("analysis", contrib.analysis, item.options.analysisLimit),
                ("dashboard", contrib.dashboard, item.options.dashboardLimit),
            ):
                if rule:
                    result.append(
                        {
                            "id": key,
                            "name": item.manifest.name.model_dump(),
                            "kind": kind,
                            "metric": rule.metric,
                            "threshold": limit or rule.threshold,
                        }
                    )
        return result

    def event(self, event: dict[str, Any]) -> list[str]:
        messages = []
        topics = set()
        for key, (_, plugin) in self.entries.items():
            if not plugin.options.enabled:
                continue
            try:
                capabilities = plugin.manifest.contributes
                if plugin.options.notifications and event["state"] in capabilities.notifications:
                    messages.append(
                        {"plugin": key, "name": plugin.manifest.name.model_dump(), "event": event}
                    )
                if plugin.options.mqtt and capabilities.mqttEvent:
                    topics.add(capabilities.mqttEvent)
            except Exception:
                self.errors += 1
                log.warning("Skipped invalid plugin event")
        if messages:
            self.last = messages[:4]
            self.until = time.monotonic() + 8
        return sorted(topics)

    def notices(self) -> list[dict[str, Any]]:
        return self.last if time.monotonic() < self.until else []


def examples() -> list[Manifest]:
    return [
        Manifest.model_validate_json(file.read_bytes())
        for file in sorted((PROFILES / "plugins").glob("*.json"))
    ]
