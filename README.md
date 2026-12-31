<img align="right" src="frontend/public/mark.svg" alt="" width="64" height="64">

# OpenLaserPi

[![Quality](https://github.com/leMax6608/OpenLaserPi/actions/workflows/quality.yml/badge.svg?branch=main)](https://github.com/leMax6608/OpenLaserPi/actions/workflows/quality.yml)

OpenLaserPi is a self-hosted web app for laser engraving and cutting. Run it on a Raspberry Pi, draw in your browser and check the toolpath before starting a job. Projects and material presets stay on your server. Once installed, the app works offline.

[Download](docs/installation/downloads.md) · [First job](docs/getting-started/first-job.md) · [Documentation](docs/README.md) · [Deutsch](docs/de/schnellstart.md)

> [!IMPORTANT]
> **Start in simulation.** Alpha 2 includes [experimental USB control](docs/hardware/usb-control.md) that can move a machine and emit laser energy. No physical laser has been qualified. Read the [hardware checklist](docs/hardware/validation.md) before connecting equipment. Alpha 1 supports simulation and inspection only.

![OpenLaserPi running a simulated compass engraving with a live toolpath, work coordinates and job progress](docs/screenshots/overview.png)

## Getting started

| Where to start | Guide |
| --- | --- |
| Pi already running Raspberry Pi OS | [Install or update over SSH](docs/installation/setup.md#existing-pi) with [OpenLaserPi Setup](docs/installation/downloads.md#server-and-setup) |
| New microSD card | [Prepare an image in Setup](docs/installation/card.md) with a build that supports **Prepare image** (Alpha 2), then write it with Raspberry Pi Imager |
| Linux server | [Install the systemd service](docs/installation/linux.md#install-the-public-alpha) or use [Docker Compose](docs/installation/linux.md#optional-docker) |
| Try it on this computer | [Run the simulator from source](#run-from-source) |

With the laser disconnected, create a local administrator account and keep **Simulation** selected. Choose **Create practice project** on Overview to [run the compass](docs/getting-started/first-job.md) at zero power.

## Features

- Draw shapes and text in [Studio](docs/getting-started/studio.md) or import a bitmap. [Split SVG colors and DXF layers](docs/getting-started/studio.md#assign-colors-or-layers) into engraving and cutting operations.
- [Make name tags](docs/getting-started/studio.md#make-name-tags) from a column of names, add mounting holes or [engrave a QR code](docs/getting-started/studio.md#engrave-a-qr-code).
- Save your own **Cut** and **Engrave** settings for each [material and thickness](docs/getting-started/studio.md#material-workflow), then reuse them on individual layers.
- Preview G-code, including [compatible LightBurn exports](docs/integrations/lightburn.md), and check bounds before each job.
- Inspect planned moves and original G-code, monitor a job and review its history.
- Read live GRBL status over USB and [complete a saved profile](docs/hardware/usb-control.md#connecting-a-saved-laser) from one connection.
- Connect a [GRBL 1.1 XY controller](docs/hardware/usb-control.md) on an approved Linux installation with independent protection and local supervision.
- Add a [camera](docs/integrations/cameras.md) or monitor the server with [Home Assistant](docs/integrations/mqtt.md).

<details>
<summary>View the Studio editor</summary>

![Studio editing a coaster with separate engraving and cutting layers](docs/screenshots/studio.png)

[Make this coaster](docs/getting-started/studio.md#make-the-summit-coaster)

</details>

## Run from source

You need Git, Make, Python 3.12, uv 0.14.0, Node.js 24.24.0 and pnpm 11.25.0.

```sh
git clone https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup
make demo
```

Open [127.0.0.1:8787](http://127.0.0.1:8787). The demo binds to loopback and disables serial control and USB diagnostics. Stop the server with Ctrl+C. Your data stays in `.local/demo`.

## Contributing

See the [contributing guide](CONTRIBUTING.md) for development and tests. Check the [changelog](CHANGELOG.md) for changes since [v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1).

[Get help](SUPPORT.md) · [Report a bug](https://github.com/leMax6608/OpenLaserPi/issues/new/choose) · [Report a vulnerability privately](SECURITY.md)

## License

[MIT](LICENSE) · [Third-party notices](NOTICE.md)
