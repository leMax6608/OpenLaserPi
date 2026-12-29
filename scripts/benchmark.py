"""Reproducible, isolated simulator measurements. No host or device argument."""

import argparse
import gzip
import json
import math
import platform
import secrets
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit

import psutil

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024**2
clock = time.perf_counter


class Loopback:
    def __init__(self, address: str):
        parsed = urlsplit(address)
        if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not parsed.port:
            raise ValueError("Invalid benchmark host")
        self.port = parsed.port
        self.cookie = ""

    def api(self, route: str, data: bytes | dict | None = None, kind="application/json"):
        client = HTTPConnection("127.0.0.1", self.port, timeout=180)
        headers = {"X-OpenLaserPi": "1", "Cookie": self.cookie, "Content-Type": kind}
        body = json.dumps(data).encode() if isinstance(data, dict) else data
        try:
            client.request("GET" if data is None else "POST", "/api/" + route, body, headers)
            result = client.getresponse()
            if result.status != 200:
                raise RuntimeError(f"Unexpected {result.status} during {route}")
            if route == "setup":
                self.cookie = result.getheader("set-cookie").split(";", 1)[0]
            return json.loads(result.read())
        finally:
            client.close()

    def first_load(self, root: Path) -> dict[str, int]:
        """Read the entry and static imports over HTTP, excluding on-demand pages and fonts."""
        directory = root / "frontend/dist"
        manifest = json.loads((directory / "bundle.json").read_text())
        pending = ["index.html"]
        names = set()
        while pending:
            info = manifest[pending.pop()]
            if info["file"] in names:
                continue
            names.update([info["file"], *info.get("css", [])])
            pending.extend(info.get("imports", []))
        encoded = decoded = cached = 0
        with closing(HTTPConnection("127.0.0.1", self.port, timeout=10)) as client:
            for name in sorted(names):
                if not name.startswith("assets/") or "/" in name[7:] or ".." in name:
                    raise RuntimeError("Unexpected public asset path")
                client.request("GET", "/" + name, headers={"Accept-Encoding": "gzip"})
                response = client.getresponse()
                wire = response.read()
                body = (
                    gzip.decompress(wire)
                    if response.getheader("content-encoding") == "gzip"
                    else wire
                )
                if response.status != 200 or body != (directory / name).read_bytes():
                    raise RuntimeError("Web asset mismatch")
                encoded += len(wire)
                decoded += len(body)
                cached += "immutable" in response.getheader("cache-control", "")
        return {
            "files": len(names),
            "bodyBytes": decoded,
            "wireBytes": encoded,
            "immutable": cached,
        }

    def upload(self, moves: int) -> str:
        # Alternate one millimetre either way. No power, no jog or job start.
        program = b"G90 G21\nM5 S0\n" + b"G0 X1\nG0 X0\n" * (moves // 2)
        boundary = secrets.token_hex(12)
        body = (
            (
                f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="benchmark.nc"\r\n'
                "Content-Type: application/octet-stream\r\n\r\n"
            ).encode()
            + program
            + f"\r\n--{boundary}--\r\n".encode()
        )
        record = self.api("files", body, "multipart/form-data; boundary=" + boundary)
        return self.api("jobs", {"file": record["id"]})["id"]


def measure(proc: subprocess.Popen, start: float, idle: float, moves: int) -> dict:
    assert proc.stdout
    server = Loopback(proc.stdout.readline().strip())
    version = server.api("health")["version"]
    startup = clock() - start
    sample = measure_preflight(server, psutil.Process(proc.pid), idle, moves, ROOT)
    sample.update(version=version, startupToHealthMs=round(startup * 1000))
    return sample


def measure_preflight(
    server: Loopback, process: psutil.Process, idle: float, moves: int, root: Path
) -> dict:
    """Run on a disposable empty simulator after its separate startup checks."""
    process.cpu_percent()
    time.sleep(idle)
    cpu = process.cpu_percent()
    resident = process.memory_info().rss
    server.api(
        "setup",
        {
            "name": "Measurement",
            "language": "en",
            "password": secrets.token_urlsafe(24),
            "profile": "simulator",
            "mode": "simulation",
            "safety": True,
        },
    )
    machine = server.api("status")["machine"]
    if not machine["simulation"] or machine["state"] != "idle":
        raise RuntimeError("Unexpected environment")
    job = server.upload(moves)
    latencies = []
    peak = process.memory_info().rss
    with ThreadPoolExecutor(max_workers=1) as pool:

        def check():
            started = clock()
            report = server.api(f"jobs/{job}/preflight", b"")["preview"]
            return report, clock() - started

        result = pool.submit(check)
        while not result.done():
            started = clock()
            if server.api("status")["machine"]["job"] is not None:
                raise RuntimeError("Unexpected execution")
            latencies.append((clock() - started) * 1000)
            peak = max(peak, process.memory_info().rss)
            # Bound traffic even on slow devices.
            time.sleep(0.025 if len(latencies) < 250 else 0.25)
        report, duration = result.result()
    if report["total"] != moves + 2 or report["burn"] or not latencies:
        raise RuntimeError("Invalid benchmark output")
    peak = max(peak, process.memory_info().rss)
    return {
        "platform": platform.system() + " " + platform.release(),
        "arch": platform.machine(),
        "python": platform.python_version(),
        "logicalCpus": psutil.cpu_count(),
        "idleSeconds": idle,
        "idleCpuPercent": cpu,
        "idleRssMiB": round(resident / MIB, 1),
        "blocks": report["total"],
        "displaySegments": len(report["segments"]),
        "preflightSeconds": round(duration, 3),
        "sampledPeakRssMiB": round(peak / MIB, 1),
        "statusRequests": len(latencies),
        "statusMedianMs": round(median(latencies), 2),
        "statusP95Ms": round(sorted(latencies)[math.ceil(len(latencies) * 0.95) - 1], 2),
        "statusWorstMs": round(max(latencies), 2),
        "firstLoad": server.first_load(root),
        "jsGzipKiB": round(
            sum(
                len(gzip.compress(p.read_bytes(), compresslevel=6))
                for p in (root / "frontend/dist/assets").glob("*.js")
            )
            / 1024,
            1,
        ),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--moves", type=int, default=60000)
    parser.add_argument("--idle", type=int, default=10)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if not (1000 <= args.moves <= 249998 and args.moves % 2 == 0 and 1 <= args.idle <= 600):
        parser.error(
            "Use an even number of moves from 1000 to 249998 and an idle interval of 1–600 seconds."
        )
    start = clock()
    with subprocess.Popen(
        [sys.executable, str(ROOT / "scripts/browser_server.py")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
        cwd=ROOT,
    ) as proc:
        try:
            report = measure(proc, start, args.idle, args.moves)
        finally:
            assert proc.stdin
            proc.stdin.close()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.terminate()
                proc.wait(timeout=10)
        if proc.returncode:
            raise RuntimeError("Benchmark server did not shut down cleanly")
    text = json.dumps(report, indent=2)
    if args.output:
        args.output.parent.mkdir(exist_ok=True, parents=True)
        args.output.write_text(text + "\n", encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
