"""Measure the installed simulator inside the disposable offline test VM only."""

import json
import os
import runpy
import sys
from pathlib import Path

import psutil

MIB = 1024**2
INSTALL = Path("/opt/openlaserpi/current")
LIB = Path("/var/lib")
MOVES = 60_000


def high_water_mark(status: str) -> float:
    # Linux reports these values in KiB even though the unit is labelled kB.
    for line in status.splitlines():
        if line.startswith("VmHWM:"):
            _, value, unit = line.split()
            if unit == "kB" and int(value) > 0:
                return round(int(value) / 1024, 1)
    raise RuntimeError("Missing server high water mark")


def verify_guest() -> None:
    if not (
        __debug__
        and sys.platform == "linux"
        and sys.flags.isolated
        and os.geteuid() > 0
        and "openlaserpi.ci=guest" in Path("/proc/cmdline").read_text().split()
        and {p.name for p in Path("/sys/class/net").iterdir()} == {"lo"}
        and (LIB / "olp-ci-boot1").is_file()
        and (LIB / "olp-cloud-marker").is_file()
        and Path(__file__).resolve() == LIB / "olp-ci-memory.py"
        and os.geteuid() == (LIB / "openlaserpi/state.sqlite").stat().st_uid
        and psutil.cpu_count() == 2
        and 300 * MIB < psutil.virtual_memory().total <= 512 * MIB
    ):
        raise SystemExit("Require the isolated second boot of a 512 MiB CI guest.")


def main():
    verify_guest()
    pid = int(sys.argv[1])
    service = psutil.Process(pid)
    if service.uids().real != os.geteuid() or service.cwd() != str(INSTALL.resolve()):
        raise RuntimeError("Check service user")
    # These two scripts exist only on the private guest copy. Run the same
    # zero-output workload used for the native Linux reports.
    tools = runpy.run_path(str(LIB / "olp-ci-benchmark.py"))
    api = tools["Loopback"]("http://127.0.0.1:8787")
    version = api.api("health")["version"]
    report = tools["measure_preflight"](api, service, 10, MOVES, INSTALL)
    current = api.api("status")["machine"]
    if current["state"] != "idle" or not current["simulation"] or current["job"] is not None:
        raise RuntimeError("Simulator did not remain idle")
    report.update(
        version=version,
        environment="QEMU virt TCG",
        configuredMiB=512,
        guestUsableMiB=round(psutil.virtual_memory().total / MIB, 1),
        guestSwapUsedMiB=round(psutil.swap_memory().used / MIB, 1),
        serviceHighWaterMiB=high_water_mark(Path(f"/proc/{pid}/status").read_text()),
    )
    print("OLP_CI sample", json.dumps(report, allow_nan=False, sort_keys=True))


if __name__ == "__main__":
    main()
