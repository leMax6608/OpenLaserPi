"""Preview useful artwork while keeping all sizes independent of work area."""

import base64
import json
from pathlib import Path

import pytest
from openlaserpi.projects import thumbnail
from openlaserpi.projects.thumbnail import HEIGHT, WIDTH, render_project
from PIL import ImageChops

SAMPLE = Path(__file__).parents[2] / "examples/compass.openlaserpi.json"


def drawing(*objects: dict) -> dict:
    project = json.loads(SAMPLE.read_bytes())
    layer = project["layers"][0]
    project["layers"] = [layer]
    project["objects"] = [
        dict(
            id=f"o{i}", layer=layer["id"], name="Motif", x=1, y=2, width=20, height=20, kind="rect"
        )
        | obj
        for i, obj in enumerate(objects)
    ]
    return project


def test_empty_hidden_and_excluded_geometry():
    assert render_project(json.dumps(drawing())) is None
    d = drawing({"kind": "ellipse"})
    first = render_project(json.dumps(d))
    assert first.size == (WIDTH, HEIGHT)
    d["layers"].append({**d["layers"][0], "id": "hidden", "visible": False})
    d["objects"].append({**d["objects"][0], "id": "other", "x": 5000, "layer": "hidden"})
    second = render_project(json.dumps(d))
    assert ImageChops.difference(first, second).getbbox() is None
    d["layers"][0]["visible"] = False
    assert render_project(json.dumps(d)) is None


def test_cut_override_and_negative_work_position_keep_direction():
    d = drawing({"kind": "line", "x": -500, "y": -900})
    plain = render_project(json.dumps(d))
    # Work Y increases upwards. Only the bottom-left sample is on the line.
    r, g, _ = plain.getpixel((78, 102))
    assert r < g
    assert plain.getpixel((78, 42)) == plain.getpixel((0, 0))
    d["objects"][0].update(override=d["layers"][0]["cut"], mirrorY=True)
    flipped = render_project(json.dumps(d))
    r, g, _ = flipped.getpixel((78, 42))
    assert r > g
    assert flipped.getpixel((78, 102)) == flipped.getpixel((0, 0))


def raster(**transform) -> dict:
    pixels = base64.b64encode(bytes((0, 255, 255, 255))).decode()
    return dict(kind="image", image={"cols": 2, "rows": 2, "pixels": pixels}, **transform)


@pytest.mark.parametrize(
    ("transform", "dark"),
    [
        ({}, (66, 30)),
        ({"mirrorX": True}, (150, 30)),
        ({"rotation": 90}, (66, 114)),
        ({"rotation": 90, "mirrorX": True}, (66, 30)),
        ({"mirrorY": True, "rotation": -90}, (66, 30)),
    ],
)
def test_embedded_rasters_follow_workspace_axes(transform, dark):
    image = render_project(json.dumps(drawing(raster(**transform))))
    for point in [(66, 30), (150, 30), (66, 114), (150, 114)]:
        assert (image.getpixel(point)[0] < 30) == (point == dark)


def test_full_size_repeated_image_does_not_allocate_unbounded_tiles(monkeypatch):
    def fail(*args):
        pytest.fail("A preview over the budget must stop before any raster work")

    monkeypatch.setattr(thumbnail, "_raster", fail)
    assert render_project(json.dumps(drawing(*[raster()] * 100))) is None


def test_bound_long_thin_diagonal_and_large_ellipse():
    d = drawing(
        raster(width=4900, height=0.00001, rotation=45),
        {"kind": "ellipse", "width": 5000, "height": 1200},
    )
    assert render_project(json.dumps(d)).size == (WIDTH, HEIGHT)
