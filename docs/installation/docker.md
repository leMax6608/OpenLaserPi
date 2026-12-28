# Container installation and offline transfer

The primary [Linux installation](linux.md) uses systemd. The optional container uses Docker Engine and the Compose plugin. Build on a trusted host from a clean checkout. Docker daemon access grants powerful host permissions. Keep it limited to administrators. Review the [security notes](../../SECURITY.md) before deployment.

## Build locally

From the repository root, with the machine disconnected, run the following.

```sh
docker compose -p openlaserpi up --build -d --wait
curl -fsS http://127.0.0.1:8787/api/health
```

Use the [initial pairing steps](#first-connection). The host binding is loopback only. No hardware is passed into the container. It uses a read-only root filesystem, a limited temporary filesystem, UID and GID 11073 and a dedicated data volume. A graphical desktop on the Pi is unnecessary.

## Build on another computer

The export tool builds and saves one image for private use. It needs Python 3.11 or newer, Docker with Buildx and Compose, and internet access on the build host. Prefer the same architecture as the destination. A cross-build needs a properly configured [multi-platform builder](https://docs.docker.com/build/building/multi-platform/). Use `arm64` for 64-bit ARM Linux or `amd64` for 64-bit x86 Linux. This workflow does not cover 32-bit hosts.

```sh
python3 scripts/package_container.py --arch arm64 --output artifacts/transfer
```

Keep the printed SHA-256 of `SHA256SUMS` through a separate trusted channel. The output folder must be new. It includes a [saved image](https://docs.docker.com/reference/cli/docker/image/save/), its architecture, version, private tag and image ID in `image.json`, a standalone `compose.yaml` and the checksum list. It contains no server data, identities or credentials from the build host. No image is pushed. This is a local transfer workflow. Before redistributing an image, review the licenses and corresponding source obligations for the OS and runtime packages.

## Load on the target

Prepare Docker Engine and Compose first. Copy the complete transfer directory to private storage. In that directory check the separately recorded hash first. Do not execute a Compose definition or load an archive until its source and contents have been verified.

```sh
sha256sum SHA256SUMS
```

If the result matches, run the following checks and [load the archive](https://docs.docker.com/reference/cli/docker/image/load/).

```sh
sha256sum --check SHA256SUMS &&
docker image load -i openlaserpi.tar.gz
cat image.json
docker image inspect "$(docker compose -p openlaserpi config --images)" --format '{{.Id}} {{.Architecture}}'
```

Stop on any error or if the ID or architecture differs. Use the same Compose project name on future upgrades to retain the volume. The standalone definition has no build context, registry access or device mappings.

```sh
docker compose -p openlaserpi up --no-build --pull never -d --wait
curl -fsS http://127.0.0.1:8787/api/health
```

## First connection

On a trusted local console read the one-time pairing code. Keep the code private and out of logs.

```sh
docker compose -p openlaserpi exec openlaserpi cat /var/lib/openlaserpi/private/setup-code
```

Open `http://127.0.0.1:8787` locally. For a separate computer, first establish a verified [SSH tunnel](linux.md#install-on-the-pi) to the Docker host. Choose your language, create an administrator account and select the simulator. The server removes the code on successful setup. Try **Help → Create practice project**. Ordinary operation requires no internet connection. External integrations and explicit update queries require their respective destinations.

## Maintenance

Keep a tested [backup and recovery key](recovery.md). Before stopping or upgrading, finish or explicitly abort any simulated job, close diagnostics, check the idle simulator and verify the local maintenance guard. Never replace a service while the machine state is unknown.

```sh
docker compose -p openlaserpi exec -T openlaserpi python -I maintenance.py prepare &&
docker compose -p openlaserpi down
```

The first command sets an ephemeral write guard and checks the service's live maintenance state. It refuses to authorize shutdown during work, a fault, real diagnostics or unknown state. The guard keeps pause and abort available. If you decide to stay online after a successful check, run `docker compose -p openlaserpi exec -T openlaserpi python -I maintenance.py cancel`. Docker itself can forcibly kill a service, so only use the controlled path above. Avoid `down -v` on any system with data to keep.

Bring up the verified new build using the same project name. If a volume predates these instructions, check its existing project name and mount before upgrading. Keep the previous image and matching pre-upgrade backup. Do not attach an older server to an upgraded database without a separate rollback plan. The native restart and privileged update actions do not manage containers.

## Optional USB diagnostics

Read the [hardware validation requirements](../hardware/validation.md) first. Only with explicit physical approval and independently isolated motors and laser, a local administrator can add [the diagnostics override](https://github.com/leMax6608/OpenLaserPi/blob/main/deployment/docker/diagnostics.yml) to the source Compose configuration. Set `OLP_DEVICE` to the canonical Linux USB serial character device identified on the host and `OLP_DIALOUT_GID` to its numeric group. Use the same device name inside and outside the container so sysfs can describe it. A USB replacement requires a fresh identity check. No operation unlocks motion or emission.

Inspect the result with `docker compose -p openlaserpi -f docker-compose.yml -f deployment/docker/diagnostics.yml config` before creating the service. Missing metadata means inspection can be unavailable. Never map all of `/dev` or add privileged mode. Physical USB in Docker remains unverified.
