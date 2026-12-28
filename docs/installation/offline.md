# Offline server dependencies

Use the [native guide](linux.md) with the server archive and a matching wheel pack. This path prepares **Python dependencies** offline. It assumes that the host operating system, system packages and a systemd service manager are already available. Prepare those first. The [desktop SSH utility](setup.md#install-without-internet-on-the-pi) can send the same server archive and pack over SFTP. Daily use is local in either case.

## Choose a pack

[Download the server archive and matching ZIP for v0.1.0-alpha.1](downloads.md#optional-offline-dependencies). Each file has its own expected SHA-256.

On the isolated Linux host, identify the installed operating system, userland architecture, kernel and default interpreter.

```sh
cat /etc/os-release
dpkg --print-architecture
uname -m
/usr/bin/python3 -V
```

| System family | Python | Pack suffix |
| --- | --- | --- |
| Debian 13 | CPython 3.13 | `trixie-arm64-cp313.zip` or `trixie-amd64-cp313.zip` |
| Debian 12 | CPython 3.11 | `bookworm-arm64-cp311.zip` or `bookworm-amd64-cp311.zip` |
| Debian 13 or 12, 32-bit ARM hard-float | CPython 3.13 or 3.11, respectively | `trixie-armhf-cp313.zip` or `bookworm-armhf-cp311.zip` |

Match `dpkg`, the OS codename and Python exactly. For armhf the CPU must support ARMv7 or newer. ARMv6 and older Pi boards are excluded. Debian armhf and Raspberry Pi OS 32-bit userlands can differ. The **experimental** armhf route was exercised under QEMU with Debian images. No physical Pi or 32-bit Raspberry Pi OS image was tested. The [local image builder](image.md) targets the 64-bit OS only. Use a matching [64-bit Lite image](https://www.raspberrypi.com/software/operating-systems/) when appropriate for the board.

Install `python3`, `python3-venv`, `ca-certificates`, `curl`, `libffi8`, `libjpeg62-turbo`, `zlib1g` and `util-linux` from the target OS's trusted packages in advance. Allow at least 512 MiB of free space plus working storage and backups. Verify the operating system clock. Do not copy a pre-existing virtual environment between machines.

## Install from verified media

1. Obtain the server archive, the corresponding pack and their SHA-256 values from a trusted source. Use the same version and build for both. The pack contains executable dependencies. A hash file supplied by an untrusted source cannot authenticate them. Never use a digest from an unverified archive as the expected value.
2. Transfer the files over a verified SSH connection or trusted removable media. Verify and extract the **server** archive as in the [native installation guide](linux.md#install-on-the-pi). Leave the wheel pack zipped.
3. From inside the extracted server directory run the following. Substitute the absolute path to the ZIP and compare the expected digest with the [independently checked download](downloads.md#optional-offline-dependencies). This example applies to the published alpha.1 package for Debian 13 arm64.

```sh
pack="$HOME/openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip"
digest=330f6ca24f803268196bc0890fa6e9be2448ca96b24c5b729b61c3a2e5511587
sudo bash install.sh --check --offline="$pack" --sha256="$digest"
sudo bash install.sh --offline="$pack" --sha256="$digest"
curl -fsS http://127.0.0.1:8787/api/health
```

4. Use the [SSH tunnel and pairing instructions](linux.md#open-the-web-application). Keep real hardware disconnected. Confirm an idle simulator and try a [zero-power program](../../examples/outline.gcode). Run updates from a verified newer server directory with its own matching pack. On armhf use this manual path instead of web-staged updates. The previous database and code are restored through `sudo bash install.sh --rollback` after [backup and review](recovery.md).

## Verification and reproduction

[The offline workflow](https://github.com/leMax6608/OpenLaserPi/actions/workflows/offline.yml) selects pinned multi-architecture Debian images, hashes downloads with the server lock, and builds only cffi, Pillow and psutil from their pinned sources for armhf. Build tools in [build.txt](../../deployment/offline/build.txt) have separate pins. A clean runtime stage without build tools installs with networking disabled. It starts the service, creates an administrator, converts images, completes an explicit zero-power simulated job and verifies an encrypted backup.

The host installer checks an independent hash of the whole ZIP before parsing it, the release and platform metadata, the lock digest, package identities, exact versions and available wheel hashes. The three locally compiled armhf wheels rely on the outer release digest for provenance. pip verifies every selected wheel again with `--no-index`, `--only-binary=:all:` and `--require-hashes`. See [pip's secure installation guidance](https://pip.pypa.io/en/stable/topics/secure-installs/), [Debian ARM ports](https://www.debian.org/ports/arm/) and [Raspberry Pi OS differences](https://www.raspberrypi.com/documentation/computers/os.html). Distro tools and compiled wheel contents can vary between builds. Do not assume independently built wheels are byte-identical.
