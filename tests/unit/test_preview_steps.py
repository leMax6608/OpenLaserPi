"""A sampled toolpath must not invent continuity or hide effective output."""

import io

import pytest
from openlaserpi.core import Problem
from openlaserpi.gcode.model import Context
from openlaserpi.gcode.parser import parse
from openlaserpi.gcode.preview import preview

PROGRAM = """; heading
G21 G90
G0 X15 Y10
M8 M4 S250

G3 X5 Y10 I-5 J0 F600
G1 X4 S100
S0 X3
M5 M9
G4 P0.75
G0 X40 Y20
G4 P2
M2
"""


def test_trace_carries_real_line_numbers_effective_motion_and_program_time():
    p = preview(io.StringIO(PROGRAM), Context())
    blocks = list(parse(io.StringIO(PROGRAM), Context()))
    assert not p["sampled"]
    assert p["segmentCount"] == len(p["segments"]) == len(p["trace"])
    assert [row[0] for row in p["trace"]][-3:] == [7, 8, 11]
    assert p["trace"][0][2:] == [0, 5, 0, False, 1, 1]
    assert p["trace"][1][2:6] == [250, 4, 3, True]
    assert p["trace"][-3][2:] == [100, 4, 1, True, 1, 1]
    assert p["trace"][-2][2:] == [0, 4, 1, True, 1, 1]
    assert p["trace"][-1][2:] == [0, 5, 0, False, 1, 1]
    assert p["trace"][-1][1] == pytest.approx(p["seconds"] - 2, abs=0.00051)
    for segment, (line, end, pwm, spindle, motion, air, part, length) in zip(
        p["segments"], p["trace"], strict=True
    ):
        ordinal = segment[6]
        block = blocks[ordinal - 1]
        assert (block.number, block.pwm, block.spindle, block.motion, block.air) == (
            line,
            pwm,
            spindle,
            motion,
            air,
        )
        assert segment[:2] == pytest.approx(block.position((part - 1) / length)[:2], abs=0.000051)
        assert segment[2:4] == pytest.approx(block.position(part / length)[:2], abs=0.000051)
        assert end == pytest.approx(
            sum(b.duration for b in blocks[: ordinal - 1]) + block.duration * part / length,
            abs=0.000001,
        )


@pytest.mark.parametrize("limit", [1, 2, 3, 4, 5, 10, 23, 127, 254, 512])
def test_sample_stride_remains_exact_across_lines_long_arcs_and_comments(limit):
    text = (
        "G90 G21 G0 X395 Y200\n"
        + ("M4\nG3 X395 I-195 F500 S50\nM5\n; break\nG4 P0.1\n" * 4)
        + "G0 X4 Y4\nG0 Y1\nM2\n"
    )
    full = preview(io.StringIO(text), Context())
    small = preview(io.StringIO(text), Context(), limit)
    assert small["sampled"] and len(small["segments"]) <= limit
    assert len(small["segments"]) == len(small["trace"])
    for key in (
        "bounds",
        "markBounds",
        "total",
        "burn",
        "travel",
        "seconds",
        "segmentCount",
        "program",
    ):
        assert small[key] == full[key]
    pairs = list(zip(full["segments"], full["trace"], strict=True))
    positions = [
        pairs.index((a, b)) for a, b in zip(small["segments"], small["trace"], strict=True)
    ]
    assert positions == sorted(set(positions)) and positions[-1] == len(pairs) - 1
    if limit > 1:
        assert positions[0] == 0


def test_sample_preserves_nonzero_low_duty_cycle_and_validates_remainder():
    text = "G21 G90\nG1 X1 M4 F100 S1\nM5\n"
    cfg = Context(power=100000)
    p = preview(io.StringIO(text), cfg, 1)
    assert p["segments"][0][4] == 0.001 and p["trace"][0][2] == 1
    with pytest.raises(Problem, match="bounds"):
        preview(io.StringIO(text + "G0 X999\nG0 X3\n"), cfg, 1)
    with pytest.raises(ValueError):
        preview(io.StringIO(text), cfg, 0)
