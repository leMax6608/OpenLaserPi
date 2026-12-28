"""Original test designs. Metadata is never authoritative for geometry."""

import io

import pytest
from openlaserpi.core import Problem
from openlaserpi.gcode.model import Context
from openlaserpi.gcode.parser import parse
from openlaserpi.gcode.preview import preview

PROGRAM = "G21 G90 G0 X4 Y7\nM4 S21\nG91 G1 X2 F800\nG1 Y3 S99 F340\nM5\n"
HEADER = "; LightBurn 1.4.00\n; GRBL device profile, user origin\n; Bounds: X30 Y20 to X32 Y23\n"


def inspect(text: str, ctx=Context()):
    return preview(io.StringIO(text), ctx)


def test_header_claim_and_validated_path_are_distinct():
    text = HEADER + PROGRAM
    result = inspect(text, Context(offset=(10, 5, 0)))
    assert result["markBounds"] == [14, 12, 16, 15]
    assert result["program"] == {
        "header": {
            "name": "LightBurn",
            "version": "1.4.00",
            "origin": "user",
            "bounds": [30, 20, 32, 23],
        },
        "startDependent": False,
        "units": "mm",
        "distance": "mixed",
        "markFeed": [340, 800],
        "markS": [21, 99],
        "modes": [4],
        "air": False,
    }
    assert [b.code for b in parse(io.StringIO(text), Context())] == [
        b.code for b in parse(io.StringIO(PROGRAM), Context())
    ]


@pytest.mark.parametrize(
    ("h", "origin"),
    [
        ("current position", "current"),
        ("absolute coords", "absolute"),
        ("user origin", "user"),
        ("custom", "unknown"),
    ],
)
def test_origin_hints_have_no_modal_effect(h, origin):
    text = HEADER.replace("user origin", h) + PROGRAM
    data = inspect(text)
    assert data["program"]["header"]["origin"] == origin
    for key in ("markBounds", "bounds", "seconds", "burn", "total", "travel", "segments"):
        assert data[key] == inspect(PROGRAM)[key]


@pytest.mark.parametrize(
    "h",
    [
        HEADER * 2,
        "; LightBurn 1.2.3<script>\n",
        "; LightBurn 3\n",
        "; secret\n" * 16 + HEADER,
        "G90\n" + HEADER,
        "; LightBurn 1.2.3\n; GRBL device profile, absolute coords\n; GRBL device profile, current position\n",
        "; LightBurn 1.2.3\n; Bounds: X0Y0 to X1Y1\n; Bounds: X0Y0 to X2Y1\n",
    ],
)
def test_unknown_or_ambiguous_names_do_not_leak(h):
    assert inspect(h + PROGRAM)["program"]["header"] is None


def test_program_observations_do_not_sample_or_miscount_unpowered_travel():
    text = "G20 G91 G00 X1\nM8 M4 S123\nG01 Y1 F2\nM5\nG21 G90 G0 X25 Y25 S950\nM3 S452 G1 X26 F1000\nM5 M9\n"
    report = preview(io.StringIO(text), Context(), 1)
    assert report["sampled"]
    program = report["program"]
    assert program["air"] and program["startDependent"]
    assert program["units"] == "mixed" and program["distance"] == "mixed"
    assert program["markFeed"] == [50.8, 1000] and program["markS"] == [123, 452]
    assert program["modes"] == [3, 4]


@pytest.mark.parametrize(
    ("code", "dependent"),
    [
        ("G90 G0 X2 Y2\nG91 G1 X2", False),
        ("G90 G0 X2\nG91 G1 X2", True),
        ("G90 G0 X2\nG0 Y2\nG91 G1 X2", False),
        ("G90 G1 X2 Y2", True),
        ("G91 G0 X2\nG1 X1 Y2", True),
        ("G90 G0 X0 Y0\nG1 X2 Y2", False),
        ("G90 G0 X2 Y2\nG3 X2 I1", False),
    ],
)
def test_unresolved_start_axes_are_conservative(code, dependent):
    assert inspect("G21 M4 S15 F200\n" + code + "\nM5")["program"]["startDependent"] is dependent


def test_channels_are_optional_labels_only():
    data = inspect("; Layer C02\nG21 G91 G0 X5\n; Layer C03\nG0 Y10\n; Layer C04<script>\nG0 Y5")
    assert (
        data["program"]["modes"] == []
        and data["program"]["markS"] is None
        and data["program"]["markFeed"] is None
    )
    assert data["layers"] == ["C02", "C03"] and [s[-1] for s in data["segments"]] == [0, 1, 1]
    with pytest.raises(Problem, match="bounds"):
        inspect(HEADER + "G21 G90 G0 X501\nM5")


def test_bounds_header_is_optional_and_cannot_include_floating_overflow():
    for item in [
        "X0 Y0 to X-1 Y0",
        "X0 Y0 to X1e9 Y3",
        "X1 Y1 to XNaN Y2",
        "X1 Y2 to X999999999 Y2",
    ]:
        result = inspect("; LightBurn 1.3.01\n; Bounds: " + item + "\n" + PROGRAM)
        assert result["program"]["header"]["bounds"] is None
