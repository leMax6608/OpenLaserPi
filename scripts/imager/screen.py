"""Observe a pinned Imager GUI inside the isolated CI display. Stop on the OS list."""

import csv
import io
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

OUTPUT = Path("/evidence")


def words(file: Path):
    result = subprocess.run(
        ["tesseract", str(file), "stdout", "-l", "eng", "--psm", "11", "tsv"],
        timeout=10,
        check=True,
        capture_output=True,
        text=True,
    )
    lines = {}
    for word in csv.DictReader(io.StringIO(result.stdout), delimiter="\t", quoting=csv.QUOTE_NONE):
        if word["level"] != "5" or not word["text"]:
            continue
        key = word["block_num"], word["par_num"], word["line_num"]
        lines.setdefault(key, []).append(word)
    return list(lines.values())


def screen(app, name: str, pattern: str):
    file = OUTPUT / (name + ".png")
    deadline = time.monotonic() + 26
    while time.monotonic() < deadline:
        if app.poll() is not None:
            raise RuntimeError(f"Imager exited with {app.returncode}")
        time.sleep(0.7)
        subprocess.run(["scrot", "-o", str(file)], timeout=6, check=True)
        page = words(file)
        text = [" ".join(part["text"] for part in row) for row in page]
        file.with_suffix(".txt").write_text("\n".join(text))
        for index, line in enumerate(text):
            if re.search(pattern, line, re.I):
                print(name, line, flush=True)
                return page[index]
    print(file.with_suffix(".txt").read_text()[-1600:])
    raise RuntimeError("Could not verify the Imager " + name + " screen")


def check(manifest: Path):
    if (
        os.getuid() == 0
        or not Path("/.dockerenv").exists()
        or any(p.is_block_device() for p in Path("/dev").iterdir())
        or any(
            line.split()[1] == "00000000"
            for line in Path("/proc/net/route").read_text().splitlines()[1:]
        )
    ):
        raise RuntimeError(
            "Require the unprivileged, isolated CI container without a default route or drives"
        )
    if manifest.name != "OpenLaserPi.rpi-imager-manifest" or not manifest.is_file():
        raise ValueError("Missing local manifest")
    [entry] = json.loads(manifest.read_bytes())["os_list"]
    if not entry["name"].startswith("OpenLaserPi ") or entry.get("init_format") != "cloudinit-rpi":
        raise RuntimeError("Unexpected OS metadata")
    Path(os.environ["XDG_RUNTIME_DIR"]).mkdir(mode=0o700)
    log = Path("/tmp/imager.log")
    with log.open("wb") as stream:
        app = subprocess.Popen(
            ["/opt/squashfs-root/AppRun", "--debug", "--disable-telemetry", manifest.as_uri()],
            stdin=subprocess.DEVNULL,
            stderr=subprocess.STDOUT,
            stdout=stream,
        )
        try:
            row = screen(app, "devices", r"Raspberry\s*Pi\s*(?:[345]\b|Zero)")
            # The only user input in the test. Double-click the recognized Pi model.
            # Do not select an OS, enter the storage step or ever supply a destination.
            word = next((item for item in row if "raspberry" in item["text"].lower()), None)
            if not word:
                raise RuntimeError("Device label missing")
            x = int(word["left"]) + int(word["width"]) // 2
            y = int(word["top"]) + int(word["height"]) // 2
            subprocess.run(
                [
                    "xdotool",
                    "mousemove",
                    str(x),
                    str(y),
                    "click",
                    "--repeat",
                    "2",
                    "--delay",
                    "100",
                    "1",
                ],
                check=True,
                timeout=4,
            )
            screen(app, "systems", r"open\s*laser\s*p[iIl1]")
            print(
                "Local OpenLaserPi entry visible in Raspberry Pi Imager 2.1.0. No storage selected."
            )
        except Exception:
            stream.flush()
            print(log.read_text(errors="replace")[-3200:], file=sys.stderr)
            raise
        finally:
            app.terminate()
            try:
                app.wait(5)
            except subprocess.TimeoutExpired:
                app.kill()
                app.wait()


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve())
