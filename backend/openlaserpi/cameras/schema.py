"""Camera settings are explicit, bounded and disabled by default."""

import math
import re
from ipaddress import ip_address, ip_network
from typing import Annotated, Literal
from urllib.parse import urlsplit

from openlaserpi.configuration.profiles import Name
from openlaserpi.core import Model
from pydantic import Field, model_validator

PixelCount = Annotated[int, Field(strict=True, ge=1, le=4096)]
Resolution = tuple[PixelCount, PixelCount]
Coordinate = Annotated[float, Field(strict=True, ge=0, le=1)]
Corner = tuple[Coordinate, Coordinate]
Corners = tuple[Corner, Corner, Corner, Corner]
LAN = tuple(map(ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7")))


class Calibration(Model):
    corners: Corners
    inputSize: Resolution | None = None

    @model_validator(mode="after")
    def convex(self):
        points = self.corners
        for i in range(4):
            a, b, c = points[i], points[(i + 1) % 4], points[(i + 2) % 4]
            cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
            if cross < 0.035 or math.dist(a, b) < 0.08:
                raise ValueError("Select ordered corners of a convex quadrilateral")
        return self


class Camera(Model):
    version: Literal[1] = 1
    name: Name
    enabled: bool = False
    provider: Literal["chart", "usb", "pi", "network"]
    source: str = Field(default="", max_length=200)
    width: int = Field(default=640, ge=160, le=1920)
    height: int = Field(default=480, ge=120, le=1080)
    fps: float = Field(default=1, ge=0.2, le=4)
    rotation: Literal[0, 90, 180, 270] = 0
    lens: float = Field(default=0, ge=-0.3, le=0.3)
    dashboard: bool = False
    snapshots: bool = False
    interval: int = Field(default=0, ge=0, le=600)
    calibration: Calibration | None = None

    @model_validator(mode="after")
    def address(self):
        if self.interval and self.interval < 5:
            raise ValueError("Timelapse interval is too short")
        if self.provider == "network":
            url = urlsplit(self.source)
            if (
                url.scheme not in ("http", "https")
                or not url.hostname
                or url.username is not None
                or url.password is not None
                or url.query
                or url.fragment
                or "%" in self.source
                or not re.fullmatch(r"/[A-Za-z0-9._/-]*", url.path)
                or ".." in url.path
                or url.port == 0
                or not any(ip_address(url.hostname) in subnet for subnet in LAN)
            ):
                raise ValueError("Use a private numeric LAN address and a simple image path")
        elif self.provider == "usb":
            if not re.fullmatch(r"/dev/video[0-9]{1,3}", self.source):
                raise ValueError("Use a Linux video device")
        elif self.provider == "pi":
            if self.source not in ("0", "1", "2", "3"):
                raise ValueError("Use a camera index")
        elif self.source:
            raise ValueError("The simulation chart has no device")
        return self

    @property
    def shape(self) -> tuple[int, int]:
        return self.width, self.height

    @property
    def stale_after(self) -> float:
        return max(8, 3 / self.fps)
