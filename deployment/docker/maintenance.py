"""Set the temporary maintenance guard only inside a running Compose container."""

import http.client
import json
import os
import stat
import sys
from pathlib import Path

GUARD = Path("/tmp/openlaserpi-maintenance.lock")
BODY = b"OpenLaserPi local Compose maintenance v1"
MESSAGES = {
    "usage": (
        "Use prepare or cancel, optionally followed by de or en.",
        "Nutze prepare oder cancel, optional gefolgt von de oder en.",
    ),
    "unknown": (
        "Cannot verify the service. Do not stop or replace it.",
        "Dienst nicht überprüfbar. Nicht anhalten oder ersetzen.",
    ),
    "busy": (
        "Maintenance refused. Check the idle simulator, diagnostics, recordings and ongoing writes.",
        "Wartung abgelehnt. Prüfe den Ruhezustand des Simulators, Diagnose, Aufnahmen und laufende Schreibvorgänge.",
    ),
    "ready": (
        "Maintenance active. The idle service is ready for an immediate shutdown.",
        "Wartung aktiv. Der Dienst ist im Ruhezustand und kann jetzt angehalten werden.",
    ),
    "cancel": ("Maintenance cancelled.", "Wartung abgebrochen."),
    "exists": (
        "Another maintenance request exists. Inspect it before using cancel.",
        "Es liegt bereits eine Wartungsanforderung vor. Prüfe sie vor dem Abbruch mit cancel.",
    ),
}


def authorized() -> bool:
    return os.getenv("OLP_MAINTENANCE") == str(GUARD) and os.getuid() == 11073


def remove_owned() -> None:
    info = GUARD.lstat()
    if (
        not stat.S_ISREG(info.st_mode)
        or info.st_uid != os.getuid()
        or info.st_size != len(BODY)
        or GUARD.read_bytes() != BODY
    ):
        raise ValueError("Unexpected maintenance marker")
    GUARD.unlink()


def status(port: int):
    if not 1 <= port <= 65535:
        raise ValueError("Invalid port")
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=6)
    try:
        client.request("GET", "/api/health")
        response = client.getresponse()
        if response.status != 200:
            raise OSError("Unhealthy service")
        data = json.loads(response.read(4096))
        if not isinstance(data, dict):
            raise ValueError("Unexpected response")
        return data
    finally:
        client.close()


def execute(mode: str) -> str:
    if not authorized():
        return "unknown"
    if mode == "cancel":
        remove_owned()
        return "cancel"
    if mode != "prepare":
        return "usage"
    try:
        with GUARD.open("xb") as marker:
            marker.write(BODY)
    except FileExistsError:
        return "exists"
    approved = False
    try:
        health = status(int(os.getenv("OLP_PORT", "8787")))
        if health.get("ok") is not True or health.get("maintenance") is not True:
            return "unknown"
        if health.get("safe") is not True:
            return "busy"
        approved = True
        return "ready"
    finally:
        if not approved:
            remove_owned()


def run(args: list[str]) -> int:
    language = args[1] if len(args) == 2 else "en"
    try:
        result = execute(args[0]) if 1 <= len(args) <= 2 and language in {"de", "en"} else "usage"
    except (OSError, ValueError, TypeError, http.client.HTTPException, RecursionError):
        result = "unknown"
    print(MESSAGES[result][int(language == "de")])
    return 0 if result in ("cancel", "ready") else 1


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
