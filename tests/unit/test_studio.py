import base64
import io
from pathlib import Path

import pytest
from openlaserpi.configuration.profiles import builtin_profiles
from openlaserpi.core import Problem
from openlaserpi.gcode.model import Context
from openlaserpi.materials.schema import Process
from openlaserpi.projects.compiler import Compiler, pattern, processed_image, pwm
from openlaserpi.projects.geometry import scanlines, transform
from openlaserpi.projects.paths import text_paths
from openlaserpi.projects.schema import Layer, Pattern, Project, Raster, Shape
from openlaserpi.projects.vector import convert
from PIL import Image
from pydantic import ValidationError

FIX = Path(__file__).parents[1] / "fixtures"


def mixed():
    a = Layer(
        id="cut",
        name="A",
        process="cut",
        cut=Process(operation="cut", power=30, speed=10, unit="mm/s"),
        engrave=Process(operation="line", power=8, speed=1500),
    )
    b = a.model_copy(update={"id": "mark", "name": "B", "process": "engrave"})
    box = Shape(id="o", name="Box", kind="rect", x=5, y=6, width=2, height=4, layer="cut")
    segment = Shape(
        id="b",
        name="Line",
        kind="line",
        x=10,
        y=10,
        width=4,
        height=2,
        layer="mark",
        mirrorX=True,
        mirrorY=True,
    )
    return Project(
        version=1,
        name="Example",
        machineId="simulator",
        unit="in",
        layers=[a, b],
        objects=[segment, box],
    )


def build(project, ctx=Context()):
    return Compiler(builtin_profiles()["simulator"], "simulator", ctx, 1000000).generate(project)


def test_deterministic_mixed_units_and_z_order():
    program, report = build(mixed())
    assert program == (FIX / "mixed.gcode").read_bytes()
    assert report["layers"] == ["1 A", "2 B"]
    assert report["markBounds"] == [5, 6, 14, 12]
    assert report["segments"][-1][4:6] == [8, 1500]
    assert build(mixed())[0] == program
    assert pwm(50, 255) == 128 and pwm(100, 255) == 255 and pwm(0, 1000) == 0


def test_reorder_hide_mirror_rotate_and_passes():
    p = mixed()
    p.layers.reverse()
    p.layers[1].visible = False
    s = p.objects[0]
    s.rotation = 90
    assert transform(s, (0, 0)) == pytest.approx((11, 13))
    assert transform(s, (1, 1)) == pytest.approx((13, 9))
    s.override = Process(operation="line", passes=2, power=25, speed=900, air=True)
    data, report = build(p)
    assert data.count(b"F900 S250") == 2
    assert report["layers"] == ["1 B"]
    assert data.index(b"M8") < data.index(b"M4") < data.index(b"M9")
    assert report["markBounds"] == pytest.approx([11, 9, 13, 13])


def test_nonzero_origin_and_bounds():
    p = mixed()
    assert build(p, Context(offset=(1, 2, 0)))[1]["markBounds"] == [6, 8, 15, 14]
    with pytest.raises(Problem, match="bounds"):
        build(p, Context(offset=(390, 0, 0)))


def test_even_odd_fill_keeps_holes():
    a = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]
    b = [(2, 2), (8, 2), (8, 8), (2, 8), (2, 2)]
    lines = list(scanlines([a, b], 2))
    assert [(0, 3), (2, 3)] in lines and [(8, 3), (10, 3)] in lines
    assert [(0, 3), (10, 3)] not in lines
    with pytest.raises(Problem, match="openPath"):
        list(scanlines([a[:-1]], 1))


def test_fill_engrave_and_optimized_order():
    p = mixed()
    p.objects = p.objects[1:]
    p.layers[0].process = "engrave"
    p.layers[0].engrave = Process(
        operation="fill", speed=850, power=50, interval=1, direction="alternate"
    )
    code, report = build(p)
    assert code.count(b"F850 S500") == 4
    assert report["burn"] == 8
    p.layers[0].engrave.optimize = True
    p.objects.insert(0, p.objects[0].model_copy(update={"x": 120, "id": "far"}))
    assert build(p)[0].split(b"G0 ")[1].startswith(b"X5 ")


def test_pixels_power_raster_and_dither():
    image = Raster(
        rows=2, cols=3, pixels=base64.b64encode(bytes([0, 127, 255, 255, 0, 255])).decode()
    )
    p = mixed()
    p.layers[0].process = "engrave"
    proc = Process(operation="raster", speed=420, power=50, interval=1, direction="alternate")
    p.layers[0].engrave = proc
    p.objects = [
        Shape(
            id="map",
            kind="image",
            image=image,
            name="Map",
            layer="cut",
            x=2,
            y=2,
            width=3,
            height=2,
        )
    ]
    program, report = build(p)
    assert b"G1 X3 Y3.5 F420 S500" in program
    assert b"G1 X4 Y3.5 F420 S251" in program
    assert b"G0 X5 Y2.5 S0" in program
    assert report["maxPower"] == 500 and report["burn"] == 3
    for mode in ("dither", "threshold"):
        proc.mode = mode
        assert set(processed_image(image, 3, 2, proc).tobytes()) == {0, 255}
    p.objects[0].rotation = 90
    assert build(p)[1]["bounds"] != report["bounds"]


def test_pattern_cells_validate_independently():
    spec = Pattern(
        name="test",
        type="matrix",
        columns=3,
        rows=2,
        cell=3,
        x=1,
        y=1,
        speedEnd=900,
        powerEnd=20,
        process=Process(operation="cut", power=10, speed=600),
    )
    p = pattern(spec, "simulator")
    assert [o.override.power for o in p.objects] == [10, 15, 20, 10, 15, 20]
    assert p.objects[-1].override.speed == 900
    assert build(p)[1]["burn"] == 72
    spec.type = "passes"
    assert [o.override.passes for o in pattern(spec, "simulator").objects[:3]] == [1, 2, 3]
    spec.x = 399
    with pytest.raises(Problem, match="bounds"):
        build(pattern(spec, "simulator"))


def test_trusted_outline_and_font_fallback():
    glyph = text_paths("ÄÖÜ ß")
    assert glyph["ratio"] > 1 and len(glyph["paths"]) > 6
    with pytest.raises(Problem, match="font"):
        text_paths("🎨")


@pytest.mark.parametrize(
    "filename,dimensions", [("outline.svg", (60, 30)), ("inch.dxf", (50.8, 25.4))]
)
def test_design_import(filename, dimensions):
    result = convert(filename, (FIX / filename).read_bytes())
    assert (result["width"], result["height"]) == pytest.approx(dimensions)
    assert len(result["paths"][0]) >= 4


def test_svg_arc_and_transform():
    geometry = convert(
        "test.svg",
        b'<svg width="20mm" height="20mm" viewBox="0 0 20 20"><path transform="rotate(90)" d="M0 10 A10 10 0 0 1 20 10"/></svg>',
    )
    assert geometry["width"] == pytest.approx(10, abs=0.05)
    assert geometry["height"] == pytest.approx(20)


@pytest.mark.parametrize("image_format", ["PNG", "BMP", "JPEG"])
def test_raster_import(image_format):
    b = io.BytesIO()
    Image.new("RGB", (4, 3), "black").save(b, format=image_format)
    r = convert("test." + image_format.lower(), b.getvalue())
    assert r["kind"] == "image" and r["image"]["rows"] == 3
    assert base64.b64decode(r["image"]["pixels"]) == bytes(12)


def test_invalid_schema_or_capabilities():
    p = mixed()
    p.objects[0].layer = "deleted"
    with pytest.raises(ValidationError):
        Project.model_validate(p.model_dump())
    for item in (
        {"power": 101},
        {"speed": 0},
        {"passes": 0},
        {"interval": 0},
        {"power": float("inf")},
    ):
        with pytest.raises(ValidationError):
            Process.model_validate({"operation": "line", "power": 0, "speed": 1200, **item})
    with pytest.raises(Problem, match="profileMismatch"):
        Process(operation="cut", speed=100, power=0, protocol="grbl").verify(
            builtin_profiles()["simulator"], "simulator"
        )


def test_unitless_dxf_needs_explicit_choice():
    raw = (FIX / "inch.dxf").read_bytes().replace(b"70\n1\n0\nENDSEC", b"70\n0\n0\nENDSEC")
    with pytest.raises(Problem, match="dxfUnits"):
        convert("test.dxf", raw)
    assert convert("test.dxf", raw, "mm")["width"] == 2


def test_pwm_half_steps_match_the_editor():
    for step in range(1000):
        assert pwm((step + 0.5) / 10, 1000) == step + 1
    assert pwm(16.15, 1000) == 162
    assert pwm(16.149999999999995, 1000) == 161
    assert pwm(1e-7, 65535) == 0
    assert pwm(100, 65535) == 65535


def test_grouped_svg_keeps_one_copy_of_each_transformed_subpath():
    drawing = b"""<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <g transform="translate(2 10)" stroke="#fa0" fill="#222">
        <path d="M1 2 H3 M6 7 V8 M1 2"/>
        <g stroke="inherit"><rect x="4" y="6" width="70" height="33"/></g>
        <circle stroke="none" fill="blue" cx="16" cy="12" r="2"/>
        <path stroke="rgb(255, 170, 0)" d="M5 5 L20 20"/>
        <path visibility="hidden" stroke="red" d="M3 9 L4 4"/>
        <g display="none"><path stroke="green" d="M3 9 L4 4"/></g>
      </g>
      <path fill="#00F" d="M7 7 L8 8"/>
      <path d="M3 3 V7"/>
    </svg>"""
    result = convert("demo.svg", drawing, layers=True)
    assert result.pop("groups") == {
        "source": "svg",
        "labels": ["#FFAA00", "#0000FF", "#000000"],
        "indexes": [0, 0, 0, 1, 0, 1, 2],
    }
    assert result == convert("demo.svg", drawing)


def test_svg_groups_are_bounded_and_do_not_return_untrusted_paint():
    def grouped(*colors):
        drawing = (
            "<svg>"
            + "".join(f'<path stroke="{color}" d="M0 0 H10"/>' for color in colors)
            + "</svg>"
        )
        return convert("demo.svg", drawing.encode(), layers=True)

    assert "groups" not in grouped("red", "#FF0000", "#F00")
    assert grouped("red", "bad-hint", "rgb(0,999,1)", "A" * 60)["groups"] == {
        "source": "svg",
        "labels": ["#FF0000", ""],
        "indexes": [0, 1, 1, 1],
    }
    assert grouped(*(f"#{i:06x}" for i in range(33)))["groups"] == {
        "source": "svg",
        "limit": True,
    }
    with pytest.raises(Problem, match="unsafeDesign"):
        grouped("red", "url(https://example.invalid/x)")


def test_grouped_dxf_uses_only_valid_entity_layer_names_and_preserves_units():
    raw = (FIX / "inch.dxf").read_bytes()
    lines = b"".join(
        b"0\nLINE\n8\n" + label + b"\n10\n0\n20\n0\n11\n2\n21\n1\n"
        for label in (b"Contour-2 (A)", b"etch", b"etch", b"<script>", b"0")
    )
    drawing = raw.replace(b"0\nENDSEC\n0\nEOF", lines + b"0\nENDSEC\n0\nEOF")
    result = convert("test.dxf", drawing, layers=True)
    assert result.pop("groups") == {
        "source": "dxf",
        "labels": ["0", "Contour-2 (A)", "etch", ""],
        "indexes": [0, 1, 2, 2, 3, 0],
    }
    assert result == convert("test.dxf", drawing)
    assert result["width"] == pytest.approx(50.8)
    with pytest.raises(Problem, match="dxfUnits"):
        convert("test.dxf", drawing.replace(b"70\n1\n0\nENDSEC", b"70\n0\n0\nENDSEC"), layers=True)
