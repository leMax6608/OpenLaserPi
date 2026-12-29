"""Local sign-in hints. No requests, host headers, advertising or configuration writes."""

import socket
from ipaddress import IPv4Address, IPv4Network, ip_network
from pathlib import Path
from typing import Literal

import psutil
from pydantic import BaseModel

from openlaserpi.core import Config

PRIVATE = tuple(IPv4Network(s) for s in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
VIRTUAL = ("docker", "veth", "br-", "virbr", "podman", "utun", "tun", "tap", "tailscale", "wg")


class Access(BaseModel):
    mode: Literal["lan", "loopback", "proxy", "container", "unknown"]
    filtered: bool
    managed: bool
    addresses: list[str] = []


def private_interfaces() -> list[tuple[IPv4Address, str | None]]:
    """Only enumerate active local IPv4 interfaces. Never call DNS or probe peers."""
    stats = psutil.net_if_stats()
    found = []
    for name, entries in psutil.net_if_addrs().items():
        if name.lower().startswith(VIRTUAL) or name not in stats or not stats[name].isup:
            continue
        for entry in entries:
            if entry.family != socket.AF_INET:
                continue
            try:
                ip = IPv4Address(entry.address)
            except ValueError:
                continue
            if any(ip in block for block in PRIVATE):
                found.append((ip, entry.netmask))
    return found


def local_access(cfg: Config) -> Access:
    """Only suggest private IPv4 addresses for a matching HTTP listener."""
    result = Access(
        mode="unknown",
        filtered=bool(cfg.lan_cidr),
        managed=cfg.maintenance == Path("/run/openlaserpi.maintenance"),
    )
    if cfg.secure or cfg.public_origin:
        result.mode = "proxy"
        return result
    if cfg.maintenance == Path("/tmp/openlaserpi-maintenance.lock"):
        result.mode = "container"
        return result
    if cfg.host == "localhost":
        result.mode = "loopback"
        return result
    try:
        bind = IPv4Address(cfg.host)
        if bind.is_loopback:
            result.mode = "loopback"
            return result
        if not 1 <= cfg.port <= 65535:
            return result
        allowed = ip_network(cfg.lan_cidr) if cfg.lan_cidr else None
        found = {
            ip
            for ip, _ in private_interfaces()
            if (bind.is_unspecified or ip == bind) and (allowed is None or ip in allowed)
        }
        result.mode = "lan"
        result.addresses = [f"http://{ip}:{cfg.port}/" for ip in sorted(found)[:8]]
    except (ValueError, OSError, psutil.Error):
        # Do not expose host interface names or system errors to the web client.
        pass
    return result
