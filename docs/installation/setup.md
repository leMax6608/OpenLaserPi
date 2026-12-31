# OpenLaserPi Setup

[Downloads](downloads.md) · [New microSD card](card.md) · [Deutsch](../de/setup.md)

The desktop utility prepares a Linux host over a verified SSH connection. Daily work takes place in the browser. Installing or removing the desktop app leaves any server installation on the Pi intact.

![Setup on macOS, showing the language and host preparation choices](../screenshots/setup.png)

## Choose and verify a package

Choose the [package and verified digest](downloads.md#server-and-setup) for your desktop. Each installer in [v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) includes the server. Check [the validation log](../development/validation.md) for environments actually tested. The distribution is **unsigned**. No Apple Developer ID, notarization or Windows Authenticode identity is included. macOS builds can have an ad hoc local signature. If your platform policy blocks an unsigned app, build from reviewed source or use [the native installation guide](linux.md). Do not disable operating system protections.

- **Windows** · Match x64 or ARM64 to the operating system. Compare `Get-FileHash .\PACKAGE.exe -Algorithm SHA256` in PowerShell with the trusted digest. Run the .exe. The installer targets the current user. Open **OpenLaserPi Setup** in Start. To remove it, use Installed apps.
- **macOS** · Choose arm64 for Apple silicon or x64 for Intel. Verify `shasum -a 256 PACKAGE.dmg`. Open the disk image, drag **OpenLaserPi Setup** to Applications, then launch it. Remove that application to uninstall.
- **Linux desktop** · The optional x64 portable build uses a compatible 64-bit desktop and recent system libraries. Verify the SHA-256, unpack the tarball and launch `./OpenLaserPi\ Setup/OpenLaserPi\ Setup`. Keep the adjacent runtime directory.

Always validate a hash using a trusted source independent of the downloaded file. Substitute the actual filename for PACKAGE. A matching checksum cannot establish ownership on its own.

### Review connection and package choices

The access summary distinguishes a browser on the Setup computer using the SSH tunnel from a browser using a private LAN address. Keep Setup open while using the tunnel. Check existing access settings on an installed server before assuming another device can reach it.

Review where the server archive and dependencies come from and which computer needs network access before starting. Choosing a local server archive alone does not supply the operating system packages or Python wheels. Inspect the complete path when filenames are similar. The verification view groups technical values for comparison and copying. Compare the full checksum with a trusted source.

## Existing Pi

After alpha 1, select **Open web interface** when Setup detects a managed installation on the default port 8787. It checks the running version over SSH without uploading files or reinstalling. **Update or repair the installation** returns to the package choices.

1. Keep the machine disconnected. Use a private IPv4 LAN, a personal account with sudo, SSH with SFTP enabled, a Debian-family system with systemd, Python 3.11–3.14 and at least 512 MiB free. Use arm64 or amd64. Experimental armhf requires an ARMv7 or newer kernel and an offline dependency pack. The default 64-bit workflow downloads OS packages and Python dependencies directly on the Pi.
2. Select English or German and choose an existing OS. Enter the hostname or IPv4 address and SSH port. Discovery is optional. It listens for [mDNS SSH service advertisements](https://python-zeroconf.readthedocs.io/en/latest/api.html). Other computers can appear. A Pi can be reachable even when absent from the list.
3. On a trusted console directly on the Pi, run the exact `ssh-keygen -lf` command shown. Compare the entire fingerprint. Stop on any discrepancy. Setup checks relevant known_hosts entries, pins the verified key and address for this session and repeats verification before authentication. It does not update known_hosts.
4. Sign in with an explicit key file and optional passphrase or a password. Credentials stay in process memory and are cleared from the fields after submission. No private key is uploaded. No account credentials are persisted. The selected display language is remembered. The preflight checks the operating system, architecture, space, existing managed installation and non-interactive sudo availability. If requested, supply the Pi account's sudo password in Setup only. Interactive-only sudo policies require manual installation.
5. Review the included package or explicitly load stable releases or previews from GitHub. For a trusted local build, select the original `openlaserpi-VERSION-server.tar.gz` and provide its trusted SHA-256. A custom build runs as root. Verify the publisher and source. The program checks the archive format, manifest, checksum and version before transfer. Existing access settings are preserved. For a fresh host, keep loopback binding unless you manage LAN access and HTTPS.
6. Choose the [dependency source](#install-without-internet-on-the-pi) and confirm installation. The app uses SFTP, rechecks the digest on a private copy on the host and runs the same native installer as the manual path. The status panel shows known progress events. Remote shell output is never written to the desktop log. Completion requires an active service and the expected version from the local health API.
7. Click **Open web interface**. Keep the app open during this temporary SSH tunnel. The tunnel only forwards to the local web service on the chosen Pi. Create the initial administrator in simulation mode. The final screen gives an SSH command to reconnect later. Check its host key again if prompted. For LAN pairing see [first run](linux.md#install-on-the-pi).

## Install without internet on the Pi

Prepare the [OS prerequisites and matching platform](offline.md#choose-a-pack) first. Keep a working SSH connection to the target. For a completely offline workspace, install Setup from trusted local media and keep the included server or select an independently verified local server archive. Under **Python dependencies** choose one of the following options.

- **Download on the Pi** uses the default online installer. The Pi needs access to its package sources.
- **Send from GitHub via this computer** queries the public release only when you click **Check GitHub for this version**. Review the exact server and pack hashes. After approval, Setup rechecks the release metadata and retrieves the matching ZIP on the desktop. The server archive must match the published bytes. Only the computer needs Internet access.
- **Send a local offline ZIP** shows the filename expected for this host and server. Choose that unmodified ZIP, enter its SHA-256 from an independent trusted source, and click **Verify offline ZIP**. An incorrect checksum, version, architecture or Python build blocks installation.

The offline options use the same verified SSH session and a private copy on the target. The target validates the ZIP, deployment lock and individual wheels before installing with network package sources disabled. A failure never switches to the online method. Changing build or source clears approval. For 32-bit ARM hard-float, only these offline options are available. See [the limits for armhf](offline.md).

## Fresh microSD card

After alpha 1 the packaged desktop app can [prepare a local image](card.md) with the server and its offline packages. The following manual path remains available using a regular Raspberry Pi OS installation.

Choose the second option in Setup. Use the linked [official Raspberry Pi Imager](https://www.raspberrypi.com/software/) to select the correct model and Raspberry Pi OS Lite 64-bit. Set hostname, time zone, Wi-Fi if required, a unique account and SSH with your public key. Inspect the target device, back up needed contents and explicitly authorize erasure in Imager. Complete verification before removing media. Boot, wait for the network, then follow the existing Pi workflow. Setup never enumerates, flashes or erases drives.

The image workflow distinguishes preparing the image from handing it to Raspberry Pi Imager. Opening Imager leaves card selection, customization, writing and verification to the operator. A completed preparation step cannot confirm that a card has been written or booted.

## Recovery

If a check fails, resolve the reported condition on the Pi before retrying. Connection loss can leave a running installation. Check `sudo systemctl status openlaserpi` and `sudo journalctl -u openlaserpi -n 50` locally. Never share unreviewed output. An installation can be repeated after a failure. Never retry by changing a fingerprint expectation. See [recovery and maintenance](recovery.md) for encrypted backups and manual rollback. On the host, `sudo bash /opt/openlaserpi/current/uninstall.sh` preserves data. Purge requires separate explicit flags described in the [Linux guide](linux.md).

## Building

Use the repository's pinned development environment. The setup dependency group is optional for server work. From the repository root run `make setup desktop-check`, `make desktop` for interactive development, and `make desktop-package` on the target OS. On Windows run the commands below from PowerShell after installing the supported Node and pnpm versions. Set ISCC to the path of a verified [Inno Setup 7 compiler](https://jrsoftware.org/inno-setup/downloads).

```powershell
uv sync --locked --group setup
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend build
uv run --locked --group setup pytest installer/tests
uv run --isolated --managed-python --python 3.12.16 --locked --group setup python scripts/package_setup.py
```

Use an [isolated uv-managed interpreter](https://docs.astral.sh/uv/reference/cli/#uv-run) for freezing. A customized Python distribution may depend on extra files outside the bundle. PyInstaller builds a native directory bundle with shared libraries. Packaging runs the frozen executable with `--self-test`, which initializes certificate and hostname verification without making a network connection. On CI, one server archive is shared by the native jobs. An independent ARM64 build produces a portable image recipe. Each native job verifies the original digests and checks that both inputs reference exactly the same server before freezing. The self-test checks the bundled archive and its recorded digest in the packaged app again after installation or extraction. Build logs identify the timed stages. A timeout requires inspection and a fresh run against the same commit. The output directory is artifacts. Publish the corresponding source archive with the binaries. See [desktop licenses](../../installer/licenses/README.md).

For a local build with the image option, generate the [portable recipe](../architecture/0003-image-preparation.md) with the Linux builder and the exact same server archive. Put the .olpi file and its .sha256 record in artifacts. Set OLP_SETUP_IMAGE_SHA256 to the trusted digest from the independent build before running the development utility or packaging. Without this input local developer builds keep the standard SSH and Imager instructions. Published builds require the matching recipe from the image job.
