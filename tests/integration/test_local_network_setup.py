"""Exercise the local network helper only against a private staging directory."""

import importlib.util
import os
from ipaddress import IPv4Address
from pathlib import Path
from types import SimpleNamespace

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "deployment/raspberry-pi/network.py"
ORIGINAL = """# Keep this comment
OLP_HOST=127.0.0.1
OLP_PORT=9188
OLP_SERIAL_DIAGNOSTICS=1
OLP_SERIAL_CONTROL=0
OLP_STORAGE_MB=1024
"""
LAN = ORIGINAL.replace("127.0.0.1", "0.0.0.0") + "OLP_LAN_CIDR=192.168.42.0/24\n"


@pytest.fixture
def local(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("local_network", SCRIPT)
    command = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(command)
    source = tmp_path / "server.env"
    source.write_text(ORIGINAL)
    source.chmod(0o640)
    monkeypatch.setattr(command, "ENV", source)
    system_stat = Path.lstat

    def owned(file):
        raw = system_stat(file)
        if file == source:
            return SimpleNamespace(
                st_mode=raw.st_mode, st_nlink=raw.st_nlink, st_size=raw.st_size, st_uid=0
            )
        return raw

    monkeypatch.setattr(Path, "lstat", owned)
    monkeypatch.setattr(
        command,
        "private_interfaces",
        lambda: [
            (IPv4Address("192.168.42.10"), "255.255.0.0"),
            (IPv4Address("192.168.42.11"), "255.255.255.0"),
        ],
    )
    return command


def test_lan_requires_explicit_confirmation_and_preserves_every_other_setting(
    local, tmp_path, monkeypatch, capsys
):
    monkeypatch.setattr("builtins.input", lambda _: "yes")
    with pytest.raises(SystemExit):
        local.prepare(tmp_path, True, True)
    assert not (tmp_path / "proposed").exists()
    assert "Abgebrochen" in capsys.readouterr().out
    monkeypatch.setattr("builtins.input", lambda _: "LAN")
    local.prepare(tmp_path, True, True)
    assert local.ENV.read_text() == (tmp_path / "original").read_text() == ORIGINAL
    assert (tmp_path / "proposed").read_text() == LAN
    assert (tmp_path / "urls").read_text().splitlines() == [
        "http://192.168.42.10:9188/",
        "http://192.168.42.11:9188/",
    ]
    assert "OLP_" not in capsys.readouterr().out


def test_existing_network_no_restart_and_revert_loops_back(local, tmp_path, monkeypatch):
    monkeypatch.setattr("builtins.input", lambda _: pytest.fail("No proposed change"))
    local.prepare(tmp_path, False, False)
    local.ENV.write_text(LAN)
    local.prepare(tmp_path, True, False)
    assert not (tmp_path / "proposed").exists()
    monkeypatch.setattr(
        local, "private_interfaces", lambda: pytest.fail("Local access needs no inventory")
    )
    monkeypatch.setattr("builtins.input", lambda _: "LOCAL")
    local.prepare(tmp_path, False, False)
    assert (tmp_path / "proposed").read_text() == ORIGINAL
    assert (tmp_path / "urls").read_text() == "http://127.0.0.1:9188/\n"


def test_multiple_networks_only_suggest_direct_private_ranges(local, tmp_path, monkeypatch):
    monkeypatch.setattr(
        local,
        "private_interfaces",
        lambda: [
            (IPv4Address(host), mask)
            for host, mask in (
                ("172.18.6.10", "255.255.255.248"),
                ("10.2.3.4", "255.0.0.0"),
                ("192.168.3.7", None),
                ("192.168.3.9", "invalid"),
                ("192.168.3.10", "255.255.255.255"),
                ("192.168.3.0", "255.255.255.0"),
                ("172.33.0.10", "255.255.255.0"),
                ("192.0.2.2", "255.255.255.0"),
            )
        ],
    )
    monkeypatch.setattr("builtins.input", lambda _: "3")
    with pytest.raises(SystemExit):
        local.prepare(tmp_path, True, False)
    keys = iter(("2", "LAN"))
    monkeypatch.setattr("builtins.input", lambda _: next(keys))
    local.prepare(tmp_path, True, False)
    assert (tmp_path / "proposed").read_text().endswith("OLP_LAN_CIDR=172.18.6.8/29\n")
    assert (tmp_path / "urls").read_text() == "http://172.18.6.10:9188/\n"


@pytest.mark.parametrize(
    "line",
    [
        "OLP_ORIGIN=https://private.example",
        "OLP_SECURE=1",
        "OLP_HOST=0.0.0.0",
        "OLP_PORT=9999",
        " OLP_LAN_CIDR=192.168.1.0/24",
        "OLP_LAN_CIDR=bad",
        "OLP_LOG='quoted'",
        "OLP_THEME=dark\\",
        "OLP_THEME=$(id)",
        "OLP_HOST =0.0.0.0",
    ],
)
def test_preserve_proxy_or_custom_configuration(local, tmp_path, line):
    local.ENV.write_text(ORIGINAL + line + "\n")
    with pytest.raises(ValueError):
        local.prepare(tmp_path, True, False)
    assert not (tmp_path / "proposed").exists()


def test_refuse_unsafe_file_metadata_and_links(local, tmp_path):
    local.ENV.chmod(0o660)
    with pytest.raises(ValueError):
        local.read_config(local.ENV)
    local.ENV.chmod(0o640)
    alias = tmp_path / "alias"
    os.link(local.ENV, alias)
    with pytest.raises(ValueError):
        local.read_config(local.ENV)
    local.ENV.unlink()
    local.ENV.symlink_to(alias)
    with pytest.raises(ValueError):
        local.read_config(local.ENV)
