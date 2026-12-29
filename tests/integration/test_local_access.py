"""Sign-in hints never infer connectivity from a request, disclose tokens or modify listeners."""

import socket
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

import pytest
from openlaserpi.core import Config
from openlaserpi.system import access

URL = "/api/system/access"


@pytest.fixture
def local(tmp_path, monkeypatch):
    cfg = Config(tmp_path, tmp_path, host="0.0.0.0", port=9876)

    def fake(**devices):
        monkeypatch.setattr(
            access.psutil,
            "net_if_stats",
            lambda: {key: SimpleNamespace(isup=key != "down") for key in devices},
        )
        monkeypatch.setattr(
            access.psutil,
            "net_if_addrs",
            lambda: {
                key: [
                    SimpleNamespace(family=socket.AF_INET, address=value, netmask="255.255.255.0")
                    for value in values
                ]
                + [SimpleNamespace(family=socket.AF_INET6, address="::1")]
                for key, values in devices.items()
            },
        )

    fake(
        eth0=["192.168.17.237", "169.254.1.1", "127.0.0.8", "192.0.2.1", "bad", "100.64.1.1"],
        wlan0=["192.168.17.236", "192.168.17.236", "172.16.0.9", "172.32.0.1", "10.0.0.3"],
        down=["10.0.0.50"],
        docker0=["172.17.0.1"],
        veth09=["172.17.0.2"],
        wg0=["10.0.0.4"],
    )
    return cfg, fake


def test_private_listener_matches_active_addresses_and_network_filter(local):
    cfg, fake = local
    assert access.local_access(cfg).addresses == [
        "http://10.0.0.3:9876/",
        "http://172.16.0.9:9876/",
        "http://192.168.17.236:9876/",
        "http://192.168.17.237:9876/",
    ]
    match = replace(cfg, host="192.168.17.236", lan_cidr="192.168.17.0/24")
    assert access.local_access(match).addresses == ["http://192.168.17.236:9876/"]
    assert access.local_access(match).filtered
    assert not access.local_access(replace(match, lan_cidr="10.0.0.0/8")).addresses
    fake(eth0=[f"172.31.0.{i}" for i in range(1, 200)])
    assert len(access.local_access(cfg).addresses) == 8


@pytest.mark.parametrize(
    ("kwargs", "mode"),
    [
        ({"host": "localhost"}, "loopback"),
        ({"host": "127.0.0.12"}, "loopback"),
        ({"host": "::1"}, "unknown"),
        ({"host": "localhost.invalid"}, "unknown"),
        ({"secure": True}, "proxy"),
        ({"public_origin": "https://private:secret@example.invalid/"}, "proxy"),
        ({"maintenance": Path("/tmp/openlaserpi-maintenance.lock")}, "container"),
        ({"port": 0}, "unknown"),
    ],
)
def test_no_guessing_or_probing(local, kwargs, mode, monkeypatch):
    cfg, _ = local
    monkeypatch.setattr(access.psutil, "net_if_addrs", lambda: pytest.fail("No inventory needed"))
    reply = access.local_access(replace(cfg, **kwargs))
    assert reply.mode == mode and not reply.addresses
    assert "secret" not in reply.model_dump_json()


def test_administrator_only_no_header_or_diagnostic_leaks(client, local, monkeypatch):
    cfg, _ = local
    service = client.app.state.service
    before = service.cfg
    monkeypatch.setattr(
        service,
        "cfg",
        replace(
            before,
            host=cfg.host,
            port=cfg.port,
            maintenance=Path("/run/openlaserpi.maintenance"),
            lan_cidr="192.168.17.0/24",
        ),
    )
    headers = {"Host": "10.0.0.111:9999", "X-Forwarded-Host": "router.invalid"}
    response = client.get(URL, headers=headers)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "mode": "lan",
        "filtered": True,
        "managed": True,
        "addresses": ["http://192.168.17.236:9876/", "http://192.168.17.237:9876/"],
    }
    assert "192.168.17" not in client.get("/api/system").text
    assert not service.auth.pairings
    for _ in range(19):
        assert client.get(URL).is_success
    assert client.get(URL).status_code == 429
    client.cookies.clear()
    assert client.get(URL).status_code == 401


def test_address_error_cannot_expose_os_details(client, monkeypatch):
    svc = client.app.state.service
    monkeypatch.setattr(svc, "cfg", replace(svc.cfg, host="0.0.0.0"))

    def fail():
        raise OSError("private network configuration")

    monkeypatch.setattr(access.psutil, "net_if_stats", fail)
    reply = client.get(URL)
    assert reply.json() == {"mode": "unknown", "filtered": False, "managed": False, "addresses": []}


def test_environment_used_by_listener_and_hints(monkeypatch):
    monkeypatch.setenv("OLP_HOST", "192.168.17.237")
    monkeypatch.setenv("OLP_PORT", "8989")
    cfg = Config.from_env()
    assert (cfg.host, cfg.port) == ("192.168.17.237", 8989)
