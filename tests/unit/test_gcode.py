import io
import math

import pytest
from openlaserpi.core import Problem
from openlaserpi.gcode.model import Context
from openlaserpi.gcode.parser import parse
from openlaserpi.gcode.preview import preview


def run(program, ctx=Context()):
    return list(parse(io.StringIO(program), ctx))


def test_units_offsets_power_modality_and_air():
    ctx = Context(position=(20, 15, 0), offset=(5, 4, 0))
    blocks = run(
        "g20 g90 g54\nG0X1Y1 (travel)\nM4 S250 M8\nG01 X2 F20\nG91 G21 X-5\nG0 Y1\nM5 M9\nM2", ctx
    )
    assert blocks[1].end == pytest.approx((30.4, 29.4, 0))
    assert blocks[3].feed == 508
    assert blocks[3].pwm == 250 and blocks[3].air
    assert blocks[4].feed == 508 and blocks[4].end[0] == pytest.approx(50.8)
    assert blocks[5].pwm == 0
    assert not blocks[-1].air


@pytest.mark.parametrize(
    "bad,why",
    [
        ("G0 X1", "missingMode"),
        ("G21 G0 X1", "missingMode"),
        ("G21 G90 X1", "missingMode"),
        ("G21 G90 G1 X1", "feed"),
        ("G21 G90 G1 X1 F7000", "feed"),
        ("G21 G90 G1 X-1 F10", "bounds"),
        ("G21 G90 G0 Y401", "bounds"),
        ("G90 G21 G0 X5 S1001", "power"),
        ("G90 G21 G0 X5 S-1", "power"),
        ("G90 G21 G0 X5 X0", "modal"),
        ("G90 G21 G0 G1 X5", "modal"),
        ("G90 G21 G0 X5\nM3 S10", "unsafeEnd"),
        ("G90 G21 G0 X5\nM8", "unsafeEnd"),
        ("G90 G21 G0 X5\nM2\nG0 X0", "afterEnd"),
        ("G21 G90 G0 X1\nG2 X2 I1 F120", "arc"),
        ("G90 G21 G0 X5\nG2 X7 R1 J0 F120", "arc"),
        ("G90 G21 G0 X5\nM4\nG4 P0.1", "dwell"),
        ("G90 G21 F100 G3 X10 I5", "bounds"),
        ("G90 G21 G0 X1\nG92 X0", "unsupported"),
        ("$H", "syntax"),
        ("M5\n; M3", "noMotion"),
        ("G0XNaN", "syntax"),
        ("G90 G21 G0 X5\x18", "syntax"),
        ("G20 G90 G0 X1\nG28", "unsupported"),
        ("G21 G90 G1 X0 Y5 F100 Z-1", "unsupported"),
        ("G21 G90 G0 X5\nM30\n%", "afterEnd"),
    ],
)
def test_rejections_include_source_line(bad, why):
    with pytest.raises(Problem, match=why) as exc:
        run(bad)
    assert exc.value.context["line"] >= 1


def test_air_requires_capability():
    with pytest.raises(Problem, match="capability"):
        run("G90 G21 G0 X2\nM8\nM9", Context(air=False))


def test_arc_extrema_full_circle_and_length():
    p = preview(io.StringIO("G21 G90 G0 X40 Y20\nM4 S200\nG3 I-10 J0 F600\nM5"), Context())
    assert p["markBounds"] == pytest.approx([20, 10, 40, 30])
    assert p["burn"] == pytest.approx(math.tau * 10, abs=0.001)
    assert p["segments"][-1][2:4] == [40, 20]


@pytest.mark.parametrize("direction", [2, 3])
@pytest.mark.parametrize("radius", [10, -10])
def test_signed_radius(direction, radius):
    arc = run(f"G21 G90 G0 X50 Y50\nG{direction} X60 Y50 F100 R{radius}")[1].arc
    assert arc.at(1) == pytest.approx((60, 50))
    assert (arc.sweep < 0) == (direction == 2)
    assert (abs(arc.sweep) > math.pi) == (radius < 0)


def test_sampling_does_not_skip_checks():
    program = "G90 G21\n" + "G0 X1\nG0 X2\n" * 100
    p = preview(io.StringIO(program), Context(), limit=10)
    assert p["sampled"] and len(p["segments"]) <= 10 and p["total"] == 201
    with pytest.raises(Problem, match="bounds"):
        preview(io.StringIO(program + "G0 X401"), Context(), limit=10)


def test_clockwise_positive_half_circle_at_lower_edge():
    block = run("G90 G21 F100 G2 X10 I5")[0]
    assert block.position(0.5) == pytest.approx((5, 5, 0))
