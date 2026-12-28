"""Shared projects, processing recipes and deterministic preparation."""

import asyncio
import io
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from PIL import Image, ImageDraw
from pydantic import Field

from openlaserpi.authentication.service import Operator, Reader
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Model, check, uid
from openlaserpi.jobs.library import safe_name
from openlaserpi.jobs.scheduler import evaluate
from openlaserpi.materials.schema import Collection, Process, Recipe
from openlaserpi.projects.compiler import Compiler, pattern, processed_image
from openlaserpi.projects.paths import text_paths
from openlaserpi.projects.schema import Pattern, Project, Raster
from openlaserpi.projects.vector import convert
from openlaserpi.service import Service

router = APIRouter(prefix="/api", tags=["studio"])


class Text(Model):
    text: str = Field(min_length=1, max_length=120)


class Processing(Model):
    image: Raster
    width: float = Field(gt=0, le=5000)
    height: float = Field(gt=0, le=5000)
    settings: Process


class Build(Model):
    project: Project
    material: str = Field(default="", max_length=100)


def verify_recipe(svc: Service, data: Recipe) -> None:
    if data.settings.profileId:
        row = svc.db.record("profiles", data.settings.profileId)
        data.settings.verify(Profile.model_validate(row["data"]), row["id"])
    else:
        check(0.01 <= data.settings.feed <= 100_000, "feed")


@router.get("/materials")
async def materials(request: Request, who: Reader):
    svc: Service = request.app.state.service
    return [
        svc.db.record("materials", row["id"])
        for row in svc.db.all(
            "SELECT id FROM records WHERE kind='materials' ORDER BY updated DESC,rowid DESC"
        )
    ]


@router.post("/materials")
async def create_recipe(request: Request, who: Operator, data: Recipe):
    svc: Service = request.app.state.service
    verify_recipe(svc, data)
    check(svc.db.get("SELECT count(*) n FROM records WHERE kind='materials'")["n"] < 500, "limit")
    return svc.db.save("materials", uid(), data.name, data.model_dump(), who.id)


@router.post("/materials/import")
async def import_recipes(request: Request, who: Operator, data: Collection):
    svc: Service = request.app.state.service
    with svc.db.atomic():
        return [await create_recipe(request, who, entry) for entry in data.presets]


@router.put("/materials/{key}")
async def edit_recipe(request: Request, who: Operator, key: str, revision: int, data: Recipe):
    svc: Service = request.app.state.service
    check(revision >= 1, "conflict")
    verify_recipe(svc, data)
    return svc.db.save("materials", key, data.name, data.model_dump(), who.id, revision)


@router.get("/projects")
async def projects(request: Request, who: Reader):
    return request.app.state.service.db.all("""SELECT id,name,revision,updated,owner,
        json_extract(data,'$.machineId') machineId,json_array_length(data,'$.objects') objects,
        json_array_length(data,'$.layers') layers FROM records WHERE kind='projects' ORDER BY updated DESC,rowid DESC""")


@router.get("/projects/{key}")
async def project(request: Request, who: Reader, key: str):
    return request.app.state.service.db.record("projects", key)


@router.post("/projects")
async def create_project(request: Request, who: Operator, data: Project):
    svc: Service = request.app.state.service
    check(svc.db.get("SELECT count(*) n FROM records WHERE kind='projects'")["n"] < 500, "limit")
    return svc.db.save("projects", uid(), data.name, data.model_dump(), who.id)


@router.put("/projects/{key}")
async def save_project(request: Request, who: Operator, key: str, revision: int, data: Project):
    check(revision >= 1, "conflict")
    return request.app.state.service.db.save(
        "projects", key, data.name, data.model_dump(), who.id, revision
    )


@router.delete("/studio/{kind}/{key}")
async def remove(
    request: Request, who: Operator, kind: Literal["materials", "projects"], key: str, revision: int
):
    svc: Service = request.app.state.service
    check(
        svc.db.execute(
            "DELETE FROM records WHERE kind=? AND id=? AND revision=?", kind, key, revision
        ).rowcount,
        "conflict",
        409,
    )
    svc.db.audit(who.id, kind + ".delete", key)
    return {"ok": True}


@router.post("/studio/text")
async def text(request: Request, who: Operator, data: Text):
    async with request.app.state.service.worker:
        return await asyncio.to_thread(text_paths, data.text)


@router.post("/studio/import")
async def design(
    request: Request,
    who: Operator,
    file: Annotated[UploadFile, File()],
    unit: Annotated[Literal["mm", "in", ""], Form()] = "",
):
    svc: Service = request.app.state.service
    name = safe_name(file.filename or "")
    async with svc.worker:
        payload = await file.read(svc.cfg.max_file + 1)
        check(len(payload) <= svc.cfg.max_file, "tooLarge", 413)
        return await asyncio.to_thread(convert, name, payload, unit)


@router.get("/studio/assets/{key}")
async def asset(request: Request, who: Reader, key: str, unit: Literal["mm", "in", ""] = ""):
    svc: Service = request.app.state.service
    item = svc.library.file(key)
    check(item["kind"] == "design", "compiled")
    async with svc.worker:
        content = await asyncio.to_thread(svc.library.read, item["hash"])
        return await asyncio.to_thread(convert, item["name"], content, unit)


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


def compiler(svc: Service) -> Compiler:
    m = svc.machine
    return Compiler(m.profile, m.key, m.ctx(), svc.cfg.max_file)


@router.post("/studio/pattern")
async def create_pattern(request: Request, who: Operator, data: Pattern):
    svc: Service = request.app.state.service
    maker = compiler(svc)
    project = pattern(data, svc.machine.key)
    async with svc.worker:
        _, report = await asyncio.to_thread(maker.generate, project)
    return {"project": project, "preview": report}


@router.post("/studio/preview")
async def preview(request: Request, who: Operator, project: Project):
    svc: Service = request.app.state.service
    maker = compiler(svc)
    epoch = svc.machine.epoch
    async with svc.worker:
        _, report = await asyncio.to_thread(maker.generate, project)
    check(svc.machine.epoch == epoch, "expired", 409)
    return JSONResponse(report)


@router.post("/studio/generate")
async def generate(request: Request, who: Operator, data: Build):
    svc: Service = request.app.state.service
    maker = compiler(svc)
    epoch = svc.machine.epoch
    async with svc.worker:
        payload, report = await asyncio.to_thread(maker.generate, data.project)
    check(svc.machine.epoch == epoch, "expired", 409)
    source = {
        "version": 1,
        "design": data.project.model_dump(),
        "profile": maker.profile.model_dump(),
        "material": data.material,
        "project": data.project.name,
    }
    filename = data.project.name[:60] + "-" + uid()[:8] + ".gcode"
    async with svc.worker:
        file = await svc.library.add(
            filename,
            "",
            io.BytesIO(payload),
            who,
            source,
            lambda: check(svc.machine.epoch == epoch, "expired", 409),
        )

    return JSONResponse({"file": file, "preview": report})
