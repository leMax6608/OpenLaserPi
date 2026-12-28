"""Version-bound hardware observations. No command, permission or profile mutations."""

import sqlite3
from typing import Annotated, Any, Literal

from pydantic import Field, StrictInt, StringConstraints, ValidationError, model_validator

from openlaserpi import VERSION
from openlaserpi.configuration.profiles import Profile
from openlaserpi.configuration.simulations import references
from openlaserpi.controllers import reports
from openlaserpi.core import Model, Problem, check, compact_json, digest
from openlaserpi.database.revisions import HISTORY_LIMIT, validated
from openlaserpi.database.store import Store, now
from openlaserpi.system.measurements import Mode, Reading, SharedReading

Result = Literal["notRun", "recorded", "attention"]
Label = Annotated[str, StringConstraints(max_length=120, pattern=r"^[^\x00-\x1f\x7f]*$")]
Distance = Annotated[float, Field(strict=True, ge=0.001, le=5000)]
Revision = Annotated[StrictInt, Field(ge=1, le=2_147_483_647)]


class Checklist(Model):
    labels: Result = "notRun"
    manuals: Result = "notRun"
    host: Result = "notRun"
    localReview: Result = "notRun"
    install: Result = "notRun"
    simulation: Result = "notRun"
    faults: Result = "notRun"
    recovery: Result = "notRun"
    peripherals: Result = "notRun"
    protection: Result = "notRun"
    workshop: Result = "notRun"
    isolation: Result = "notRun"
    identity: Result = "notRun"
    responses: Result = "notRun"
    configuration: Result = "notRun"
    restart: Result = "notRun"


class Notes(Model):
    variant: Label = ""
    module: Label = ""
    board: Label = ""
    frame: Label = ""
    width: Distance | None = None
    height: Distance | None = None
    source: str = Field(default="", max_length=500)
    observations: str = Field(default="", max_length=2400)
    checks: Checklist = Field(default_factory=Checklist)


class Firmware(Model):
    protocol: Literal["grbl", "grblhal", "fluidnc"]
    version: str = Field(pattern=r"^(?:[0-9]{1,4}\.[0-9]{1,8}[a-z]?\.[0-9]{1,8})?$")
    settings: dict[str, Annotated[float, Field(ge=0, le=1e12)]]

    @model_validator(mode="after")
    def allowed(self):
        if self.settings and self.protocol != "grbl":
            raise ValueError("This adapter only reports identity")
        if not self.settings.keys() <= {str(v) for v in reports.GRBL_VALUES}:
            raise ValueError("Unsupported setting")
        if any(self.settings.get(k, 0) not in (0, 1) for k in ("13", "20", "21", "22", "32")):
            raise ValueError("Invalid flag")
        return self


class Evidence(Model):
    version: Literal[1] = 1
    notes: Notes = Field(default_factory=Notes)
    firmware: Firmware | None = None
    samples: dict[Mode, Reading] = Field(default_factory=dict)

    @model_validator(mode="after")
    def consistent(self):
        if any(key != reading.mode for key, reading in self.samples.items()):
            raise ValueError("Unexpected workload")
        return self


class Match(Model):
    profileRevision: Revision
    revision: StrictInt = Field(ge=0, le=2_147_483_647)


class Edit(Match):
    notes: Notes


class Transcript(Match):
    text: str = Field(min_length=1, max_length=32768, repr=False)


class Saved(Model):
    profileChecksum: str = Field(pattern=r"^[0-9a-f]{64}$")
    profileRevision: Revision
    revision: Revision
    content: Evidence | None


def profile(db: Store, key: str, selected: int | None = None) -> tuple[Profile, int, int, str]:
    row = db.get("SELECT data,revision FROM records WHERE kind='profiles' AND id=?", key)
    current = row["revision"]
    version = current if selected is None else selected
    if version != current:
        check(0 < current - version <= HISTORY_LIMIT, "conflict", 409)
        row = db.get(
            "SELECT data,checksum FROM record_history WHERE record_id=? AND revision=?",
            key,
            version,
        )
        result = validated(row, Profile)
    else:
        result = Profile.model_validate_json(row["data"])
    check(not result.simulated, "profileMismatch", 409)
    return result, current, version, digest(key + "\n" + row["data"])


def verify(row: dict[str, Any], fingerprint: str, protocol: str) -> Evidence | None:
    saved = validated(row, Saved)
    check(
        saved.profileChecksum == fingerprint
        and saved.profileRevision == row["profile_revision"]
        and saved.revision == row["revision"],
        "integrity",
    )
    if saved.content and saved.content.firmware:
        check(saved.content.firmware.protocol == protocol, "integrity")
    return saved.content


def verify_backup(db: sqlite3.Connection) -> None:
    for key, version, revision, data, checksum, kind, current, active, original in db.execute(
        """SELECT l.profile_id,l.profile_revision,l.revision,l.data,l.checksum,
                  r.kind,r.revision,r.data,h.data
           FROM hardware_logs l JOIN records r ON r.id=l.profile_id
           LEFT JOIN record_history h ON h.record_id=l.profile_id AND h.revision=l.profile_revision"""
    ):
        check(kind == "profiles" and 0 <= current - version <= HISTORY_LIMIT, "integrity")
        subject = active if current == version else original
        check(isinstance(subject, str), "integrity")
        try:
            machine = Profile.model_validate_json(subject)
        except ValidationError as exc:
            raise Problem("integrity") from exc
        check(not machine.simulated, "integrity")
        verify(
            {"profile_revision": version, "revision": revision, "data": data, "checksum": checksum},
            digest(key + "\n" + subject),
            machine.protocol,
        )


def read(db: Store, key: str, selected: int | None = None) -> dict[str, Any]:
    subject, current, version, fingerprint = profile(db, key, selected)
    row = db.one(
        "SELECT * FROM hardware_logs WHERE profile_id=? AND profile_revision=?", key, version
    )
    value = verify(row, fingerprint, subject.protocol) if row else None
    check(current == version or value is not None, "notFound", 404)
    return {
        "profileRevision": version,
        "current": current,
        "revision": row["revision"] if row else 0,
        "updated": row["updated"] if row and value else None,
        "profile": subject,
        "previous": [
            item["profile_revision"]
            for item in db.all(
                """SELECT profile_revision FROM hardware_logs
                  WHERE profile_id=? AND profile_revision<? AND json_type(data,'$.content')='object'
                  ORDER BY profile_revision DESC LIMIT ?""",
                key,
                current,
                HISTORY_LIMIT,
            )
        ],
        "frames": references().get((subject.manufacturer.casefold(), subject.model.casefold()), []),
        "data": value or Evidence(),
    }


def guard(db: Store, key: str, match: Match) -> None:
    row = db.get("SELECT revision FROM records WHERE kind='profiles' AND id=?", key)
    check(row["revision"] == match.profileRevision, "conflict", 409)
    view = read(db, key)
    check(match.revision == view["revision"], "conflict", 409)


def change(
    db: Store,
    key: str,
    actor: str,
    match: Match,
    sample: Reading | None = None,
    *,
    reset: bool = False,
) -> dict[str, Any]:
    with db.atomic():
        if not reset:
            guard(db, key, match)
        subject, current, version, fingerprint = profile(db, key, match.profileRevision)
        view = read(db, key, version)
        check(match.revision == view["revision"], "conflict", 409)
        content: Evidence | None = view["data"]
        if reset:
            check(view["updated"], "notFound", 404)
            content = None
            event = "clear"
        elif content is not None and isinstance(match, Edit):
            content.notes = match.notes
            event = "edit"
        elif content is not None and isinstance(match, Transcript):
            report = reports.review(match.text)
            check(report["protocol"] == subject.protocol, "profileMismatch", 409)
            try:
                content.firmware = Firmware(
                    protocol=report["protocol"],
                    version=report["version"],
                    settings={str(k): v for k, v in report["settings"].items()},
                )
            except ValidationError as exc:
                raise Problem("reportFormat") from exc
            event = "report"
        elif content is not None and sample is not None:
            content.samples[sample.mode] = sample
            event = "measure"
        else:
            raise Problem("invalid")
        saved = Saved(
            profileChecksum=fingerprint,
            profileRevision=version,
            revision=match.revision + 1,
            content=content,
        )
        body = compact_json(saved.model_dump())
        if not reset:
            db.reserve(len(body))
        db.execute(
            """INSERT INTO hardware_logs VALUES(?,?,?,?,?,?)
                ON CONFLICT(profile_id,profile_revision) DO UPDATE SET
                 revision=excluded.revision,updated=excluded.updated,
                 data=excluded.data,checksum=excluded.checksum""",
            key,
            version,
            saved.revision,
            now(),
            body,
            digest(body),
        )
        db.audit(actor, "hardware." + event, key, f"v{version}")
        return read(db, key) if current == version or not reset else {"cleared": True}


class Area(Model):
    x: Distance | None
    y: Distance | None


class Summary(Model):
    version: Literal[1]
    generatedBy: str
    scope: Literal["operator-observations"]
    physicalControl: Literal[False]
    protocol: Literal["grbl", "grblhal", "fluidnc"]
    areaMm: Area
    checks: Checklist
    firmware: Firmware | None
    measurements: list[SharedReading] = Field(max_length=3)


def summary(db: Store, key: str, selected: int, revision: int) -> Summary:
    """Build a separate public document. Never serialize free text or local identifiers."""
    view = read(db, key, selected)
    check(view["revision"] == revision and view["updated"], "conflict", 409)
    data: Evidence = view["data"]
    return Summary(
        version=1,
        generatedBy=VERSION,
        scope="operator-observations",
        physicalControl=False,
        protocol=view["profile"].protocol,
        areaMm=Area(x=data.notes.width, y=data.notes.height),
        checks=data.notes.checks,
        firmware=data.firmware,
        measurements=[item.shared() for item in data.samples.values()],
    )
