"""Optional drawing groups. Only geometry indexes and plain labels leave the importer."""

import re
from dataclasses import dataclass, field
from typing import Any
from xml.etree.ElementTree import Element

from PIL import ImageColor

from openlaserpi.projects.geometry import Path as Polyline

MAX_GROUPS = 32
DXF_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,47}")
COLOUR = re.compile(
    r"(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|[a-z]{1,24}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))",
    re.ASCII,
)


def ink(value: str) -> str:
    """A colour is only a grouping key. Do not retain unknown paint syntax."""
    if len(value) > 48 or not COLOUR.fullmatch(value):
        return ""
    try:
        rgb = ImageColor.getrgb(value)
    except ValueError:
        return ""
    if len(rgb) != 3 or not all(0 <= v <= 255 for v in rgb):
        return ""
    return "#" + "".join(f"{v:02X}" for v in rgb)


@dataclass(frozen=True, slots=True)
class Paint:
    stroke: str = "none"
    fill: str = "black"

    def child(self, node: Element) -> "Paint":
        def inherited(name: str, parent: str) -> str:
            raw = node.get(name)
            if raw is None:
                return parent
            if len(raw) > 48:
                return ""
            value = raw.strip().lower()
            return parent if value == "inherit" else value

        return Paint(inherited("stroke", self.stroke), inherited("fill", self.fill))

    def key(self) -> str:
        # Keep each contour once even when both paints are present.
        return ink(self.fill if self.stroke == "none" else self.stroke)


def dxf_layer(labels: list[str]) -> str:
    if not labels:
        return "0"
    if len(labels) != 1 or not DXF_NAME.fullmatch(labels[0]):
        return ""
    return labels[0]


@dataclass(slots=True)
class Groups:
    source: str
    keys: dict[str, int] = field(default_factory=dict)
    indexes: list[int] = field(default_factory=list)

    def record(self, key: str, paths: list[Polyline]) -> None:
        for path in paths:
            # normalise() drops move-only subpaths.
            if len(path) < 2 or len(self.keys) > MAX_GROUPS:
                continue
            self.indexes.append(self.keys.setdefault(key, len(self.keys)))

    def describe(self, count: int) -> dict[str, Any] | None:
        if len(self.keys) < 2:
            return None
        if len(self.keys) > MAX_GROUPS or len(self.indexes) != count or count > 5000:
            return {"source": self.source, "limit": True}
        return {"source": self.source, "labels": list(self.keys), "indexes": self.indexes}
