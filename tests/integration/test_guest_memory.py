"""Do not let the disposable guest benchmark target other installations."""

import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
GUEST = ROOT / "scripts/vm/memory.py"
MEMORY = runpy.run_path(str(GUEST))
BENCHMARK = runpy.run_path(str(ROOT / "scripts/benchmark.py"))


@pytest.mark.parametrize("extra", [[], ["-I"], ["-I", "-O"]])
def test_local_guest_workload_refused(tmp_path, extra):
    result = subprocess.run(
        [sys.executable, *extra, str(GUEST), str(os.getpid())],
        cwd=tmp_path,
        env={},
        capture_output=True,
        timeout=15,
    )
    assert result.returncode != 0
    assert b"Require the isolated second boot" in result.stderr
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("status", ["VmPeak: 60000 kB", "VmHWM: 0 kB", "VmHWM: 1024 MB"])
def test_peak_is_resident_not_virtual(status):
    reader = MEMORY["high_water_mark"]
    assert reader("Name:\tpython\nVmPeak:\t134168 kB\nVmHWM:\t 65792 kB\nVmRSS:\t 42096 kB") == 64.2
    with pytest.raises(RuntimeError):
        reader(status)


@pytest.mark.parametrize(
    "address", ["https://127.0.0.1:8787", "http://192.0.2.1:8787", "http://127.0.0.1"]
)
def test_measurement_remains_local(address):
    with pytest.raises(ValueError):
        BENCHMARK["Loopback"](address)


def test_sample_stops_before_upload_if_device_state_is_unexpected():
    calls = []

    class Service:
        def api(self, route, data=None):
            calls.append(route)
            if route == "setup":
                assert data["profile"] == "simulator" and data["mode"] == "simulation"
            if route == "status":
                return {"machine": {"simulation": False, "state": "idle"}}

    process = BENCHMARK["psutil"].Process(os.getpid())
    with pytest.raises(RuntimeError, match="Unexpected environment"):
        BENCHMARK["measure_preflight"](Service(), process, 0, 1000, ROOT)
    assert calls == ["setup", "status"]
