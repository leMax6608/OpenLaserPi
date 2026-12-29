"""Only an unaltered two-dimensional job can use its completed parser pass."""

import io
from dataclasses import FrozenInstanceError, replace

import pytest
from openlaserpi.core import Problem, digest
from openlaserpi.gcode.inspection import CheckedProgram, inspect_program
from openlaserpi.gcode.model import Context, Resolution
from openlaserpi.machine.operations import Operation, Permit

CTX = Context(position=(2.0, 2.0, 0.0), physical=Resolution(-400, -400, 80, 80, 6000))
DATA = b"G21 G90 G17 G94 G54\nM5 S0\nG0 X3 Y3 S0\nM4 S0\nG1 X4 Y3 F600 S10\nM5 S0\nM2\n"


def review(data=DATA):
    return inspect_program(io.BytesIO(data), digest(data), CTX)


def op(data=DATA):
    proof, _ = review(data)
    return Operation(
        "job",
        Permit(10, 3),
        CTX,
        data,
        digest(data),
        proof.count,
        proof.marks is not None,
        program=proof,
    )


@pytest.mark.parametrize("sep", [b"\r\n", b"\n", b"\r"])
@pytest.mark.parametrize("ending", [False, True])
def test_digest_covers_comments_newlines_and_missing_final_terminator(sep, ending):
    data = b"; preflight" + sep + sep.join(DATA.splitlines()) + (sep if ending else b"")
    checked, report = review(data)
    assert checked.context == CTX and checked.count == 7
    assert checked.bounds == (2, 2, 4, 3) and checked.marks == (3, 3, 4, 3)
    report["markBounds"].clear()
    report["total"] = 0
    assert checked.marks == (3, 3, 4, 3) and checked.count == 7
    assert checked.checksum == digest(data)
    assert not hasattr(checked, "content")
    tx = op(data)
    tx.verify(lambda: None)
    assert [b.number for b in tx.blocks(lambda: None)] == list(range(2, 9))


@pytest.mark.parametrize(
    "patch",
    [
        dict(kind="jog"),
        dict(count=6),
        dict(emitting=False),
        dict(checksum=digest(b"other")),
        dict(context=replace(CTX, position=(1, 1, 0))),
        dict(context=replace(CTX, offset=(0, -1, 0))),
        dict(context=replace(CTX, power=500)),
        dict(context=replace(CTX, feed=300)),
        dict(context=replace(CTX, physical=None)),
        dict(context=replace(CTX, physical=replace(CTX.physical, target="different"))),
        dict(content=DATA.replace(b"S10", b"S15")),
        dict(content=DATA + b"; edited", checksum=digest(DATA + b"; edited")),
        dict(content=bytearray(DATA)),
    ],
)
def test_post_review_substitution_never_gets_a_fast_path(patch):
    with pytest.raises(Problem, match="integrity"):
        replace(op(), **patch).verify(lambda: None)


def test_no_public_constructor_from_preview_numbers():
    with pytest.raises(Problem, match="integrity"):
        CheckedProgram(
            None, CTX, digest(DATA), 7, 1.0, (0.0, 0.0, 1.0, 1.0), None, (0.0, 0.0, 1.0, 1.0), 0.0
        )
    checked, _ = review()
    with pytest.raises(FrozenInstanceError):
        checked.seconds = 10
    with pytest.raises(ValueError):
        replace(checked, count=1)
    with pytest.raises(Problem, match="integrity"):
        inspect_program(io.BytesIO(DATA), digest(DATA + b" "), CTX)
    with pytest.raises(Problem, match="unsafeState"):
        inspect_program(io.BytesIO(DATA), digest(DATA), Context())


@pytest.mark.parametrize(
    "suffix,error",
    [
        (b"M3 S10", "usbSubset"),
        (b"G1 X900 Y2 F600 S0", "bounds"),
        (b"G1 X4 Y3 S200", "usbSubset"),
        (b"\x80", "syntax"),
        (b";" + b"r" * 4096, "limit"),
    ],
)
def test_any_invalid_tail_prevents_preflight(suffix, error):
    with pytest.raises(Problem, match=error):
        review(DATA[:-3] + suffix)


def test_large_hashes_are_interruptible_and_never_accepted_partially():
    tx = op(b"; line\n" * 90000 + DATA)
    count = 0

    def pulse():
        nonlocal count
        count += 1
        if count == 2:
            raise Problem("abortRequested")

    with pytest.raises(Problem, match="abortRequested"):
        tx.verify(pulse)
    assert count == 2


def test_zero_power_outline_excludes_approach_without_claiming_emission():
    checked, report = review(DATA.replace(b"S10", b"S0"))
    assert checked.bounds == (2, 2, 4, 3)
    assert checked.frame == (3, 3, 4, 3)
    assert checked.marks is None and report["markBounds"] is None
    assert report["frameBounds"] == [3, 3, 4, 3] and report["burn"] == 0
