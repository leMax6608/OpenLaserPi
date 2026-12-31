"""Exercise the actual command-line server in a private simulator process."""

import asyncio
import os
import signal
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2] / "backend"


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
