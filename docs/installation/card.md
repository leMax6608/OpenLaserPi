# Prepare a microSD card with OpenLaserPi Setup

[Desktop Setup](setup.md) · [Deutsch](../de/speicherkarte.md)

**Alpha 2 preview.** These steps apply to Setup builds with **Prepare image**. Alpha 1 provides [installation over SSH](setup.md#existing-pi). The image uses Raspberry Pi OS Lite 64-bit. Physical Pi testing is pending. The server starts in simulation.

## 1. Create your image

Install [Raspberry Pi Imager](https://www.raspberrypi.com/software/) and open your [verified desktop package](setup.md#choose-and-verify-a-package). Allow at least 2 GiB of free space on the computer. You can leave the card out for now.

![OpenLaserPi Setup with the microSD option selected](../screenshots/setup-card-en.png)

1. Choose **I need to prepare a microSD card → Prepare image**.
2. Keep **Download the official OS** selected. If you already have the matching file, drag it into the dashed area or click to browse. Setup switches to **Use an existing OS file**.
3. Check the destination and choose **Create image**. Setup makes a new folder. It verifies both the source and the finished image locally. It never uploads your OS file.

<details>
<summary>Which file can I use?</summary>

![Choose the download or select a local OS file](../screenshots/setup-os-en.png)

The bundled changes are specific to [Raspberry Pi OS Lite 64-bit from 2026-12-24](https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2026-12-24/2026-12-24-raspios-trixie-arm64-lite.img.xz). Select the original `.img.xz` or its extracted `.img`. A different edition, even if renamed, will fail verification. With an existing OS, use the [SSH workflow](setup.md#existing-pi). See [image preparation](../architecture/0003-image-preparation.md) for the file format and trust boundary.

</details>

## 2. Write the card in Imager

Use **Raspberry Pi Imager 2.x** and open the catalog from Setup. Selecting the `.img.xz` file directly skips [the metadata Imager needs for customization](https://github.com/raspberrypi/rpi-imager/blob/v2.1.0/doc/os_customisation_formats.md), including Wi-Fi and SSH.

Choose **Open in Raspberry Pi Imager**. Select your Pi model and **OpenLaserPi**. Set a hostname, personal account, password, locale and network. Enable SSH, preferably with your public key, so Setup can connect.

> [!WARNING]
> **Writing erases the entire selected device.** Back up anything you need, disconnect unrelated storage, check the device name and capacity, and only then confirm the write in Imager. Wait for verification to finish.

On Linux, Imager 2.1.0 needs an active network interface to load even a local catalog. A local connection is enough. If you see the offline screen, connect to your LAN and reopen the manifest.

If OpenLaserPi does not appear, choose **Show folder**. In Imager open **App Options → Content Repository → Edit → Use custom file**. Pick `OpenLaserPi.rpi-imager-manifest` and apply the change. The manifest preserves the Wi-Fi and SSH customization steps. Keep all four files in their original folder. Imager adds “Recommended” to the first option in this custom list. The date shown is the Raspberry Pi OS release date. Hardware validation is still pending. [Imager documentation](https://www.raspberrypi.com/documentation/computers/imager.html)

## 3. Connect to the Pi

1. Insert the verified card with the power off. Start the Pi with the laser disconnected. OpenLaserPi installs from the bundled packages on first boot. The Pi needs no internet connection.
2. Wait a few minutes. In Setup select **Find the Pi**, compare the SSH host key on a trusted console and [sign in](setup.md#existing-pi).
3. Choose **Check again** if needed, then **Open web interface**. Setup checks the running server and version on the default port 8787 over SSH. Leave Setup open while using the tunnel.
4. Create your administrator account in the web interface and [run your first simulation](../getting-started/first-job.md).

If anything fails, check the [first boot log](image.md#first-boot-and-recovery). Rebooting will not automatically retry an attempted installation.
