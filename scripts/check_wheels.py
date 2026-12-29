"""Exercise an offline installation using the target Python with isolated loopback."""

import http.cookiejar
import io
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from urllib.error import URLError

from PIL import Image


def exercise(listener):
    base = f"http://127.0.0.1:{listener.getsockname()[1]}/api/"
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
    )

    def call(name, data=None, content="application/json"):
        req = urllib.request.Request(
            base + name,
            data=data if data is None or isinstance(data, bytes) else json.dumps(data).encode(),
            headers={"X-OpenLaserPi": "1", "Content-Type": content},
        )
        with opener.open(req, timeout=90) as result:
            return json.load(result)

    def upload(filename, raw):
        body = (
            b'--test\r\nContent-Disposition: form-data; name="file"; filename="'
            + filename.encode("ascii")
            + b'"\r\n\r\n'
            + raw
            + b"\r\n--test--\r\n"
        )
        return call("files", body, "multipart/form-data; boundary=test")

    with tempfile.TemporaryDirectory() as state:
        env = {
            "PATH": os.environ["PATH"],
            "OLP_DATA": state,
            "PYTHONPATH": os.environ["PYTHONPATH"],
            "OLP_SERIAL_DIAGNOSTICS": "0",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        proc = subprocess.Popen(
            [sys.executable, __file__, "--serve", str(listener.fileno())],
            pass_fds=(listener.fileno(),),
            env=env,
        )
        try:
            for _ in range(600):
                if proc.poll() is not None:
                    raise RuntimeError("Server exited")
                try:
                    if call("health")["ok"]:
                        break
                except URLError:
                    time.sleep(0.25)
            else:
                raise TimeoutError("Server startup")
            admin = call(
                "setup",
                {
                    "name": "Test",
                    "password": secrets.token_urlsafe(24),
                    "language": "de",
                    "mode": "simulation",
                    "profile": "simulator",
                    "safety": True,
                },
            )
            assert admin["role"] == "admin"
            assert call("status")["machine"]["state"] == "idle"
            assert call("studio/example")["machineId"] == "simulator"
            for fmt, ext in (("JPEG", "jpg"), ("PNG", "png"), ("BMP", "bmp")):
                buf = io.BytesIO()
                Image.new("RGB", (24, 32), "white").save(buf, fmt)
                assert upload(f"test.{ext}", buf.getvalue())["id"]
            file = upload("test.gc", b"G21 G90\nM5\nG0 X2 Y2\nG1 X4 Y4 F1200 S0\nM5\nM2\n")
            route = "jobs/" + call("jobs", {"file": file["id"]})["id"]
            snapshot = call("status")
            assert snapshot["machine"]["simulation"] and snapshot["machine"]["state"] == "idle"
            ticket = call(
                route + "/preflight",
                {"instance": snapshot["instance"], "epoch": snapshot["machine"]["epoch"]},
            )
            assert ticket["preview"]["maxPower"] == 0
            call(route + "/start", {"approval": ticket["approval"], "present": True})
            for _ in range(120):
                row = call(route)
                if row["state"] == "completed":
                    break
                time.sleep(0.25)
            else:
                raise RuntimeError("Simulation did not complete")
            archive = call("system/backups", {})
            report = call("system/backups/" + archive["id"] + "/inspect", {})
            assert report["sha256"] == archive["sha256"]
            print("Offline server verified: setup, images, simulated job and encrypted backup.")
        finally:
            proc.terminate()
            proc.wait(timeout=45)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--serve":
        import uvicorn
        from openlaserpi.main import app

        sock = socket.socket(fileno=int(sys.argv[2]))
        assert sock.getsockname()[0] == "127.0.0.1"
        uvicorn.Server(uvicorn.Config(app, access_log=False, proxy_headers=False)).run(
            sockets=[sock]
        )
    else:
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            exercise(listener)
