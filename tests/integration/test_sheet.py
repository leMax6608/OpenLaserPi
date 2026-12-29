"""Measured workpiece geometry never replaces the controller's motion envelope."""

import base64
import time

import pytest
from openlaserpi.gcode.model import Context
from openlaserpi.projects.compiler import Compiler
from openlaserpi.projects.schema import Project

PREVIEW = "/api/studio/preview"
SAVE = "/api/studio/generate"


@pytest.fixture
def layout(client):
    p = client.get("/api/studio/example").json()
    p["layers"] = p["layers"][:1]
    p["objects"] = [
        dict(id="card", layer="dial", name="Card", kind="rect", x=5, y=5, width=80, height=50)
    ]
    p["sheet"] = dict(width=90, height=60, margin=5)
    return p


def test_sheet_is_part_of_the_review_and_archive_but_not_legacy_program_bytes(client, layout):
    old = layout.copy()
    del old["sheet"]
    base = client.post(PREVIEW, json=old).json()["review"]
    assert "sheet" not in Project.model_validate(old).model_dump()
    report = client.post(PREVIEW, json=layout).json()
    assert report["frameBounds"] == [5, 5, 85, 55]
    assert report["review"]["program"] == base["program"]
    assert report["review"]["design"] != base["design"]
    assert client.post(SAVE, json={"project": layout, "review": base}).status_code == 409
    # A wider area is still a different design, even when the path is unchanged.
    changed = {**layout, "sheet": {**layout["sheet"], "width": 100}}
    assert (
        client.post(SAVE, json={"project": changed, "review": report["review"]}).status_code == 409
    )
    saved = client.post("/api/projects", json=layout).json()
    assert client.get("/api/projects/" + saved["id"]).json()["data"]["sheet"] == layout["sheet"]
    file = client.post(SAVE, json={"project": layout, "review": report["review"]}).json()["file"]
    job = client.post("/api/jobs", json={"file": file["id"]}).json()
    assert client.get("/api/jobs/" + job["id"] + "/design").json()["sheet"] == layout["sheet"]
    assert client.get("/api/status").json()["machine"]["job"] is None


@pytest.mark.parametrize(
    "change",
    [
        {"width": 0},
        {"height": -1},
        {"margin": -1},
        {"margin": 30},
        {"height": True},
        {"width": "90"},
        {"width": 5001},
        {"offset": [0, 0]},
        {"allowOutside": True},
    ],
)
def test_bad_measured_dimensions_are_not_saved(client, layout, change):
    layout["sheet"].update(change)
    assert client.post("/api/projects", json=layout).status_code == 422
    assert client.post(PREVIEW, json=layout).status_code == 422
    assert client.get("/api/projects").json() == []


@pytest.mark.parametrize("change", [{"x": 4.999}, {"y": 5.1}, {"rotation": 2}, {"width": 81}])
def test_sheet_applies_to_zero_output_and_generated_artifacts(client, layout, change):
    layout["objects"][0].update(change)
    # It remains possible to save unfinished work for correction.
    assert client.post("/api/projects", json=layout).is_success
    assert client.post(PREVIEW, json=layout).json()["code"] == "sheetPaths"
    assert client.post(SAVE, json={"project": layout}).json()["code"] == "sheetPaths"
    assert client.get("/api/files").json()["total"] == 0


def test_sheet_checks_final_rounded_destination(client, layout):
    layout["sheet"]["width"] = 90.00006
    layout["objects"][0]["width"] = 80.00006
    assert client.post(PREVIEW, json=layout).json()["code"] == "sheetPaths"


def test_excess_and_translated_sheet_rejected_while_approach_can_start_outside(client, layout):
    from openlaserpi.configuration.profiles import builtin_profiles
    from openlaserpi.core import Problem

    def compiler(x):
        ctx = Context(position=(350, 230, 0), offset=(x, 0, 0))
        return Compiler(builtin_profiles()["simulator"], "simulator", ctx, 100000)

    project = Project.model_validate(layout)
    assert compiler(310).generate(project)[1]["frameBounds"] == [315, 5, 395, 55]
    for offset in (311, -1):
        with pytest.raises(Problem) as ex:
            compiler(offset).generate(project)
        assert ex.value.code == "sheetBed"
    layout["sheet"]["width"] = 401
    assert client.post(PREVIEW, json=layout).json()["code"] == "sheetBed"


def test_raster_includes_all_four_corners_and_ignores_hidden_layers(client, layout):
    layer = layout["layers"][0]
    layer["engrave"].update(operation="raster", interval=1)
    layout["objects"][0].update(
        kind="image",
        rotation=30,
        image={"rows": 2, "cols": 2, "pixels": base64.b64encode(bytes((0, 0, 0, 0))).decode()},
    )
    assert client.post(PREVIEW, json=layout).json()["code"] == "sheetPaths"
    layout["objects"][0]["rotation"] = 0
    layout["layers"].append({**layer, "id": "other", "visible": False})
    layout["objects"].append(
        {**layout["objects"][0], "id": "other_image", "layer": "other", "x": 100}
    )
    assert client.post(PREVIEW, json=layout).is_success


def test_sheet_rechecked_after_origin_change_for_files_queue_and_repeat(client, observed, layout):
    # The drawing stays well inside the work area. Only the sheet would overhang.
    layout["sheet"]["width"] = 400
    file = client.post(SAVE, json={"project": layout}).json()["file"]
    data = {"file": file["id"]}
    pending = "/api/jobs/" + client.post("/api/jobs", json=data).json()["id"]
    finished = "/api/jobs/" + client.post("/api/jobs", json=data).json()["id"]
    assert client.post(pending + "/preflight").is_success
    proof = client.post(finished + "/preflight").json()["approval"]
    assert client.post(finished + "/start", json={"approval": proof, "present": True}).is_success
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and client.get(finished).json()["state"] == "running":
        time.sleep(0.02)
    assert client.get(finished).json()["state"] == "completed"
    assert client.post("/api/machine/control", json=observed(client, "origin")).is_success
    assert client.get("/api/status").json()["machine"]["offset"][0] > 0
    for result in (
        client.get("/api/files/" + file["id"] + "/preview"),
        client.get(pending + "/preview"),
        client.post(pending + "/preflight"),
        client.post("/api/jobs", json=data),
        client.post(finished + "/repeat"),
    ):
        assert result.status_code == 409 and result.json()["code"] == "sheetBed"
    assert client.get(pending).json()["state"] == "queued"
    # Historical previews use the original origin.
    assert client.get(finished + "/preview").is_success
    assert client.get("/api/status").json()["machine"]["state"] == "idle"


@pytest.mark.parametrize("source", [{"sheet": None}, {"sheet": {"width": 1}}, "untrusted"])
def test_invalid_measured_constraints_are_rejected(source):
    from openlaserpi.core import Problem
    from openlaserpi.jobs.review import measured_sheet

    with pytest.raises(Problem) as exc:
        measured_sheet(source)
    assert exc.value.code == "integrity"
