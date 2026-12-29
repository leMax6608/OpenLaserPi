"""Geometric containment is checked at the same precision as emitted points."""

from itertools import permutations

import pytest
from openlaserpi.configuration.profiles import builtin_profiles
from openlaserpi.core import Problem
from openlaserpi.gcode.model import Context
from openlaserpi.materials.schema import Process
from openlaserpi.projects.compiler import Compiler
from openlaserpi.projects.cut_order import Budget, depths, plan
from openlaserpi.projects.schema import Layer, Project, Shape


def square(a, b):
    return [(a, a), (b, a), (b, b), (a, b), (a, a)]


def box(name="outer", x=5, y=5, w=100, **kw):
    return Shape(id=name, name=name, kind="rect", x=x, y=y, width=w, height=w, layer="cut", **kw)


def layer(**kw):
    return Layer(
        id="cut",
        name="Face",
        insideFirst=True,
        process="cut",
        cut=Process(operation="cut", power=20, speed=600, **kw),
        engrave=Process(operation="line", power=5, speed=1300),
    )


def compile_layer(items, layer_spec):
    design = Project(
        version=1, name="Nesting", machineId="simulator", objects=items, layers=[layer_spec]
    )
    code, report = Compiler(
        builtin_profiles()["simulator"], "simulator", Context(), 1000000
    ).generate(design)
    commands = [line for line in code.decode().splitlines() if not line.startswith(";")]
    assert len(commands) == report["total"]
    return commands, report


def test_containment_is_independent_of_entry_order_and_winding():
    paths = [square(0, 20), square(2, 17)[::-1], square(8, 9), square(25, 33)]
    for seq in permutations(range(4)):
        assert depths([paths[k] for k in seq], Budget()) == [[0, 1, 2, 0][k] for k in seq]


def test_bounding_box_is_not_containment():
    elbow = [(0, 0), (10, 0), (10, 2), (2, 2), (2, 10), (0, 10), (0, 0)]
    inside = [(0.5, 5), (1, 5), (1, 9), (0.5, 5)]
    # Include a vertex lying on the same scan line as a concave corner.
    aligned = [(0.5, 2), (1, 1), (1, 3), (0.5, 2)]
    assert depths([elbow, square(5, 9), inside, aligned], Budget()) == [0, 0, 1, 1]


@pytest.mark.parametrize(
    "paths",
    [
        [square(1, 10), square(10, 12)],
        [square(1, 8), square(2, 9)],
        [square(1, 8), square(1, 8)[::-1]],
        [square(1, 8), square(1.00001, 7)],
        [[(0, 0), (1, 1), (1, 1), (1, 0), (0, 0)]],
        [[(0, 0), (6, 3), (0, 4), (2, 0), (0, 0)]],
        [[(0, 0), (1, 1), (2, 2), (0, 0)]],
        [[(0, 0), (5, 0), (4, 0), (5, 5), (0, 0)]],
        [[(0, 0), (4, 0), (4, 4), (2, 0), (0, 5), (0, 0)]],
        [[(0, 0), (2, 0), (2, 2), (0, 0), (0, 4), (0, 0)]],
    ],
)
def test_touch_cross_overlap_and_collapse_are_ambiguous(paths):
    with pytest.raises(Problem, match="cutAmbiguous"):
        depths(paths, Budget())


def test_collinear_continuation_and_close_distinct_contours_are_valid():
    base = [(0, 0), (1, 0), (2, 0), (4, 0), (4, 4), (0, 4), (0, 0)]
    assert depths([base, square(0.0001, 3.9999)], Budget()) == [0, 1]


def test_open_and_over_budget_paths_are_rejected():
    with pytest.raises(Problem, match="cutClosed"):
        depths([square(0, 2)[:-1]], Budget())
    with pytest.raises(Problem, match="cutComplex"):
        depths([square(i * 2, i * 2 + 1) for i in range(2001)], Budget())
    with pytest.raises(Problem, match="cutComplex"):
        depths([square(0, 200), square(1, 199)], Budget(3))


def test_inner_contour_finishes_every_pass_before_outer_with_its_own_air_and_speed():
    outer = box()
    inside = box(
        "center",
        45,
        45,
        20,
        mirrorY=True,
        rotation=90,
        override=Process(operation="cut", power=12.5, speed=1300, air=True, passes=2),
    )
    code, report = compile_layer([outer, inside], layer())
    order = report["cutSequence"]
    assert [(row["object"], row["depth"], row["passes"]) for row in order] == [
        ("center", 1, 2),
        ("outer", 0, 1),
    ]
    first, second = order
    first_moves = code[first["first"] - 1 : first["last"]]
    second_moves = code[second["first"] - 1 : second["last"]]
    assert sum(line.endswith("F1300 S125") for line in first_moves) == 8
    assert sum(line.endswith("F600 S200") for line in second_moves) == 4
    assert code[first["first"] - 2] == "M8" and code[first["last"]] == "M9"
    assert first_moves[0].startswith("G0 ") and first_moves[-1] == "M5 S0"
    assert sum(line == "M8" for line in code) == 1
    assert second_moves[0] == "G0 X5 Y5 S0"
    assert code.index("M9") < code.index(second_moves[0])


def test_transformed_import_with_three_nested_subpaths_keeps_ids_and_process_order():
    shape = box(rotation=27, mirrorX=True, x=60, y=60)
    shape.kind = "path"
    shape.paths = [square(0, 1), square(0.4, 0.6), square(0.2, 0.8)]
    _, report = compile_layer([shape], layer(optimize=True, passes=2))
    assert [(c["contour"], c["depth"], c["passes"]) for c in report["cutSequence"]] == [
        (2, 2, 2),
        (3, 1, 2),
        (1, 0, 2),
    ]
    assert len(report["segments"]) >= 24


def test_equal_depth_respects_manual_order_or_explicit_travel_optimization():
    items = [box(), box("far", 85, 85, 5), box("near", 10, 10, 5)]
    for optimize, expected in [(False, ["far", "near", "outer"]), (True, ["near", "far", "outer"])]:
        cuts = list(plan(layer(optimize=optimize), items, (0, 0), Budget()))
        assert [c.object_id for _, c in cuts] == expected


def test_opt_in_is_layer_specific_and_never_implicitly_moves_engraving():
    layer_spec = layer()
    outer = box()
    line = box("line", 10, 10, 5, override=layer_spec.engrave)
    with pytest.raises(Problem, match="cutLayer"):
        compile_layer([outer, line], layer_spec)
    layer_spec.insideFirst = False
    code, report = compile_layer([outer, line], layer_spec)
    assert "cutSequence" not in report and code[2] == "G0 X5 Y5 S0"
    layer_spec.insideFirst = True
    layer_spec.process = "engrave"
    assert "cutSequence" not in compile_layer([line], layer_spec)[1]
