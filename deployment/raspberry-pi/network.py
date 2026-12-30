"""Stage an explicitly confirmed listener change for the managed service."""

import os
import re
import stat
import sys
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path

import psutil

if __name__ == "__main__":
    sys.path.insert(0, "/opt/openlaserpi/current/backend")

from openlaserpi.system.access import PRIVATE, private_interfaces  # noqa: E402

ENV = Path("/etc/openlaserpi/server.env")
HOST = "OLP_HOST"
CIDR = "OLP_LAN_CIDR"


def networks(interfaces: list[tuple[IPv4Address, str | None]]) -> dict[IPv4Network, list[str]]:
    """Suggest the directly attached subnet, at most the host's own /24."""
    result: dict[IPv4Network, list[str]] = {}
    for ip, mask in sorted(interfaces, key=lambda item: int(item[0])):
        if not mask or not any(ip in block for block in PRIVATE):
            continue
        try:
            actual = IPv4Network((ip, mask), strict=False)
        except ValueError:
            continue
        if actual.prefixlen > 30 or ip in (actual.network_address, actual.broadcast_address):
            continue
        choice = IPv4Network((ip, max(24, actual.prefixlen)), strict=False)
        if ip in (choice.network_address, choice.broadcast_address):
            continue
        if choice not in result and len(result) >= 8:
            continue
        addresses = result.setdefault(choice, [])
        if len(addresses) < 8 and str(ip) not in addresses:
            addresses.append(str(ip))
    return result


def read_config(path: Path) -> tuple[str, dict[str, str]]:
    # Accept only the installer's plain systemd assignments. Never source this file.
    metadata = path.lstat()
    if (
        not stat.S_ISREG(metadata.st_mode)
        or metadata.st_uid != 0
        or metadata.st_nlink != 1
        or metadata.st_mode & 0o7137
        or metadata.st_size > 65536
    ):
        raise ValueError
    content = path.read_bytes().decode("utf-8")
    fields: dict[str, str] = {}
    for line in content.split("\n"):
        if not line or line.startswith("#"):
            continue
        if not re.fullmatch(r"OLP_[A-Z0-9_]+=[a-zA-Z0-9_./:-]*", line):
            raise ValueError
        name, _, value = line.partition("=")
        if name in fields:
            raise ValueError
        fields[name] = value
    port = fields.get("OLP_PORT", "")
    if (
        fields.get(HOST) not in ("127.0.0.1", "0.0.0.0")
        or not re.fullmatch("[1-9][0-9]{0,4}", port)
        or int(port) > 65535
        or fields.get("OLP_SECURE", "0") != "0"
        or fields.get("OLP_ORIGIN")
    ):
        raise ValueError
    if fields.get(CIDR):
        IPv4Network(fields[CIDR])
    return content, fields


def change(content: str, network: str) -> str:
    lines = [line for line in content.rstrip("\n").split("\n") if not line.startswith(CIDR + "=")]
    host = "0.0.0.0" if network else "127.0.0.1"
    lines = [HOST + "=" + host if line.startswith(HOST + "=") else line for line in lines]
    if network:
        lines.append(CIDR + "=" + network)
    return "\n".join(lines) + "\n"


def choose(de: bool, port: str) -> tuple[str, str]:
    available = networks(private_interfaces())
    if not available:
        print("Kein aktives privates IPv4-Netz." if de else "No active private IPv4 network.")
        raise SystemExit(1)
    choices = list(available.items())
    print("Zugriff über WLAN oder LAN" if de else "Wi-Fi or Ethernet access")
    for number, (net, ips) in enumerate(choices, start=1):
        print(f"  {number}. {net}  " + "  ".join(f"http://{ip}:{port}/" for ip in ips))
    index = 0
    if len(choices) > 1:
        selection = input("Netznummer wählen > " if de else "Network number > ").strip()
        if selection not in {str(n) for n in range(1, len(choices) + 1)}:
            raise SystemExit(1)
        index = int(selection) - 1
    network, addresses = choices[index]
    print(
        f"Alle Geräte in {network} erreichen die Anmeldung. HTTP ist unverschlüsselt. "
        "Nur im vertrauenswürdigen Heimnetz verwenden. Keine Portweiterleitung."
        if de
        else f"All devices on {network} can reach sign-in. HTTP is unencrypted. "
        "Use only on a trusted network. Keep port forwarding off."
    )
    return str(network), "\n".join(f"http://{ip}:{port}/" for ip in addresses)


def prepare(folder: Path, lan: bool, de: bool) -> None:
    original, fields = read_config(ENV)
    port = fields["OLP_PORT"]
    if lan:
        network, urls = choose(de, port)
    else:
        network, urls = "", f"http://127.0.0.1:{port}/"
        print(
            "Zugriff nur noch am Pi oder per SSH-Tunnel. Der LAN-Zugang endet."
            if de
            else "Access only from the host or an SSH tunnel. LAN access will end."
        )
    if fields[HOST] == ("0.0.0.0" if lan else "127.0.0.1") and fields.get(CIDR, "") == network:
        print("Bereits eingerichtet." if de else "Already configured.")
        print(urls)
        return
    if lan and fields.get(CIDR):
        print(
            ("Bisheriges Netz wird ersetzt:" if de else "Replacing previous network:"), fields[CIDR]
        )
    word = "LAN" if lan else "LOCAL"
    print(
        "Der Dienst startet nach der Wartungsprüfung neu."
        if de
        else "The service will restart after the maintenance check."
    )
    if input(f"Mit {word} bestätigen > " if de else f"Type {word} to confirm > ").strip() != word:
        print("Abgebrochen." if de else "Cancelled.")
        raise SystemExit(1)
    for name, value in (
        ("original", original),
        ("urls", urls + "\n"),
        ("proposed", change(original, network)),
    ):
        with (folder / name).open("x", encoding="utf-8") as file:
            file.write(value)
            file.flush()
            os.fsync(file.fileno())


if __name__ == "__main__":
    if (
        len(sys.argv) != 4
        or sys.argv[2] not in ("--lan", "--local")
        or sys.argv[3] not in ("--de", "--en")
    ):
        raise SystemExit(1)
    german = sys.argv[3] == "--de"
    try:
        prepare(Path(sys.argv[1]), sys.argv[2] == "--lan", german)
    except (OSError, ValueError, psutil.Error):
        print(
            "Konfiguration nicht unterstützt. Prüfe server.env, Rechte und Proxy-Einstellungen."
            if german
            else "Unsupported configuration. Check server.env, permissions and proxy settings.",
            file=sys.stderr,
        )
        raise SystemExit(1) from None
    except (EOFError, KeyboardInterrupt):
        raise SystemExit(1) from None
