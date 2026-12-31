"""Shared projects, processing recipes and deterministic preparation."""

import asyncio
import io
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from PIL import Image, ImageDraw
from pydantic import Field, StrictBool, StrictInt

from openlaserpi.api import intake
from openlaserpi.authentication.service import Operator, Reader
from openlaserpi.background import finish
from openlaserpi.core import (
    PACKAGE,
    ROOT,
    Model,
    Problem,
    check,
    compact_json,
    digest,
    search_key,
    uid,
)
from openlaserpi.database.revisions import Restore
from openlaserpi.jobs.scheduler import evaluate
from openlaserpi.materials import library, observations
from openlaserpi.materials.schema import Collection, Process, Recipe
from openlaserpi.projects.compiler import Compiler, pattern, processed_image
from openlaserpi.projects.paths import label_outlines, text_paths
from openlaserpi.projects.schema import MachineBinding, Pattern, Project, Raster
from openlaserpi.projects.thumbnail import render_project
from openlaserpi.projects.vector import convert
from openlaserpi.safety.commission import identity
from openlaserpi.service import Service

router = APIRouter(prefix="/api", tags=["studio"])


class Text(Model):
    text: str = Field(min_length=1, max_length=120)


class Labels(Model):
    lines: list[Annotated[str, Field(min_length=1, max_length=120)]] = Field(
        min_length=1, max_length=12
    )


class Processing(Model):
    image: Raster
    width: float = Field(gt=0, le=5000)
    height: float = Field(gt=0, le=5000)
    settings: Process


class Review(Model):
    """Consistency check only. No authority to execute a machine program."""

    instance: str = Field(pattern=r"^[a-f0-9]{32}$")
    epoch: int = Field(ge=0)
    design: str = Field(pattern=r"^[a-f0-9]{64}$")
    program: str = Field(pattern=r"^[a-f0-9]{64}$")


class LabelsEdit(Model):
    version: StrictInt = Field(ge=0, le=2147483647)
    revision: StrictInt = Field(ge=1, le=2147483647)
    pinned: StrictBool
    tags: list[Annotated[str, Field(min_length=1, max_length=48)]] = Field(max_length=12)


class SavedProject(Model):
    id: str = Field(pattern=r"^[a-f0-9]{32}$")
    revision: StrictInt = Field(ge=1, le=2147483647)


class Build(Model):
    project: Project
    saved: SavedProject | None = None
    reuse: StrictBool = False
    review: Review | None = None
    material: str = Field(default="", max_length=100)


class Favorite(Model):
    favorite: StrictBool


@router.get("/materials")
async def materials(request: Request, who: Reader):
    return library.collection(request.app.state.service.db, who.id)


@router.post("/materials")
async def create_recipe(request: Request, who: Operator, data: Recipe):
    return library.add(request.app.state.service.db, who.id, [data])[0]


@router.post("/materials/inspect")
async def inspect_recipes(request: Request, who: Operator, data: Collection):
    """Review imported values without granting a test status or sharing any records."""
    for recipe in data.presets:
        recipe.personal = True
        if recipe.status == "tested":
            recipe.status = "untested"
        library.validate(request.app.state.service.db, recipe)
    return data


@router.post("/materials/import")
async def import_recipes(request: Request, who: Operator, data: Collection):
    for recipe in data.presets:
        if recipe.status == "tested":
            recipe.status = "untested"
    return library.add(request.app.state.service.db, who.id, data.presets)


@router.get("/materials/{key}/tests")
async def material_tests(request: Request, who: Reader, key: str, offset: int = 0):
    svc: Service = request.app.state.service
    return observations.journal(svc.db, who.id, key, svc.machine.key, svc.machine.revision, offset)


@router.post("/materials/{key}/tests")
async def material_result(
    request: Request, who: Operator, key: str, data: observations.Observation
):
    svc: Service = request.app.state.service
    check(
        (data.profile, data.profileRevision) == (svc.machine.key, svc.machine.revision),
        "profileRecheck",
        409,
    )
    return observations.record(svc.db, who.id, key, data)


@router.delete("/materials/{key}/tests/{identifier}")
async def forget_material_result(request: Request, who: Operator, key: str, identifier: str):
    return observations.forget(request.app.state.service.db, who.id, key, identifier)


@router.get("/materials/{key}/history")
async def recipe_history(request: Request, who: Operator, key: str):
    return library.history(request.app.state.service.db, who.id, key)


@router.post("/materials/{key}/restore")
async def restore_recipe(request: Request, who: Operator, key: str, data: Restore):
    data.check_request()
    return library.edit(request.app.state.service.db, who.id, key, data.revision, data.source)


@router.put("/materials/{key}/favorite")
async def favorite(request: Request, who: Operator, key: str, data: Favorite):
    return library.bookmark(request.app.state.service.db, who.id, key, data.favorite)


@router.put("/materials/{key}")
async def edit_recipe(request: Request, who: Operator, key: str, revision: int, data: Recipe):
    return library.edit(request.app.state.service.db, who.id, key, revision, data)


@lru_cache(maxsize=1)
def example_project() -> Project:
    base = PACKAGE if (PACKAGE / "examples").is_dir() else ROOT
    path = base / "examples" / "compass.openlaserpi.json"
    check(path.is_file() and not path.is_symlink(), "notFound", 404)
    project = Project.model_validate_json(path.read_bytes())
    check(
        project.machineId == "simulator"
        and all(layer.cut.power == layer.engrave.power == 0 for layer in project.layers)
        and not any(obj.override for obj in project.objects),
        "integrity",
    )
    return project


@router.get("/studio/example")
async def example(who: Reader) -> Project:
    """The shipped zero-power drawing. Reading never creates a project or a job."""
    return await asyncio.to_thread(example_project)


@router.get("/projects")
async def projects(request: Request, who: Reader) -> Response:
    svc: Service = request.app.state.service
    payload = await svc.projects.read()
    who.recheck(svc.db)
    return Response(content=payload, media_type="application/json")


@router.get(
    "/projects/{key}/thumbnail",
    response_class=Response,
    responses={
        200: {"content": {"image/png": {}}},
        204: {"description": "No drawable artwork within the preview budget"},
        409: {"description": "Project revision changed"},
    },
)
async def project_thumbnail(request: Request, who: Reader, key: str, revision: int) -> Response:
    """Identify a saved drawing. This is never an execution preview."""
    svc: Service = request.app.state.service
    # Limit gallery requests to one slot so the other stays available for
    # preparation. Never queue whole drawings while waiting for the worker.
    async with svc.project_preview, svc.worker:
        who.recheck(svc.db)
        row = svc.db.get("SELECT revision,data FROM records WHERE kind='projects' AND id=?", key)
        check(row["revision"] == revision, "conflict", 409)

        def render() -> Response:
            image = render_project(row["data"])
            return image_response(image) if image is not None else Response(status_code=204)

        response = await finish(asyncio.to_thread(render))
        who.recheck(svc.db)
        current = svc.db.get("SELECT revision FROM records WHERE kind='projects' AND id=?", key)
        check(current["revision"] == revision, "conflict", 409)
        return response


@router.put("/projects/{key}/labels")
async def label_project(request: Request, who: Operator, key: str, data: LabelsEdit):
    svc: Service = request.app.state.service
    db = svc.db
    check(
        all(tag.isprintable() and "," not in tag for tag in data.tags)
        and len({search_key(tag) for tag in data.tags}) == len(data.tags),
        "projectTags",
    )
    with db.atomic():
        row = db.get(
            """SELECT r.revision,coalesce(l.version,0) version FROM records r
             LEFT JOIN project_labels l ON l.project_id=r.id WHERE kind='projects' AND id=?""",
            key,
        )
        check((row["revision"], row["version"]) == (data.revision, data.version), "conflict", 409)
        tags = compact_json(data.tags)
        db.reserve(len(tags))
        db.execute(
            """INSERT INTO project_labels VALUES(?,?,?,?)
            ON CONFLICT(project_id) DO UPDATE SET version=excluded.version,tags=excluded.tags,pinned=excluded.pinned""",
            key,
            data.version + 1,
            tags,
            int(data.pinned),
        )
        db.audit(who.id, "project.labels", key)
    svc.projects.invalidate()
    return {"version": data.version + 1}


@router.get("/projects/{key}/programs")
async def programs(request: Request, who: Reader, key: str, offset: int = 0):
    db = request.app.state.service.db
    check(0 <= offset <= 5000, "invalid")
    db.get("SELECT 1 FROM records WHERE kind='projects' AND id=?", key)
    items = db.all(
        """SELECT id,name,folder,revision,created,json_extract(source,'$.projectRevision') projectRevision
                    FROM files WHERE json_extract(source,'$.projectId')=?
                    ORDER BY created DESC,rowid DESC LIMIT 26 OFFSET ?""",
        key,
        offset,
    )
    return {"items": items[:25], "more": len(items) > 25}


@router.get("/projects/{key}")
async def project(request: Request, who: Reader, key: str):
    return request.app.state.service.db.record("projects", key)


@router.post("/projects")
async def create_project(request: Request, who: Operator, data: Project):
    svc: Service = request.app.state.service
    check(svc.db.get("SELECT count(*) n FROM records WHERE kind='projects'")["n"] < 500, "limit")
    row = svc.db.save("projects", uid(), data.name, data.model_dump(), who.id)
    svc.projects.invalidate()
    return row


@router.put("/projects/{key}")
async def save_project(
    request: Request, who: Operator, key: str, revision: int, data: Project, base: str | None = None
):
    check(revision >= 1, "conflict")
    svc: Service = request.app.state.service
    if base is not None:
        # A restore can replay a revision with different content. Compare
        # the serialized record inside the same single-loop write turn.
        previous = svc.db.get("SELECT data FROM records WHERE kind='projects' AND id=?", key)
        check(base == digest(previous["data"]), "conflict", 409)
    row = svc.db.save("projects", key, data.name, data.model_dump(), who.id, revision)
    svc.projects.invalidate()
    return row


@router.delete("/studio/{kind}/{key}")
async def remove(
    request: Request, who: Operator, kind: Literal["materials", "projects"], key: str, revision: int
):
    svc: Service = request.app.state.service
    if kind == "materials":
        library.delete(svc.db, who.id, key, revision)
        return {"ok": True}
    check(
        svc.db.execute(
            "DELETE FROM records WHERE kind=? AND id=? AND revision=?", kind, key, revision
        ).rowcount,
        "conflict",
        409,
    )
    svc.projects.invalidate()
    svc.db.audit(who.id, kind + ".delete", key)
    return {"ok": True}


@router.post("/studio/text")
async def text(request: Request, who: Operator, data: Text):
    async with request.app.state.service.worker:
        return await finish(asyncio.to_thread(text_paths, data.text))


@router.post("/studio/labels")
async def labels(request: Request, who: Operator, data: Labels):
    """Outline one label per sign without writing a project or queue entry."""

    def encode() -> bytes:
        return compact_json(label_outlines(data.lines)).encode()

    async with request.app.state.service.worker:
        payload = await finish(asyncio.to_thread(encode))
    return Response(content=payload, media_type="application/json")


@router.post("/studio/import", openapi_extra=intake.upload_schema("unit"))
async def design(request: Request, who: Operator, layers: bool = False):
    svc: Service = request.app.state.service
    async with intake.upload(request, who, "unit") as (file, name, unit), svc.worker:
        check(unit in ("mm", "in", ""), "invalid", 422)
        payload = await file.read(svc.cfg.max_file + 1)
        check(len(payload) <= svc.cfg.max_file, "tooLarge", 413)
        return await design_response(name, payload, unit, layers)


@router.get("/studio/assets/{key}")
async def asset(
    request: Request,
    who: Reader,
    key: str,
    unit: Literal["mm", "in", ""] = "",
    layers: bool = False,
    revision: int | None = None,
):
    svc: Service = request.app.state.service
    item = svc.library.file(key)
    check(item["kind"] == "design", "compiled")
    check(revision is None or revision == item["revision"], "conflict", 409)
    async with svc.worker:
        content = await asyncio.to_thread(svc.library.read, item["hash"])
        result = await design_response(item["name"], content, unit, layers)
    # A gallery selection can be several pages old. Check again in case
    # another editor moved, renamed or removed the file during conversion.
    if revision is not None:
        current = svc.library.file(key)
        check(
            current["revision"] == revision and current["hash"] == item["hash"],
            "conflict",
            409,
        )
    return result


async def design_response(name: str, content: bytes, unit: str, layers: bool) -> Response:
    # Large coordinate lists must not block machine supervision during encoding.
    def encode() -> bytes:
        return compact_json(convert(name, content, unit, layers=layers)).encode()

    payload = await finish(asyncio.to_thread(encode))
    return Response(content=payload, media_type="application/json")


def image_response(image: Image.Image) -> Response:
    stream = io.BytesIO()
    image.save(stream, format="PNG")
    return Response(content=stream.getvalue(), media_type="image/png")


@router.get("/files/{key}/thumbnail")
async def thumbnail(request: Request, who: Reader, key: str):
    svc: Service = request.app.state.service
    row = svc.library.file(key)
    ctx = svc.machine.ctx() if row["kind"] == "gcode" else None

    def render() -> Response:
        image = Image.new("RGB", (144, 104), "#f3f7f6")
        pen = ImageDraw.Draw(image)
        if ctx:
            result = evaluate(svc.library, row["hash"], ctx)
            x, y, r, b = result["bounds"]
            scale = min(128 / max(r - x, 0.01), 88 / max(b - y, 0.01))
            for a, c, d, e, power, *_ in result["segments"]:
                pen.line(
                    [
                        (8 + (a - x) * scale, 96 - (c - y) * scale),
                        (8 + (d - x) * scale, 96 - (e - y) * scale),
                    ],
                    fill="#007565" if power else "#849599",
                    width=2,
                )
        else:
            import base64

            converted = convert(row["name"], svc.library.read(row["hash"]), "mm")
            if converted["kind"] == "image":
                bitmap = converted["image"]
                im = Image.frombytes(
                    "L", (bitmap["cols"], bitmap["rows"]), base64.b64decode(bitmap["pixels"])
                )
                im.thumbnail((140, 100))
                image.paste(im, ((144 - im.width) // 2, (104 - im.height) // 2))
            else:
                w, h = converted["width"], converted["height"]
                ratio = min(128 / w, 88 / h)
                for path in converted["paths"]:
                    pen.line(
                        [(8 + a * w * ratio, 96 - c * h * ratio) for a, c in path],
                        fill="#007565",
                        width=2,
                    )
        return image_response(image)

    async with svc.worker:
        return await asyncio.to_thread(render)


@router.post("/studio/pixels")
async def pixels(request: Request, who: Operator, data: Processing):
    def generate() -> Response:
        return image_response(processed_image(data.image, data.width, data.height, data.settings))

    async with request.app.state.service.worker:
        return await asyncio.to_thread(generate)


@dataclass(frozen=True)
class Preparation:
    compiler: Compiler
    instance: str
    epoch: int

    def current(self, svc: Service) -> None:
        check(
            self.instance == svc.instance
            and self.epoch == svc.machine.epoch
            and self.compiler.ctx == svc.machine.ctx(),
            "expired",
            409,
        )

    def prepare(self, project: Project, review: Review | None):
        design = project.model_dump()
        key = digest(compact_json(design))
        if review:
            check(key == review.design, "conflict", 409)
        program, report = self.compiler.generate(project)
        stamp = Review(
            instance=self.instance, epoch=self.epoch, design=key, program=digest(program)
        )
        check(review is None or stamp == review, "conflict", 409)
        report["review"] = stamp.model_dump()
        return design, program, report


async def prepare(svc: Service, project: Project, review: Review | None = None):
    machine = svc.machine
    if review:
        check(review.instance == svc.instance and review.epoch == machine.epoch, "expired", 409)
    attempt = Preparation(
        Compiler(machine.profile, machine.key, machine.ctx(), svc.cfg.max_file, machine.revision),
        svc.instance,
        machine.epoch,
    )
    async with svc.worker:
        attempt.current(svc)
        design, payload, report = await finish(asyncio.to_thread(attempt.prepare, project, review))
    attempt.current(svc)
    return attempt, design, payload, report


@router.post("/studio/pattern")
async def create_pattern(request: Request, who: Operator, data: Pattern):
    svc: Service = request.app.state.service
    project = pattern(
        data,
        svc.machine.key,
        MachineBinding(revision=svc.machine.revision, profileDigest=identity(svc.machine.profile)),
    )
    _, design, _, report = await prepare(svc, project)
    return JSONResponse({"project": design, "preview": report})


@router.post("/studio/preview")
async def preview(request: Request, who: Operator, project: Project):
    _, _, _, report = await prepare(request.app.state.service, project)
    return JSONResponse(report)


@router.post("/studio/generate")
async def generate(request: Request, who: Operator, data: Build):
    svc: Service = request.app.state.service
    check((svc.machine.profile.simulated and not data.reuse) or data.review, "projectReview", 409)
    attempt, design, payload, report = await prepare(svc, data.project, data.review)
    source = {
        "version": 1,
        "design": design,
        "profile": attempt.compiler.profile.model_dump(),
        "profileId": attempt.compiler.key,
        "profileRevision": attempt.compiler.revision,
        "workOffset": list(attempt.compiler.ctx.offset),
        "material": data.material,
        "project": data.project.name,
    }
    saved = data.saved

    def validate() -> None:
        attempt.current(svc)
        if saved:
            latest = svc.db.get(
                "SELECT revision FROM records WHERE kind='projects' AND id=?", saved.id
            )
            check(latest["revision"] == saved.revision, "conflict", 409)

    def verify_saved(body: str) -> str:
        # Legacy defaults may serialize as 0 in a record and 0.0 after a
        # browser round trip. Compare typed content, keeping both original
        # digests intact: the saved row and the exact reviewed design.
        try:
            original = Project.model_validate_json(body)
        except ValueError as exc:
            raise Problem("integrity") from exc
        check(original == data.project, "conflict", 409)
        return digest(body)

    if data.project.sheet:
        source["sheet"] = data.project.sheet.model_dump()
    filename = data.project.name[:60] + "-" + uid()[:8] + ".gcode"
    async with svc.worker:
        attempt.current(svc)
        if saved:
            row = svc.db.get(
                "SELECT revision,data FROM records WHERE kind='projects' AND id=?", saved.id
            )
            check(row["revision"] == saved.revision, "conflict", 409)
            stamp = await finish(asyncio.to_thread(verify_saved, row["data"]))
            source.update(projectId=saved.id, projectRevision=saved.revision, projectDigest=stamp)
            validate()
        file = await svc.library.add(
            filename,
            "",
            io.BytesIO(payload),
            who,
            source,
            validate,
            reviewed=(data.review.program, data.review.design)
            if data.reuse and data.review
            else None,
        )

    return JSONResponse({"file": file, "preview": report})
