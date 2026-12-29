"""Check the real Playwright discovery list without launching a browser."""

import argparse
import os
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def cases(engine: str, *args: str) -> Counter[str]:
    prefix = f"[{engine}] › "
    result = subprocess.run(
        [
            "pnpm",
            "--dir",
            "frontend",
            "exec",
            "playwright",
            "test",
            f"--browser={engine}",
            "--list",
            "--reporter=list",
            *args,
        ],
        cwd=ROOT,
        env={**os.environ, "FORCE_COLOR": "0"},
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )
    tests = Counter(
        line.strip() for line in result.stdout.splitlines() if line.strip().startswith(prefix)
    )
    expected = f"Total: {tests.total()} tests in "
    if not tests or not any(line.startswith(expected) for line in result.stdout.splitlines()):
        raise SystemExit(f"Unrecognized or empty test listing for {engine} {args}")
    return tests


def check(engine: str) -> None:
    all_cases = cases(engine)
    first, second = (cases(engine, f"--shard={number}/2") for number in (1, 2))
    if first & second or first + second != all_cases:
        raise SystemExit(f"{engine} discovery found missing or overlapping browser cases")
    print(f"{engine}: {first.total()} + {second.total()} = {all_cases.total()} cases")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=("chromium", "firefox", "webkit"))
    check(parser.parse_args().engine)
