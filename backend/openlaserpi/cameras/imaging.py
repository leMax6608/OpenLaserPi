"""Bounded capture and image math, called only on the dedicated camera worker."""

import http.client
import io
import os
import selectors
import shutil
import subprocess
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

from openlaserpi.cameras.schema import Camera, Corners
from openlaserpi.core import Problem, check
from PIL import Image, ImageDraw, ImageOps

FRAME_LIMIT = 2 * 1024**2


@dataclass(frozen=True)
class Frame:
    jpeg: bytes
    timestamp: float
    width: int
    height: int
    rectified: bytes | None = None


def network_frame(source: str) -> bytes:
    url = urlsplit(source)
    kind = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
    conn = kind(url.hostname or "", url.port, timeout=3.0)
    end = time.monotonic() + 4.0
    try:
        conn.request(
            "GET",
            url.path,
            headers={"Accept": "image/jpeg, multipart/x-mixed-replace", "Connection": "close"},
        )
        response = conn.getresponse()
        mime = response.getheader("Content-Type", "").split(";")[0].strip().lower()
        check(
            response.status == 200 and mime in ("image/jpeg", "multipart/x-mixed-replace"),
            "cameraFailed",
        )
        data = bytearray()
        start = -1
        while len(data) < FRAME_LIMIT and time.monotonic() < end:
            previous = len(data)
            block = response.read1(min(32768, FRAME_LIMIT - len(data)))
            if not block:
                break
            data.extend(block)
            if start < 0:
                start = data.find(b"\xff\xd8", max(0, previous - 1))
            if start >= 0:
                last = data.find(b"\xff\xd9", max(start + 2, previous - 1))
                if last >= 0:
                    return bytes(data[start : last + 2])
        raise Problem("cameraFailed", 503)
    finally:
        conn.close()


def command(cfg: Camera) -> list[str]:
    if cfg.provider == "usb":
        return [
            "ffmpeg",
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "video4linux2",
            "-video_size",
            f"{cfg.width}x{cfg.height}",
            "-i",
            cfg.source,
            "-frames:v",
            "1",
            "-threads",
            "1",
            "-c:v",
            "mjpeg",
            "-f",
            "image2pipe",
            "pipe:1",
        ]
    check(cfg.provider == "pi", "cameraFailed")
    return [
        "rpicam-still",
        "--nopreview",
        "--camera",
        cfg.source,
        "--width",
        str(cfg.width),
        "--height",
        str(cfg.height),
        "--timeout",
        "350",
        "--encoding",
        "jpg",
        "--output",
        "-",
    ]


def device_frame(cfg: Camera) -> bytes:
    args = command(cfg)
    check(os.name == "posix" and shutil.which(args[0]), "cameraTool", 503)
    deadline = time.monotonic() + 5
    with (
        subprocess.Popen(
            args, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdout=subprocess.PIPE
        ) as proc,
        selectors.DefaultSelector() as selector,
    ):
        assert proc.stdout is not None
        selector.register(proc.stdout, selectors.EVENT_READ)
        data = bytearray()
        try:
            while time.monotonic() < deadline and len(data) <= FRAME_LIMIT:
                if not selector.select(max(0, deadline - time.monotonic())):
                    break
                block = os.read(proc.stdout.fileno(), 32768)
                if not block:
                    check(proc.wait(timeout=0.5) == 0 and data, "cameraFailed", 503)
                    return bytes(data)
                data.extend(block)
        finally:
            if proc.poll() is None:
                proc.kill()
    raise Problem("cameraFailed", 503)


def image(data: bytes) -> Image.Image:
    check(0 < len(data) <= FRAME_LIMIT, "cameraFailed", 503)
    with Image.open(io.BytesIO(data), formats=["JPEG"]) as raw:
        check(
            raw.width * raw.height <= 6_000_000 and raw.width <= 4096 and raw.height <= 4096,
            "cameraFailed",
            503,
        )
        return raw.convert("RGB")


def chart(shape: tuple[int, int]) -> Image.Image:
    w, h = shape
    im = Image.new("RGB", shape, "#eff4f4")
    draw = ImageDraw.Draw(im)
    for i in range(1, 10):
        for j in range(1, 10):
            if (i + j) % 2:
                draw.rectangle(
                    (w * i / 11, h * j / 11, w * (i + 1) / 11, h * (j + 1) / 11), fill="#8ab6b1"
                )
    for x, y, fill in [
        (1, 1, "#d63c20"),
        (10, 1, "#2055ad"),
        (10, 10, "#086250"),
        (1, 10, "#17242b"),
    ]:
        a, b, r = x * w / 11, y * h / 11, max(3, min(w, h) // 45)
        draw.ellipse((a - r, b - r, a + r, b + r), fill=fill)
    draw.ellipse((w * 0.4, h * 0.4, w * 0.6, h * 0.6), outline="#0b4d48", width=3)
    draw.text((w // 2, h // 2), "SIM", fill="#092320", anchor="mm", font_size=max(10, w // 30))
    return im


def radial(im: Image.Image, k: float) -> Image.Image:
    if k == 0:
        return im
    cx, cy = im.width / 2, im.height / 2
    radius = cx * cx + cy * cy

    def distort(x: int, y: int) -> tuple[float, float]:
        delta = k * ((x - cx) ** 2 + (y - cy) ** 2) / radius
        return (x + delta * (x - cx), y + delta * (y - cy))

    mesh = []
    for j in range(16):
        for i in range(16):
            left, top, right, bottom = (
                i * im.width // 16,
                j * im.height // 16,
                (i + 1) * im.width // 16,
                (j + 1) * im.height // 16,
            )
            quad = (
                *distort(left, top),
                *distort(left, bottom),
                *distort(right, bottom),
                *distort(right, top),
            )
            mesh.append(((left, top, right, bottom), quad))
    return im.transform(im.size, Image.Transform.MESH, mesh, resample=Image.Resampling.BILINEAR)


def homography(corners: Corners, shape: tuple[int, int], out: tuple[int, int]) -> tuple[float, ...]:
    """Output bed rectangle to source image. Both use a top-left pixel origin."""
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = corners
    dx1, dx2, dx3 = x1 - x2, x3 - x2, x0 - x1 + x2 - x3
    dy1, dy2, dy3 = y1 - y2, y3 - y2, y0 - y1 + y2 - y3
    divisor = dx1 * dy2 - dx2 * dy1
    check(abs(divisor) > 1e-8, "calibration")
    g = (dx3 * dy2 - dx2 * dy3) / divisor
    h = (dx1 * dy3 - dx3 * dy1) / divisor
    check(min(1 + g, 1 + h, 1 + g + h) > 1e-4, "calibration")
    sw, sh = shape
    w, height = out
    return (
        (x1 - x0 + g * x1) * sw / w,
        (x3 - x0 + h * x3) * sw / height,
        x0 * sw,
        (y1 - y0 + g * y1) * sh / w,
        (y3 - y0 + h * y3) * sh / height,
        y0 * sh,
        g / w,
        h / height,
    )


def encode(im: Image.Image) -> bytes:
    out = io.BytesIO()
    im.save(out, format="JPEG", quality=82)
    check(out.tell() <= FRAME_LIMIT, "cameraFailed", 503)
    return out.getvalue()


def capture(cfg: Camera) -> Frame:
    check(cfg.enabled, "cameraOff", 409)
    try:
        if cfg.provider == "chart":
            im = chart(cfg.shape)
        else:
            data = network_frame(cfg.source) if cfg.provider == "network" else device_frame(cfg)
            im = ImageOps.contain(image(data), cfg.shape)
        im = radial(im, cfg.lens)
        if cfg.rotation:
            im = im.rotate(-cfg.rotation, expand=True)
        corrected = None
        if cfg.calibration:
            coefficients = homography(cfg.calibration.corners, im.size, im.size)
            corrected = encode(
                im.transform(
                    im.size,
                    Image.Transform.PERSPECTIVE,
                    coefficients,
                    resample=Image.Resampling.BILINEAR,
                )
            )
        return Frame(encode(im), time.time(), im.width, im.height, corrected)
    except Problem:
        raise
    except (
        OSError,
        ValueError,
        TypeError,
        ArithmeticError,
        Image.DecompressionBombError,
        subprocess.SubprocessError,
        http.client.HTTPException,
        SyntaxError,
    ) as exc:
        raise Problem("cameraFailed", 503) from exc
