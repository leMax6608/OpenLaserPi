"""One isolated loopback server and disposable data directory per browser test."""

import socket
import sys
import threading
from contextlib import nullcontext
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn
from openlaserpi.core import Config
from openlaserpi.main import create_app


class BrowserServer(uvicorn.Server):
    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets)
        if self.started:
            port = self.servers[0].sockets[0].getsockname()[1]
            print(f"http://127.0.0.1:{port}", flush=True)

    def watch_parent(self) -> None:
        # EOF also arrives if a Playwright worker is terminated unexpectedly.
        sys.stdin.buffer.read()
        self.should_exit = True


with_comma = sys.argv[1:] == ["--legacy-serial-fixture"]
with_activity = sys.argv[1:] == ["--activity-serial-fixture"]
with_bad_axes = sys.argv[1:] == ["--axes-serial-fixture"]
with_bad_settings = sys.argv[1:] == ["--settings-serial-fixture"]
with_rejection = sys.argv[1:] == ["--rejected-serial-fixture"]
with_serial = (
    with_rejection
    or with_activity
    or with_comma
    or with_bad_axes
    or with_bad_settings
    or sys.argv[1:] == ["--serial-fixture"]
)
with_control = sys.argv[1:] == ["--usb-fixture"]
if with_serial:
    from browser_serial import peer
if with_control:
    from browser_usb import laboratory

with (
    TemporaryDirectory(prefix="olp-browser-") as data,
    peer(
        comma=with_comma,
        activity=with_activity,
        bad_axes=with_bad_axes,
        bad_settings=with_bad_settings,
        rejected=with_rejection,
    )
    if with_serial
    else nullcontext(),
    laboratory(Path(data)) if with_control else nullcontext() as lab,
):
    web = Path(__file__).resolve().parents[1] / "frontend/dist"
    if not (web / "index.html").exists():
        raise SystemExit("Build the SPA before browser tests")
    server = BrowserServer(
        uvicorn.Config(
            create_app(
                Config(
                    Path(data),
                    web,
                    simulation_rate=8,
                    serial_enabled=with_serial or with_control,
                    serial_control=with_control,
                )
            ),
            host="127.0.0.1",
            port=0,
            proxy_headers=False,
            log_level="warning",
        )
    )
    threading.Thread(
        target=server.watch_parent if lab is None else lambda: lab.watch(server), daemon=True
    ).start()
    server.run()
