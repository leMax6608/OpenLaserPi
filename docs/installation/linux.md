# Headless installation on Raspberry Pi OS Lite

Start with the [official Raspberry Pi Imager and headless setup guide](https://www.raspberrypi.com/documentation/computers/getting-started.html). Select [Raspberry Pi OS Lite 64-bit](https://www.raspberrypi.com/software/operating-systems/), configure the hostname, time zone, a personal user, Wi-Fi if required and SSH with your public key. Inspect the removable media selection before writing. Imager erases that device. This project does not write SD cards.

For a fresh, disconnected installation, see the experimental [local image builder](image.md). For the development build with optional native serial control, read the [supervised USB guide](../hardware/usb-control.md) before installation. The public alpha.1 archive below has no physical control path.

Use a separate, trusted 64-bit Debian-family host with systemd, a supported Python (3.11–3.14), at least 512 MiB of free storage and enough space for your work. The standard package accepts arm64 and amd64. [Offline dependencies](offline.md) cover Debian 12 and 13, including experimental ARMv7 armhf builds. A Zero 2 W or Pi 3, 4, 5 or Compute Module remains a **target** until measured on a named board and OS. No Pi desktop or Node runtime is required on the server.

Keep the machine unplugged. Use a wired LAN or a trusted wireless network. Check the SSH host key fingerprint using a trusted display or console on the Pi, for example `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Verify it against the first SSH connection prompt. Do not ignore a changed host key.

## Install the public alpha

Sign in with `ssh YOUR_USER@openlaserpi.local`. Replace the user and hostname with your own. For a fresh 64-bit installation with Internet access, check the following archive digest against the [download record](downloads.md). Run this block on the Pi. It stops on the first failure and prints the extracted directory on success. The installer copies the service files into /opt. Retain the verified archive for uninstallation or recovery.

```sh
(
  set -eu
  work=$(mktemp -d)
  cd "$work"
  file=openlaserpi-0.1.0-alpha.1-server.tar.gz
  curl -fL --proto '=https' --proto-redir '=https' --retry 3 \
    -o "$file" "https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/$file"
  printf '%s  %s\n' 70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d "$file" | sha256sum --check
  tar -xzf "$file"
  cd openlaserpi-0.1.0-alpha.1
  sha256sum --check --quiet SHA256SUMS
  sudo bash install.sh --install-deps
  systemctl is-active openlaserpi
  curl -fsS http://127.0.0.1:8787/api/health
  printf '\n%s\n' "$PWD"
)
```

Continue with [open the web application](#open-the-web-application). The next two sections describe the separate source build path.

## Prepare a server archive

On a build computer with Git, uv, pnpm and Node 24, build from the selected revision. Alternatively use the server archive and its corresponding checksum from a successful package build.

```sh
git clone --branch v0.1.0-alpha.1 https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup package
cd artifacts
shasum -a 256 -c openlaserpi-0.1.0-alpha.1-server.tar.gz.sha256
scp openlaserpi-0.1.0-alpha.1-server.tar.gz* YOUR_USER@openlaserpi.local:
```

Record the hash from your trusted build computer or the authenticated release page. A checksum delivered next to an archive alone cannot authenticate its origin. Replace YOUR_USER and the hostname with your own. For mDNS, set the hostname to openlaserpi in Imager and ensure Avahi is enabled. Otherwise use the IP address.

## Install on the Pi

```sh
ssh YOUR_USER@openlaserpi.local
sha256sum --check openlaserpi-0.1.0-alpha.1-server.tar.gz.sha256
tar -xzf openlaserpi-0.1.0-alpha.1-server.tar.gz
cd openlaserpi-0.1.0-alpha.1
sha256sum --check --quiet SHA256SUMS
sudo bash install.sh --install-deps
systemctl status openlaserpi --no-pager
curl -fsS http://127.0.0.1:8787/api/health
```

## Open the web application

The service listens on loopback by default. From your computer run `ssh -N -L 8787:127.0.0.1:8787 YOUR_USER@openlaserpi.local` and open [localhost](http://127.0.0.1:8787). Choose **Simulation** and create a local administrator. Do not share the password. Use the same computer to keep the SSH tunnel open while using it. Closing the browser never authorizes or pauses a job.

For multiple clients, see the [private HTTPS reverse proxy guide](https.md).

For an isolated LAN, add `--lan` on first install. This binds all IPv4 interfaces. Restrict access to trusted clients and use HTTPS or an SSH tunnel for credentials. Open `http://openlaserpi.local:8787` or `http://PI_IP:8787`. LAN setup requires the one-time pairing code from `sudo cat /var/lib/openlaserpi/private/setup-code` on the Pi. It is removed on success. Never put this code in a public log. Use a firewall and no port forwarding. The development server accepts an optional `OLP_LAN_CIDR` in server.env to allow only one directly connected client subnet and loopback. This applies to HTTP and WebSocket requests. Match it to the actual network. A local reverse proxy must separately restrict its own clients.

The script preserves existing /etc/openlaserpi/server.env. Subsequent invocations do not silently change LAN access. To use verified Python dependencies without Internet access, see [offline packs](offline.md). Only use `--serial-diagnostics` with a physically isolated controller and local approval. It adds dialout membership, never writes firmware and cannot enable real motion. Use `--check` for preflight, or `--wheelhouse=/absolute/path` for a pre-populated offline wheel directory matching the target Python, ABI and architecture. All runtime wheels are pinned and [hash-checked](https://pip.pypa.io/en/stable/topics/secure-installs/).

## Open on another device

In the build after alpha.1, sign in as an administrator and choose **Settings → Account → Open on another device**. Connect the phone to the same trusted network. Scan the code or copy the address. If there are multiple connections, select another address and try again. A candidate address does not verify connectivity through a firewall or an isolated Wi-Fi network.

The code is generated locally and contains just the server address. Sign in separately. For **No password**, enter just the username. For an account with a recovery key, request **Pair another browser** on the first device after scanning, then enter the one-time code on the second device. Keep it private.

If you see **Local access only**, the default listener is reachable over a local [SSH tunnel](#install-on-the-pi). The address `127.0.0.1` on your phone [points to the phone itself](https://www.rfc-editor.org/rfc/rfc1122.html#section-3.2.1.3). For encrypted multi-device access, use [private HTTPS](https.md).

For an isolated, trusted workshop LAN you can also run the following over SSH on a managed installation. HTTP sends credentials and session cookies without encryption. Anyone on the permitted network can reach sign-in. Keep port forwarding off.

```sh
sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --lan
```

Check the proposed network and addresses. Enter `LAN` to apply. The helper uses active [private IPv4 addresses](https://www.rfc-editor.org/rfc/rfc1918.html#section-3) and suggests at most a /24 within the connected subnet. It binds the service to all IPv4 interfaces and restricts client addresses to that range plus loopback. A reverse proxy needs its own client restrictions. Use a firewall and verify from the second device. If the IP or subnet changes, check again.

The helper accepts simple installer-generated `server.env` assignments. Custom listeners, HTTPS and proxy configurations require manual administration. A change requires a running, idle service with any physical laser disconnected. The helper restarts under the maintenance guard, checks health and tries to roll back on startup failure. Check `sudo systemctl status openlaserpi` before retrying. To restore local-only access, run the command below and confirm with `LOCAL`. The SSH session stays available.

```sh
sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --local
```

## Administration and rollback

See [backup, update and disaster recovery](recovery.md) for the encrypted archive, independent key and manual GitHub release checks.

- The unprivileged user openlaserpi owns /var/lib/openlaserpi. Application code and the virtual environment live in /opt/openlaserpi/releases with a current symlink. The unit is /etc/systemd/system/openlaserpi.service. Inspect `sudo journalctl -u openlaserpi -n 80 --no-pager` for rate-limited service output.
- After confirming the simulator is idle and the physical machine is isolated, use `sudo systemctl stop openlaserpi`, `sudo systemctl start openlaserpi` or `sudo systemctl restart openlaserpi`. A forced stop while a job is active interrupts it. Never assume a disconnected physical controller has stopped.
- For a full recovery copy, stop the idle service and copy /var/lib/openlaserpi and /etc/openlaserpi with ownership and permissions preserved to private encrypted storage. The database and keys are sensitive. Restart afterwards. Test recovery on an isolated host with the same build.
- Upgrade from a new, verified archive by running its install.sh. The installer prepares a separate runtime, gates changes on the maintenance check, then snapshots the DB and switches the symlink. An unchanged healthy build keeps the same PID. Disconnect the laser and isolate the hardware. A disconnected profile can remain selected on a running service with this maintenance check. Older servers still require the idle simulator for the first upgrade. If the service is already stopped, the installer still requires simulator state because it cannot confirm a live disconnect.
- If the new build fails its health check, inspect the journal and follow [native rollback](recovery.md#native-rollback) using the **new** installer. Retain both archives and the original recovery key. The installer in alpha.1 only saved a previous database. A full backup is essential for earlier files and camera images.
- `sudo bash uninstall.sh` removes the service and code, preserving state, configuration and the service account. Only `sudo bash uninstall.sh --purge --confirm-data-loss` removes these as well. This permanently deletes your local work.

## Optional Docker

See the [container guide](docker.md) for private image transfer, verification, pairing and optional USB diagnostics.

From the checkout use `docker compose -p openlaserpi up --build -d --wait`. The unprivileged server listens on host loopback port 8787. The host appears as a remote client inside the container. Read the pairing code with `docker compose -p openlaserpi exec openlaserpi cat /var/lib/openlaserpi/private/setup-code`. State persists in the openlaserpi-state volume. Use the [guarded stop sequence](docker.md#maintenance) to shut down while preserving it. For isolated diagnostics only, see deployment/docker/diagnostics.yml. Set OLP_DEVICE and OLP_DIALOUT_GID and add that file as a second Compose file. Do not map all of /dev or enable privileged mode.
