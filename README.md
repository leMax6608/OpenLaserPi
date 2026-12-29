<img align="right" src="frontend/public/mark.svg" alt="" width="64" height="64">

# OpenLaserPi

[![Quality](https://github.com/leMax6608/OpenLaserPi/actions/workflows/quality.yml/badge.svg?branch=main)](https://github.com/leMax6608/OpenLaserPi/actions/workflows/quality.yml)

**OpenLaserPi** is a self-hosted web app for laser cutting and engraving. Draw in your browser, save your own material presets and simulate a job on a Raspberry Pi or a computer. Projects stay on your machine and work offline.

[Download](docs/installation/downloads.md) · [Start here](#getting-started) · [Docs](docs/README.md) · [Deutsch](docs/de/schnellstart.md)

> [!IMPORTANT]
> **Alpha · Start with simulation.** The alpha.1 download supports simulation and inspection. The development server adds [experimental USB control](docs/hardware/usb-control.md) for selected GRBL controllers. It can move a machine and emit laser energy. No physical laser has been qualified. [Hardware checklist](docs/hardware/validation.md)

![OpenLaserPi running a simulated compass engraving with a live toolpath, work coordinates and job progress](docs/screenshots/overview.png)

## Getting started

Choose how you want to run OpenLaserPi.

- **Raspberry Pi** — [Download OpenLaserPi Setup](docs/installation/downloads.md#server-and-setup) for Windows, macOS or Linux. [Connect to your Pi](docs/installation/setup.md) over SSH and open the web interface from Setup.
- **Linux server** — [Install the systemd service](docs/installation/linux.md#install-the-public-alpha) or use [Docker Compose](docs/installation/linux.md#optional-docker).
- **Local development** — [Run the simulator from source](#run-from-source). No Pi required.

Create your local administrator account, select **Simulation** and choose **Create practice project** on Overview. Follow the [first job guide](docs/getting-started/first-job.md) to preview and run the compass above.

## Features

- Draw shapes and text in [Studio](docs/getting-started/studio.md) or import a bitmap. [Split SVG colors and DXF layers](docs/getting-started/studio.md#assign-colors-or-layers) into engraving and cutting operations.
- [Make name tags](docs/getting-started/studio.md#make-name-tags) from a column of names, add mounting holes or [engrave a QR code](docs/getting-started/studio.md#engrave-a-qr-code).
- Keep separate **Cut** and **Engrave** settings for each [material and thickness](docs/getting-started/studio.md#material-workflow).
- Preview G-code, including [compatible LightBurn exports](docs/integrations/lightburn.md), and check bounds before each job.
- Inspect planned moves and original G-code, monitor a job and review its history.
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

Open [127.0.0.1:8787](http://127.0.0.1:8787). Stop the server with Ctrl+C. Your data stays in `.local/demo`.

## Contributing

See the [contributing guide](CONTRIBUTING.md) for development and tests. Check the [changelog](CHANGELOG.md) for changes since [v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1).

[Get help](SUPPORT.md) · [Report a bug](https://github.com/leMax6608/OpenLaserPi/issues/new/choose) · [Report a vulnerability privately](SECURITY.md)

## License

[MIT](LICENSE) · [Third-party notices](NOTICE.md)
