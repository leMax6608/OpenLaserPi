"""Read bounded windows from immutable job and file content, never a serial port."""

import io
from itertools import islice
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from openlaserpi.core import check
from openlaserpi.gcode.parser import MAX_BLOCKS
from openlaserpi.jobs.library import FORBIDDEN, Library

PAGE = 15
MAX_LINES = MAX_BLOCKS * 2


class SourceQuery(BaseModel):
    # Literal leading and trailing spaces are significant in search text.
    model_config = ConfigDict(extra="forbid", strict=True)
    hash: str = Field(pattern=r"^[a-f0-9]{64}$")
    line: int = Field(default=1, ge=1, le=MAX_LINES)
    mode: Literal["seek", "find", "next", "previous"] = "seek"
    text: str = Field(default="", max_length=80, pattern=r"^[\x20-\x7e\t]*$")


def excerpt(library: Library, query: SourceQuery) -> dict[str, Any]:
    """Two forward passes on one verified handle, independent of file size in RAM."""
    needle = query.text.upper()
    check(bool(needle.strip()) == (query.mode != "seek"), "invalid")
    first = after = before = last = None
    count = hits = 0
    with (
        library.verified(query.hash) as source,
        io.TextIOWrapper(source, encoding="ascii", newline=None) as stream,
    ):
        for count, raw in enumerate(iter(lambda: stream.readline(4097), ""), 1):
            check(
                count <= MAX_LINES and len(raw) <= 4096 and not FORBIDDEN.search(raw), "integrity"
            )
            if not needle or needle not in raw.upper():
                continue
            hits += 1
            last = (count, hits)
            first = first or last
            if count > query.line:
                after = after or last
            if count < query.line:
                before = last

        check(1 <= query.line <= count, "sourceLine")
        wrapped = False
        selected = None
        if query.mode == "find":
            selected = first
        elif query.mode == "next":
            selected = after or first
            wrapped = bool(hits and not after)
        elif query.mode == "previous":
            selected = before or last
            wrapped = bool(hits and not before)
        line, index = selected or (query.line, 0)
        start = max(1, min(line - PAGE // 2, count - PAGE + 1))
        stream.seek(0)
        # Keep blank lines and tabs. Newline separators are represented by
        # row boundaries, using the same universal newline rules as preflight.
        lines = [
            raw.removesuffix("\n")
            for raw in islice(iter(lambda: stream.readline(4097), ""), start - 1, start - 1 + PAGE)
        ]
        check(len(lines) == min(PAGE, count), "integrity")
        return {
            "hash": query.hash,
            "line": line,
            "first": start,
            "total": count,
            "lines": lines,
            "hits": hits,
            "match": index,
            "wrapped": wrapped,
        }
