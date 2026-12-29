# Build a local Raspberry Pi OS Lite image

**Experimental.** This is an alternative to [installing on an existing system](linux.md). It prepares a private image **file** for the [official Raspberry Pi Imager](https://www.raspberrypi.com/software/). OpenLaserPi never selects a drive or writes a card. See the [validation matrix](../development/validation.md) for what has actually been exercised. No board, removable media or laser has been qualified.

The packaged development version after alpha 1 can also [prepare a microSD image in Setup](card.md). The instructions below cover the manual Linux build.

## Inputs

Use a non-root account on Linux with Python 3.11 or newer, e2fsprogs, xz-utils, a filesystem supporting hard links and at least 8 GiB free in a personal folder. Obtain the source checkout, server archive and Debian 13 **arm64 cp313** [wheel pack](offline.md) for exactly the same build. The builder is in the source checkout. It is not a desktop installer.

The [pinned metadata](https://github.com/leMax6608/OpenLaserPi/blob/main/deployment/image/raspios-lite.json) uses the 2026-12-24 Raspberry Pi OS Lite 64-bit image, its [official compressed SHA-256](https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2026-12-24/2026-12-24-raspios-trixie-arm64-lite.img.xz.sha256) and the raw size and digest from the [Raspberry Pi OS index](https://downloads.raspberrypi.com/os_list_imagingutility_v4.json). Review the file in your chosen checkout. A change to that base needs a new review. The operating system retains its own licenses. This project publishes the recipe without redistributing the base OS.

The builder leaves at least 2 GiB free after the seed is in place, excluding filesystem reservations. On a first boot, the OS [swap manager](https://github.com/raspberrypi/rpi-swap/blob/master/man/man5/swap.conf.5) can allocate up to half of available space by default. Installation still requires 512 MiB free after OS setup. Allow extra space for projects, camera captures and backups.

## Build and verify

This complete example for the public alpha requires Git and curl in addition to the tools above. Run in a fresh directory as a regular user. Check the [input digests](downloads.md) first. Use the same tagged checkout for the builder, server and wheels. The builder rejects a server from a different version.

```sh
(
  set -eu
  git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/leMax6608/OpenLaserPi.git OpenLaserPi-0.1.0-alpha.1
  cd OpenLaserPi-0.1.0-alpha.1
  test "$(git rev-parse HEAD)" = 23e945078fc1f6105d09fd0aea4d97cef3f328c9
  url=https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1
  server=openlaserpi-0.1.0-alpha.1-server.tar.gz
  wheels=openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip
  for file in "$server" "$wheels"; do
    curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 "$url/$file" -o "$file"
  done
  out="$HOME/OpenLaserPi-Imager"
  python3 -I scripts/prepare_image.py --download-base \
    --server "$server" --server-sha256 70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d \
    --wheels "$wheels" --wheels-sha256 330f6ca24f803268196bc0890fa6e9be2448ca96b24c5b729b61c3a2e5511587 \
    --output "$out"
  cd "$out"
  sha256sum --check openlaserpi-0.1.0-alpha.1-trixie-arm64.img.xz.sha256
)
```

For an offline build, substitute `--base /absolute/path/to/2026-12-24-raspios-trixie-arm64-lite.img.xz` for `--download-base`. Never point this command at a device. The builder requires regular files, checks both OS digests and lengths, validates the archives and partition layout and modifies a temporary copy of the ext4 partition. It checks the filesystem, reads every inserted file back and verifies the recompressed image. Existing outputs are refused. For another build use a new personal directory.

### Optional 32-bit image from source

The development builder after alpha 1 also accepts `--arch armhf --download-base`. Use the same steps on a matching source build with `openlaserpi-0.1.0-alpha.2-wheels-trixie-armhf-cp313.zip` and its own `--wheels-sha256`, the matching server and its digest, and a separate empty output directory. The resulting image is `openlaserpi-0.1.0-alpha.2-trixie-armhf.img.xz`. The 64-bit pack cannot be reused.

The [32-bit metadata](https://github.com/leMax6608/OpenLaserPi/blob/main/deployment/image/raspios-lite-armhf.json) pins Raspberry Pi OS Lite from 2026-12-25 by [download digest](https://downloads.raspberrypi.com/raspios_lite_armhf/images/raspios_lite_armhf-2026-12-25/2026-12-25-raspios-trixie-armhf-lite.img.xz.sha256) and expanded digest from the OS index. The wheel pack needs ARMv7 or newer. The first Pi Zero, Zero W and Pi 1 are excluded. The device list filters the local catalog and does not indicate hardware verification. Desktop Setup uses 64-bit Lite.

## Write with Imager

1. Keep the image and manifest together at the original absolute path. The generated manifest contains a local file URL and no Wi-Fi, SSH or login credentials. Open `OpenLaserPi.rpi-imager-manifest` in Imager. If file association is unavailable, choose it under **App Options → Content Repository → Edit → Use custom file**. Apply and restart. See [Raspberry Pi's guide to local manifests](https://github.com/raspberrypi/rpi-imager/blob/main/doc/local_json/README.md).
2. Select the matching board and OpenLaserPi entry. Device choices filter the image format only. Set a hostname, time zone, personal user, network and SSH with your **public** key. If customization is unavailable, stop and check the manifest. The ordinary **Use custom** disk image option can lose that metadata.
3. **Imager erases the entire selected device.** Back it up, disconnect unrelated storage, inspect the removable device and capacity and confirm in Imager only when certain. Allow write verification to finish before removal. Return Imager to its standard repository afterwards.
4. Boot the Pi with the laser disconnected. Verify its SSH host key independently using the local console before connecting. Allow time for OS setup, filesystem expansion and installation. This recipe does not contain a default login.

## First boot and recovery

A systemd timer schedules local installation after the initial boot. The service waits for the multi-user target and the final cloud-init phase if scheduled. This separates the install from [systemd target ordering](https://www.freedesktop.org/software/systemd/man/latest/systemd.target.html) and [cloud-final](https://github.com/canonical/cloud-init/blob/main/systemd/cloud-final.service). The root-only seed under `/usr/local/share/openlaserpi-seed` includes the server and matching wheel archive. Provisioning writes an `attempted` marker **before** checking the seed, runs the standard offline installer and writes `completed` only after success. An existing installation or attempt blocks another automatic install.

```sh
systemctl status openlaserpi --no-pager
sudo journalctl -b -u openlaserpi-firstboot.service --no-pager
sudo ls -l /usr/local/share/openlaserpi-seed
curl -fsS http://127.0.0.1:8787/api/health
```

The server listens on loopback. From your computer, replacing the account and hostname, keep `ssh -N -L 8787:127.0.0.1:8787 YOUR_USER@openlaserpi.local` open, then open [the setup page](http://127.0.0.1:8787). Choose Simulation and create a local administrator. USB diagnosis and external access remain off.

If provisioning stops, inspect the journal, storage and `cloud-init status --long`. A reboot does not retry an attempted installation. Do not remove the marker to force it. Check any partial installation before using the [manual offline installer](offline.md#install-from-verified-media) with independently verified artifacts. Back up existing data first. Use the same [service, upgrade and removal procedures](linux.md#administration-and-rollback) as for a native installation.

## Evidence boundary

The [2026-12-28 boot check](https://github.com/leMax6608/OpenLaserPi/actions/runs/52309584007) passed on an ARM64 runner with the pinned 2026-12-24 Raspberry Pi OS Lite files. The first boot applied synthetic [cloud-init](https://www.raspberrypi.com/news/cloud-init-on-raspberry-pi-os/) data on the firmware partition and installed from the local seed. The second boot started the installed service without running the provisioning unit again. Both checks saw loopback-only service health, a database with no application accounts, credentials or jobs, and a locked guest OS account. The test guest had no network adapter. This test makes no claims about SSH access or unrelated board services.

The [64-bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261358/job/161974044953) and [32-bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261343/job/161974043873) guests also completed two boots with 512 MiB each. After the second startup check a temporary user in each test copy ran a 60,002-block preflight. See the [memory measurements](../development/performance.md#constrained-offline-guest).

Those checks used synthetic cloud-init data and a separate locked first-user file. The next test uses the [Imager 2.1.0 generator](https://github.com/raspberrypi/rpi-imager/blob/59702384339f6096b9b84c98935384564a705fd1/src/customization_generator.cpp) for the account and SSH settings, plus its [NoCloud metadata and boot parameter](https://github.com/raspberrypi/rpi-imager/blob/59702384339f6096b9b84c98935384564a705fd1/src/cmdline_params.h). The pinned code runs inside a disposable build container without an OS image or any media attached. A temporary process generates a key in memory and exports only the public key. The test checks the generated settings and gives only a private guest copy the new user data. It requires the requested hostname, the same instance ID across boots, a locked password, the exact authorized public key and key-only SSH.

The image workflow checks the extracted userspace with networking disabled. Both versions use [QEMU virt](https://www.qemu.org/docs/master/system/arm/virt.html) with a Debian ARM64 or ARMv7 kernel, a read-only module filesystem, loopback only, a fixed-size disk and a guest-only assertion service. Neither the test data nor the kernel go into the Imager file. See the [validation log](../development/validation.md) for completed runs. Virtual boots cannot establish Pi firmware, bootloader, physical Imager customization, Wi-Fi, SSH login from another host, SD reliability or the behavior of any physical protection.
