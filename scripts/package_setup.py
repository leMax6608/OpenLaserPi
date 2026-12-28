"""Produce a native, unsigned desktop distribution on the matching OS and CPU."""

import hashlib
import importlib.metadata
import json
import os
import platform
import shutil
import subprocess
import sys
import sysconfig
import time
from pathlib import Path

from package_server import ROOT, package, version
from setup_sources import notice_files

sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "installer")]
from desktop import image_kit  # noqa: E402
from openlaserpi.system import releases  # noqa: E402

NAME = "OpenLaserPi Setup"
INSTALLER = ROOT / "installer"
DESKTOP = INSTALLER / "desktop"
ARTIFACTS = ROOT / "artifacts"
WORK = ROOT / "build" / "setup"
V = version()
ARCH = {"amd64": "x64", "x86_64": "x64", "arm64": "arm64", "aarch64": "arm64"}.get(
    platform.machine().lower()
)
OS = {"darwin": "macos", "win32": "windows", "linux": "linux"}[sys.platform]
ARTIFACT = f"OpenLaserPi-Setup-{V}-{OS}-{ARCH}-unsigned"
LIBS = (
    "PyInstaller",
    "paramiko",
    "zeroconf",
    "ifaddr",
    "cffi",
    "pycparser",
    "pynacl",
    "bcrypt",
    "cryptography",
    "invoke",
    "pyside6-essentials",
    "shiboken6",
)


def run(stage: str, *args, timeout: int, **kwargs):
    started = time.monotonic()
    print(f"Starting {stage} (limit {timeout}s)", flush=True)
    try:
        subprocess.run([str(x) for x in args], check=True, timeout=timeout, **kwargs)
    except subprocess.CalledProcessError as exc:
        if exc.returncode == 22 and stage == "frozen application self-test":
            raise RuntimeError(
                "TLS did not initialize in the packaged interpreter. "
                "Use the managed build in make desktop-package."
            ) from exc
        raise
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Timed out during {stage} after {timeout}s") from exc
    print(f"Finished {stage} in {time.monotonic() - started:.1f}s", flush=True)


def inspect_server(server: Path) -> str:
    sidecar = server.with_suffix(".gz.sha256")
    if not server.is_file() or server.is_symlink() or not sidecar.is_file() or sidecar.is_symlink():
        raise RuntimeError("Missing or linked server input")
    checksum = sidecar.read_text(encoding="ascii")
    sha = checksum[:64]
    if checksum != f"{sha}  {server.name}\n":
        raise RuntimeError("Invalid server digest record")
    if os.environ.get("OLP_TEST_SERVER_HASH", sha) != sha:
        raise RuntimeError("Bundled server differs from the original build")
    entry = releases.Release(V, sha, server.stat().st_size)
    if entry.filename != server.name:
        raise RuntimeError("Wrong bundled server version")
    releases.validate_archive(server, entry)
    return sha


def metadata(folder: Path, sha: str, kit: image_kit.Kit | None = None) -> None:
    folder.mkdir()
    for path in notice_files():
        shutil.copyfile(path, folder / path.name)
    shutil.copyfile(ROOT / "LICENSE", folder / "OpenLaserPi-MIT.txt")
    shutil.copyfile(ROOT / "NOTICE.md", folder / "NOTICE.md")
    py_license = next(
        (
            path
            for path in (
                Path(sys.base_prefix) / "LICENSE.txt",
                Path(sysconfig.get_path("stdlib")) / "LICENSE.txt",
                Path(sys.base_prefix) / "LICENSE",
            )
            if path.is_file()
        ),
        None,
    )
    if py_license is None:
        raise RuntimeError("Python runtime license missing")
    shutil.copyfile(py_license, folder / "Python-LICENSE.txt")
    versions = {}
    sources = json.loads((INSTALLER / "licenses" / "sources.json").read_bytes())
    for name in LIBS:
        dist = importlib.metadata.distribution(name)
        versions[name] = dist.version
        key = "pyside" if name in ("pyside6-essentials", "shiboken6") else name.lower()
        if versions[name] != sources[key]["version"]:
            raise RuntimeError("Update source distribution for " + name)
        for file in dist.files or []:
            if ".dist-info" in str(file) and any(
                x in file.name.lower() for x in ("license", "copying")
            ):
                shutil.copyfile(file.locate(), folder / (name + "-" + file.name))
    data = {
        "version": V,
        "platform": OS,
        "arch": ARCH,
        "publisherSigned": False,
        "notarized": False,
        "python": platform.python_version(),
        "serverSha256": sha,
        "dependencies": versions,
    }
    if kit:
        data["imageRecipeSha256"] = kit.digest
        data["osSha256"] = kit.base.sha256
    (folder / "build.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def freeze() -> Path:
    if WORK.is_dir():
        shutil.rmtree(WORK)
    WORK.mkdir(parents=True)
    if sys.argv[1:] == ["--prebuilt-server"]:
        server = ARTIFACTS / f"openlaserpi-{V}-server.tar.gz"
    elif not sys.argv[1:]:
        server = package(ARTIFACTS)
    else:
        raise SystemExit("Expected no option or --prebuilt-server")
    sha = inspect_server(server)
    print(f"Checked {server.name} SHA-256 {sha}", flush=True)
    notices = WORK / "licenses"
    kit = None
    wanted = os.environ.get("OLP_TEST_IMAGE_HASH") or os.environ.get("OLP_SETUP_IMAGE_SHA256")
    if os.environ.get("GITHUB_ACTIONS") == "true" and not wanted:
        raise RuntimeError("The native job requires a verified image recipe")
    if wanted:
        kit = image_kit.packaging(sha, wanted, ARTIFACTS, ROOT)
        print(f"Checked portable image recipe SHA-256 {kit.digest}", flush=True)
    metadata(notices, sha, kit)
    args = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--windowed",
        "--onedir",
        "--noupx",
        "--name",
        NAME,
        "--paths",
        str(INSTALLER),
        "--paths",
        str(ROOT / "backend"),
        "--distpath",
        str(WORK / "dist"),
        "--specpath",
        str(WORK),
        "--workpath",
        str(WORK / "frozen"),
        "--log-level",
        "WARN",
        "--icon",
        str(ROOT / "frontend/public/icon.png"),
        "--collect-submodules",
        "zeroconf",
        "--hidden-import",
        "PySide6.QtSvg",
    ]
    if sys.platform == "darwin":
        args += ["--osx-bundle-identifier", "org.openlaserpi.setup"]
    for dependency in (
        "numpy",
        "matplotlib",
        "IPython",
        "tkinter",
        "pytest",
        "setuptools",
        "PIL",
        "pydantic",
        "fastapi",
        "uvicorn",
        "websockets",
        "fontTools",
    ):
        args += ["--exclude-module", dependency]
    if kit:
        for image_item in [kit.recipe, ROOT / "deployment/image" / image_kit.OS_FILE]:
            args += ["--add-data", f"{image_item}:desktop/bundle"]
    for path, dest in [
        (server, "desktop/bundle"),
        (server.with_suffix(".gz.sha256"), "desktop/bundle"),
        (ROOT / "frontend/public/icon.png", "desktop/bundle"),
        (ROOT / "backend/openlaserpi/projects/fonts/outline.ttf", "desktop/bundle"),
        (ROOT / "backend/openlaserpi/projects/fonts/OFL.txt", "desktop/licenses"),
        (DESKTOP / "target.py", "desktop"),
        (DESKTOP / "style.qss", "desktop"),
        (DESKTOP / "check.svg", "desktop"),
        (DESKTOP / "down.svg", "desktop"),
        (DESKTOP / "locales", "desktop/locales"),
        (notices, "desktop/licenses"),
    ]:
        args += ["--add-data", str(path) + ":" + dest]
    args.append(str(DESKTOP / "main.py"))
    run("PyInstaller directory build", *args, cwd=ROOT, timeout=600)
    folder = WORK / "dist" / NAME
    if sys.platform == "darwin":
        folder = folder.with_suffix(".app")
        executable = folder / "Contents" / "MacOS" / NAME
    else:
        executable = folder / (NAME + (".exe" if os.name == "nt" else ""))
    run(
        "frozen application self-test",
        executable,
        "--self-test",
        timeout=100,
        cwd=WORK,
        env={**os.environ, "OLP_TEST_SERVER_HASH": sha},
    )
    return folder


def dmg(folder: Path) -> Path:
    image = ARTIFACTS / (ARTIFACT + ".dmg")
    root = WORK / "disk"
    root.mkdir()
    run("application copy", "ditto", folder, root / folder.name, timeout=100)
    (root / "Applications").symlink_to("/Applications", target_is_directory=True)
    run(
        "compressed disk image creation",
        "hdiutil",
        "create",
        "-quiet",
        "-ov",
        "-format",
        "UDZO",
        "-fs",
        "HFS+",
        "-volname",
        NAME,
        "-srcfolder",
        root,
        image,
        timeout=200,
    )
    run("disk image verification", "hdiutil", "verify", "-quiet", image, timeout=120)
    return image


def windows(folder: Path) -> Path:
    compiler = os.environ.get("ISCC") or shutil.which("ISCC.exe")
    if not compiler:
        raise RuntimeError("Set ISCC to the Inno Setup 7 compiler")
    architecture = "arm64" if ARCH == "arm64" else "x64compatible"
    run(
        "Inno Setup compiler",
        compiler,
        "/Qp",
        "/DBuildVersion=" + V,
        "/DArtifact=" + ARTIFACT,
        "/DArtifactDir=" + str(ARTIFACTS),
        "/DProgramDir=" + str(folder),
        "/DTargetArch=" + architecture,
        INSTALLER / "platform/windows/setup.iss",
        timeout=300,
    )
    return ARTIFACTS / (ARTIFACT + ".exe")


def main():
    if not ARCH:
        raise SystemExit("Unsupported native packaging target")
    folder = freeze()
    if sys.platform == "darwin":
        result = dmg(folder)
    elif sys.platform == "win32":
        result = windows(folder)
    else:
        result = Path(
            shutil.make_archive(str(ARTIFACTS / ARTIFACT), "gztar", folder.parent, folder.name)
        )
    with result.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    result.with_name(result.name + ".sha256").write_text(
        f"{sha}  {result.name}\n", encoding="ascii", newline="\n"
    )
    print(f"Self-test passed. Unsigned artifact created at {result}")


if __name__ == "__main__":
    main()
