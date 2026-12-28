"""Print selected telemetry from a trusted local OpenLaserPi server or SSH tunnel."""

import argparse
import getpass
import json
import re
import sys

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect


def monitor(port: int, token: str, count: int) -> None:
    if not 0 < port <= 65535 or not 1 <= count <= 86400:
        raise ValueError("Invalid port or count")
    if not re.fullmatch(r"olp_[a-zA-Z0-9_-]{43}", token):
        raise ValueError("Invalid token format")
    with connect(
        f"ws://127.0.0.1:{port}/api/events",
        additional_headers={"Authorization": "Bearer " + token},
        proxy=None,
        open_timeout=5,
        close_timeout=2,
        max_queue=2,
    ) as stream:
        last = -1
        instance = None
        for _ in range(count):
            frame = json.loads(stream.recv(timeout=4.5))
            if instance is None:
                instance = frame["instance"]
            if instance != frame["instance"] or frame["sequence"] <= last:
                raise ValueError("Out-of-order status")
            last = frame["sequence"]
            machine = frame["machine"]
            job = machine["job"] or {}
            print(
                json.dumps(
                    {
                        "time": frame["time"],
                        "simulation": machine["simulation"],
                        "state": machine["state"],
                        "fault": machine["fault"],
                        "progress": job.get("progress"),
                        "eta": job.get("eta"),
                        "host_cpu": frame["host"].get("cpu"),
                    }
                ),
                flush=True,
            )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=8787, type=int)
    parser.add_argument("--count", default=5, type=int)
    args = parser.parse_args()
    if not sys.stdin.isatty():
        print("Run this example in a private interactive terminal.", file=sys.stderr)
        return 2
    try:
        monitor(args.port, getpass.getpass("Read-only token: "), args.count)
    except (OSError, ValueError, TypeError, KeyError, WebSocketException):
        print("Status unknown. Check the trusted local connection and token.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
