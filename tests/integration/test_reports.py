from pathlib import Path

import pytest
from openlaserpi.controllers.reports import review
from openlaserpi.core import Problem

GRBL = "[VER:1.1h.20190825:board-name]\n[OPT:V,15,128]\nok\n$30=1000\n$32=1\n$130=120.5\nok"
MARLIN = "FIRMWARE_NAME:Marlin 2.1.2.5 MACHINE_TYPE:private UUID:device-id\nCap:ARCS:1\nCap:SDCARD:0\nCap:MOTION_MODES:0\nok"


def test_minimal_marlin_summary():
    assert review(MARLIN) == {
        "protocol": "marlin",
        "version": "2.1.2.5",
        "capabilities": {"ARCS": True, "MOTION_MODES": False},
        "settings": {},
    }


def test_grbl_family_records_without_raw_fields():
    assert review(GRBL) == {
        "protocol": "grbl",
        "version": "1.1h.20190825",
        "settings": {30: 1000, 32: 1, 130: 120.5},
        "capabilities": {},
    }
    assert review("[FIRMWARE:grblHAL]\n[VER:1.1f.20260101:module]")["protocol"] == "grblhal"
    assert review("[VER:3.7.0:FluidNC]\nok")["protocol"] == "fluidnc"


@pytest.mark.parametrize(
    "data",
    [
        "",
        "FIRMWARE_NAME:Unknown",
        "FIRMWARE_NAME:Marlin",
        "[VER:invalid]",
        "$32=1",
        MARLIN + "\n" + GRBL,
        MARLIN + "\nCap:ARCS:0",
        MARLIN + "\nCap:ARCS:2",
        GRBL + "\n$32=0",
        GRBL + "\n$21=2",
        GRBL + "\n$130=-3",
        GRBL + "\nG1 X1",
        GRBL + "\n$H",
        GRBL + "\n<Idle|MPos:0,0,0>",
        GRBL + "\n!",
        "[FIRMWARE:grblHAL]\n[VER:3.7.0:FluidNC]",
        GRBL + "\n\x18",
        GRBL + "\n[VER:1.1c.20170101:]",
        "ok\n" * 257,
        "x" * 32769,
    ],
)
def test_bad_untrusted_transcripts(data):
    with pytest.raises(Problem):
        review(data)


def test_reports_do_not_open_ports_or_change_state(client, tmp_path: Path, monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Unexpected device operation")

    monkeypatch.setattr("openlaserpi.api.machine.ports", forbidden)
    monkeypatch.setattr("serial.Serial", forbidden)
    before = client.get("/api/status").json()["machine"]
    assert client.post("/api/machine/reports", json={"text": GRBL}).is_success
    assert client.post("/api/machine/reports", json={"text": MARLIN}).is_success
    assert client.get("/api/status").json()["machine"] == before
    for p in tmp_path.glob("state.sqlite*"):
        assert b"device-id" not in p.read_bytes() and b"board-name" not in p.read_bytes()
    token = client.post("/api/tokens", json={"name": "Test", "scope": "operate"}).json()["token"]
    res = client.post(
        "/api/machine/reports", headers={"Authorization": "Bearer " + token}, json={"text": GRBL}
    )
    assert res.status_code == 403
