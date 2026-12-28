"""Exercise a new private Docker transfer package on a hosted Linux CI runner."""

import http.cookiejar
import json
import os
import secrets
import subprocess
import tempfile
import urllib.request
from pathlib import Path
from urllib.error import HTTPError

from package_container import ROOT, build, inspect, manifest


def run() -> None:
    if (
        os.getenv("GITHUB_ACTIONS") != "true"
        or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted"
        or os.getuid() == 0
    ):
        raise RuntimeError("Requires a clean hosted test runner")
    project = "openlaserpi-check-" + secrets.token_hex(6)
    arch = subprocess.check_output(["dpkg", "--print-architecture"], text=True).strip()
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "transfer"
        build(folder, arch)
        assert manifest(folder) == (folder / "SHA256SUMS").read_text()
        subprocess.run(["sha256sum", "--check", "SHA256SUMS"], cwd=folder, check=True)
        meta = json.loads((folder / "image.json").read_text())
        image = meta["tag"]
        assert (
            subprocess.run(
                ["docker", "image", "inspect", image],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            ).returncode
            != 0
        )
        subprocess.run(
            ["docker", "image", "load", "-i", str(folder / "openlaserpi.tar.gz")], check=True
        )
        assert inspect(image, arch) == meta["id"]
        # The installation and simulation must also work in a network namespace with only loopback.
        subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "--pull",
                "never",
                "--network",
                "none",
                "--read-only",
                "--tmpfs",
                "/tmp:rw,noexec,nosuid,size=48m",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges",
                # The harness creates a temporary state directory. Put it on the
                # same writable volume a deployed container uses for backups.
                "--volume",
                "/var/lib/openlaserpi",
                "--env",
                "TMPDIR=/var/lib/openlaserpi",
                "--volume",
                str(ROOT / "scripts/check_wheels.py") + ":/check.py:ro",
                "--entrypoint",
                "python",
                image,
                "/check.py",
            ],
            check=True,
            timeout=90,
        )
        compose = ["docker", "compose", "-p", project, "-f", str(folder / "compose.yaml")]

        def launch():
            subprocess.run(
                [
                    *compose,
                    "up",
                    "--no-build",
                    "--pull",
                    "never",
                    "-d",
                    "--wait",
                    "--wait-timeout",
                    "120",
                ],
                check=True,
            )
            (entry,) = json.loads(
                subprocess.check_output(
                    [
                        "docker",
                        "inspect",
                        subprocess.check_output(
                            [*compose, "ps", "-q", "openlaserpi"], text=True
                        ).strip(),
                    ]
                )
            )
            host = entry["HostConfig"]
            assert not host["Privileged"] and host["ReadonlyRootfs"]
            assert not host["Devices"] and "ALL" in host["CapDrop"]
            assert host["PortBindings"] == {
                "8787/tcp": [{"HostIp": "127.0.0.1", "HostPort": "8787"}]
            }
            assert entry["Image"] == meta["id"]

        cookies = http.cookiejar.CookieJar()
        client = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(cookies)
        )

        def call(route, data=None):
            request = urllib.request.Request(
                "http://127.0.0.1:8787/api/" + route,
                headers={"Content-Type": "application/json", "X-OpenLaserPi": "1"},
                data=None if data is None else json.dumps(data).encode(),
            )
            with client.open(request, timeout=10) as response:
                return json.load(response)

        def maintenance(mode, expected):
            action = subprocess.run(
                [
                    *compose,
                    "exec",
                    "-T",
                    "openlaserpi",
                    "python",
                    "-I",
                    "maintenance.py",
                    mode,
                    "de",
                ]
            )
            assert action.returncode == expected

        def command(name, **args):
            snapshot = call("status")
            return call(
                "machine/control",
                {
                    "action": name,
                    "epoch": snapshot["machine"]["epoch"],
                    "instance": snapshot["instance"],
                    **args,
                },
            )

        try:
            launch()
            credentials = {"name": "Test", "password": secrets.token_urlsafe(24)}
            setup = {
                **credentials,
                "language": "de",
                "mode": "simulation",
                "profile": "simulator",
                "safety": True,
            }
            assert call("health")["version"] == meta["version"]
            first = call("setup")
            assert not first["ready"] and first["codeRequired"]
            try:
                call("setup", setup)
            except HTTPError as exc:
                assert exc.code == 403
            else:
                raise RuntimeError("Missing pairing guard")
            code = subprocess.check_output(
                [
                    *compose,
                    "exec",
                    "-T",
                    "openlaserpi",
                    "cat",
                    "/var/lib/openlaserpi/private/setup-code",
                ],
                text=True,
            ).strip()
            assert call("setup", {**setup, "code": code})["role"] == "admin"
            reference = call("projects", call("studio/example"))["id"]
            command("jog", delta=50, speed=5)
            maintenance("prepare", 1)
            assert not call("health")["maintenance"]
            command("abort")
            maintenance("prepare", 0)
            assert call("health")["safe"]
            try:
                command("home")
            except HTTPError as exc:
                assert exc.code == 503
            else:
                raise RuntimeError("Maintenance accepted a movement")
            maintenance("cancel", 0)
            assert not call("health")["maintenance"]
            maintenance("prepare", 0)
            subprocess.run([*compose, "down"], check=True)
            cookies.clear()
            launch()
            assert call("setup")["ready"] and not call("health")["maintenance"]
            assert call("login", credentials)["role"] == "admin"
            assert call("projects")[0]["id"] == reference
            assert not call("jobs")["items"] and call("status")["machine"]["state"] == "idle"
            print(
                f"Verified {arch} Docker save/load, offline simulation, pairing, privilege checks and persistent volume."
            )
        finally:
            subprocess.run([*compose, "down", "-v"], check=True)
            subprocess.run(["docker", "image", "rm", "--no-prune", image], check=True)


if __name__ == "__main__":
    run()
