<img align="right" src="frontend/public/mark.svg" alt="" width="76" height="76">

# OpenLaserPi

[![Quality](https://github.com/leMax6608/OpenLaserPi/actions/workflows/quality.yml/badge.svg?branch=main)](https://github.com/leMax6608/OpenLaserPi/actions/workflows/quality.yml)
[![Browser compatibility](https://github.com/leMax6608/OpenLaserPi/actions/workflows/browsers.yml/badge.svg?branch=main)](https://github.com/leMax6608/OpenLaserPi/actions/workflows/browsers.yml)

**OpenLaserPi** is a self-hosted web app for laser cutting and engraving. Draw in your browser, save your own material presets and simulate a job on a Raspberry Pi or a computer. Projects stay on your machine and work offline.

[Download](docs/installation/downloads.md) · [Getting started](#getting-started) · [Documentation](docs/README.md) · [Deutsch](docs/de/schnellstart.md)

> [!IMPORTANT]
> **Alpha · Simulation only.** Physical motion and laser output are disabled. Keep your laser disconnected during setup. [Hardware status](docs/hardware/validation.md)

![OpenLaserPi running a simulated compass engraving with a live toolpath, work coordinates and job progress](docs/screenshots/overview.png)

## Getting started

Choose how you want to run OpenLaserPi.

- **Raspberry Pi** — [Download OpenLaserPi Setup](docs/installation/downloads.md#server-and-setup) for Windows, macOS or Linux. [Connect to your Pi](docs/installation/setup.md) over SSH and open the web interface from Setup.
- **Linux server** — [Install the systemd service](docs/installation/linux.md#install-the-public-alpha) or use [Docker Compose](docs/installation/linux.md#optional-docker).
- **Local development** — [Run the simulator from source](#run-from-source). No Pi required.

Create your local administrator account, select **Simulation** and open **Help → Create practice project**. Follow the [first job guide](docs/getting-started/first-job.md) to preview and run the compass above.

## Features

- Draw shapes and text in [Studio](docs/getting-started/studio.md) or import SVG, DXF and bitmap files.
- Keep separate **Cut** and **Engrave** settings for each [material and thickness](docs/getting-started/studio.md#material-workflow).
- Preview G-code, including [compatible LightBurn exports](docs/integrations/lightburn.md), and check bounds before each job.
- Track simulated jobs from your phone or computer. Review settings and results in the job history.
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
