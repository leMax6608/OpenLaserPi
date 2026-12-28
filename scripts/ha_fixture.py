"""Launch a temporary real publisher for the Home Assistant container test."""

import json
import os
import secrets
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

from check_workshop import IP, ORIGIN, Proxy, configure, launch

BRIDGE = Path("/bridge")


def main():
    if os.getuid() == 0 or Path.cwd() != Path("/src") or not BRIDGE.is_dir():
        raise SystemExit("Use the disposable workshop test container")
    from openlaserpi.integrations.mqtt import SENSORS

    os.umask(0o077)
    with tempfile.TemporaryDirectory() as work, ExitStack() as stack:
        folder = Path(work)
        password = secrets.token_urlsafe(24)
        cert = configure(folder, password)
        # This second listener is loopback-only inside an isolated network namespace.
        with (folder / "broker.conf").open("a") as out:
            out.write("listener 18884 127.0.0.1\n")
        with (folder / "acl").open("a") as out:
            out.write("topic write homeassistant/status\n")
        launch(stack, folder, ["/usr/sbin/mosquitto", "-c", "broker.conf"], 18884)
        server = launch(
            stack,
            folder,
            [sys.executable, "-m", "openlaserpi.main"],
            8787,
            OLP_HOST=IP,
            OLP_SECURE="1",
            OLP_ORIGIN=ORIGIN,
            OLP_SERIAL_DIAGNOSTICS="0",
            OLP_DATA=str(folder / "data"),
            SSL_CERT_FILE=str(cert),
        )
        launch(
            stack,
            folder,
            [
                "/usr/sbin/nginx",
                "-p",
                work + "/",
                "-c",
                "nginx.conf",
                "-g",
                "daemon off;",
                "-e",
                "stderr",
            ],
            8443,
        )
        proxy = Proxy(cert)
        pairing = folder / "data/private/setup-code"
        proxy.request(
            "/api/setup",
            "POST",
            {
                "name": "Test",
                "password": secrets.token_urlsafe(24),
                "profile": "simulator",
                "language": "de",
                "mode": "simulation",
                "safety": True,
                "code": pairing.read_text(),
            },
        )
        route = "/api/integrations/mqtt"
        config = {
            "enabled": True,
            "tls": True,
            "host": IP,
            "port": 18883,
            "username": "publish",
            "period": 1,
        }
        details = proxy.request(route, "PUT", {"config": config, "password": password})
        for _ in range(60):
            if proxy.request(route)["connected"]:
                break
            time.sleep(0.25)
        else:
            raise TimeoutError("Publisher did not connect")
        setup = BRIDGE / "fixture"
        setup.write_text(
            json.dumps({"id": details["id"], "fields": sorted(SENSORS), "password": password})
        )
        setup.rename(BRIDGE / "ready")
        for _ in range(600):
            if (BRIDGE / "disconnect").exists():
                server.kill()
                server.wait(timeout=10)
                time.sleep(45)
                return
            time.sleep(0.25)
        raise TimeoutError("No Home Assistant result")


if __name__ == "__main__":
    main()
