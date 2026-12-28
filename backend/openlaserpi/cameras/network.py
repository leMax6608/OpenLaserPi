"""Read the first complete JPEG from a validated private camera URL."""

import http.client
import re
import socket
import threading
import time
from contextlib import suppress
from urllib.parse import urlsplit

from openlaserpi.core import Problem, check

FRAME_LIMIT = 2 * 1024**2
PREAMBLE_LIMIT = 8192
DEADLINE = 4.0
# Entropy-coded scans escape FF as FF 00. Skip fill and restart markers as well.
SCAN_MARKER = re.compile(rb"\xff[^\x00\xff\xd0-\xd7]")


class JpegBoundary:
    """Track ITU-T T.81 Annex B segments, including split headers and progressive scans.

    Metadata segments can contain an entire thumbnail with its own EOI. Only
    accept the outer end marker. Pillow still validates and decodes that frame.
    """

    def __init__(self) -> None:
        self.start = -1
        self.offset = 0
        self.scan = False
        self.seen_scan = False
        self.segments = 0

    def complete(self, buf: bytearray) -> bytes | None:
        if self.start < 0:
            self.start = buf.find(b"\xff\xd8", self.offset)
            if self.start < 0:
                check(len(buf) <= PREAMBLE_LIMIT + 1, "cameraFailed", 503)
                self.offset = max(0, len(buf) - 1)
                return None
            check(self.start <= PREAMBLE_LIMIT, "cameraFailed", 503)
            self.offset = self.start + 2
        while self.offset + 1 < len(buf):
            if self.scan:
                marker = SCAN_MARKER.search(buf, self.offset)
                if marker is None:
                    self.offset = len(buf) - 1
                    return None
                self.offset = marker.start()
                self.scan = False
            pos = self.offset
            check(buf[pos] == 0xFF, "cameraFailed", 503)
            code = buf[pos + 1]
            if code == 0xFF:
                self.segments += 1
                check(self.segments <= 4096, "cameraFailed", 503)
                self.offset += 1
                continue
            if code == 0xD9:
                check(self.seen_scan, "cameraFailed", 503)
                return bytes(memoryview(buf)[self.start : pos + 2])
            check(code >= 0xC0 and not 0xD0 <= code <= 0xD8, "cameraFailed", 503)
            if pos + 4 > len(buf):
                return None
            size = int.from_bytes(buf[pos + 2 : pos + 4], "big")
            self.segments += 1
            check(size >= 2 and self.segments <= 4096, "cameraFailed", 503)
            self.offset = pos + 2 + size
            self.scan = code == 0xDA
            self.seen_scan |= self.scan
        return None


def read_jpeg(response: http.client.HTTPResponse, end: float) -> bytes:
    mime = response.getheader("Content-Type", "").split(";")[0].strip().lower()
    check(
        response.status == 200 and mime in ("image/jpeg", "multipart/x-mixed-replace"),
        "cameraFailed",
        503,
    )
    data = bytearray()
    boundary = JpegBoundary()
    while len(data) < FRAME_LIMIT and time.monotonic() < end:
        block = response.read1(min(32768, FRAME_LIMIT - len(data)))
        if not block:
            break
        data.extend(block)
        result = boundary.complete(data)
        if result is not None and time.monotonic() < end:
            return result
    raise Problem("cameraFailed", 503)


def interrupt(stream: socket.socket) -> None:
    with suppress(OSError):
        stream.shutdown(socket.SHUT_RDWR)


def network_frame(source: str) -> bytes:
    url = urlsplit(source)
    kind = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
    end = time.monotonic() + DEADLINE
    conn = kind(url.hostname or "", url.port, timeout=min(3.0, DEADLINE))
    try:
        conn.connect()
        if conn.sock is None or time.monotonic() >= end:
            raise Problem("cameraFailed", 503)
        # A socket timeout alone bounds inactivity, not time spent on a partial
        # response header. Retain the socket even if getresponse detaches it.
        guard = threading.Timer(end - time.monotonic(), interrupt, args=(conn.sock,))
        guard.daemon = True
        guard.start()
        try:
            conn.request(
                "GET",
                url.path,
                headers={"Accept": "image/jpeg, multipart/x-mixed-replace", "Connection": "close"},
            )
            with conn.getresponse() as response:
                return read_jpeg(response, end)
        finally:
            guard.cancel()
            guard.join()
    finally:
        conn.close()
