"""Run a packaged Setup from an installation, read-only mount or extracted archive."""

import os
import re
import subprocess
import sys
import time
from pathlib import Path

ERRORS = {
    9: "A frozen application is required",
    10: "Missing or inconsistent test digests",
    11: "Image wizard did not open with the download selected",
    12: "Official OS download failed",
    13: "OS digest or length mismatch",
    14: "Insufficient free space",
    15: "Failed to write or verify temporary image",
    16: "Packaged image recipe failed verification",
    17: "Image preparation exceeded the time budget",
    18: "Unexpected wizard error",
    19: "Wizard did not reach the ready page",
    20: "Local Imager files do not match the Linux build",
    21: "Unable to render the ready page",
    22: "The packaged interpreter could not initialize verified TLS",
}


def run(program: Path, option: str, seconds: int) -> None:
    print(f"Starting installed Setup {option} (limit {seconds}s)", flush=True)
    start = time.monotonic()
    try:
        result = subprocess.run([str(program), option], timeout=seconds)
    except subprocess.TimeoutExpired as exc:
        raise SystemExit(f"Timeout in installed Setup {option}") from exc
    if result.returncode:
        reason = ERRORS.get(result.returncode, "Packaged self-test failed")
        raise SystemExit(f"{reason} (exit {result.returncode})")
    print(f"Passed installed Setup {option} in {time.monotonic() - start:.1f}s", flush=True)


def check(program: Path) -> None:
    run(program, "--self-test", 100)
    mode = os.environ.get("OLP_TEST_INSTALLED_IMAGE", "0")
    if mode == "0":
        return
    if mode != "1" or not all(
        re.fullmatch(r"[a-f0-9]{64}", os.environ.get(name, ""))
        for name in ("OLP_TEST_SERVER_HASH", "OLP_TEST_IMAGE_HASH")
    ):
        raise SystemExit("Full image checks require both independent input digests")
    run(program, "--self-test-image", 1050)


if __name__ == "__main__":
    [_, path] = sys.argv
    check(Path(path).resolve(strict=True))
