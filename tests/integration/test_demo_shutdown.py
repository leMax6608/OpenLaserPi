"""Exercise the actual command-line server in a private simulator process."""

import asyncio
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2] / "backend"


@pytest.mark.skipif(os.name != "posix" or not shutil.which("make"), reason="Needs POSIX make")
def test_demo_ignores_service_usb_environment_and_preserves_errors(tmp_path):
    # Probe the launch environment without provisioning a second virtualenv.
    launcher = tmp_path / "uv"
    launcher.write_text('#!/bin/sh\nprintf "%s\\n" "$PWD/test runtime"\n')
    runtime = tmp_path / "test runtime"
    runtime.write_text(
        '#!/bin/sh\nprintf "%s\\n" "$OLP_HOST" "$OLP_DATA" "$OLP_SERIAL_CONTROL" '
        '"$OLP_SERIAL_DIAGNOSTICS" "$OLP_MANAGED" "$*"\nexit 17\n'
    )
    launcher.chmod(0o700)
    runtime.chmod(0o700)
    env = dict(os.environ, PATH=str(tmp_path) + os.pathsep + os.environ["PATH"])
    env.update(
        OLP_HOST="0.0.0.0",
        OLP_DATA="/invalid",
        OLP_SERIAL_CONTROL="1",
        OLP_SERIAL_DIAGNOSTICS="1",
        OLP_MANAGED="1",
    )
    result = subprocess.run(
        ["make", "-s", "-o", "build", "-f", BACKEND.parent / "Makefile", "demo"],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
        timeout=10,
    )
    assert result.returncode != 0
    assert result.stdout.splitlines()[-6:] == [
        "127.0.0.1",
        str(tmp_path.resolve() / ".local/demo"),
        "0",
        "0",
        "0",
        "-I -m openlaserpi.main",
    ]


@pytest.mark.skipif(os.name != "posix", reason="Uses POSIX SIGINT delivery")
@pytest.mark.parametrize("fail_cleanup", [False, True])
async def test_ctrl_c_distinguishes_a_clean_demo_exit_from_failed_cleanup(tmp_path, fail_cleanup):
    env = {key: value for key, value in os.environ.items() if not key.startswith("OLP_")}
    env.update(
        PYTHONPATH=str(BACKEND),
        OLP_HOST="127.0.0.1",
        OLP_DATA=str(tmp_path / "demo"),
        OLP_PORT="0",
    )
    source = "from openlaserpi.main import run, Service\n"
    if fail_cleanup:
        source += """
close = Service.close
async def failing_close(self):
    await close(self)
    raise RuntimeError("Simulated cleanup failure")
Service.close = failing_close
"""
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-c",
        source + "run()",
        env=env,
        cwd=tmp_path,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
        start_new_session=True,
    )
    try:
        async with asyncio.timeout(20):
            while line := await process.stdout.readline():
                if b"Uvicorn running on http://127.0.0.1:" in line:
                    break
            else:
                pytest.fail("Simulator did not start")
            process.send_signal(signal.SIGINT)
            logs, _ = await process.communicate()
        if fail_cleanup:
            assert process.returncode != 0
            assert b"Application shutdown failed" in logs
        else:
            assert process.returncode == 0
            assert b"Application shutdown complete" in logs
            assert b"Traceback" not in logs and b"KeyboardInterrupt" not in logs
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
