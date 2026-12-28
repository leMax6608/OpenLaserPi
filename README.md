# OpenLaserPi

![Open-source laser control. Built for everyone.](assets/branding/header.svg)

**Design a part in your browser, inspect the toolpaths and run the entire job on a virtual laser.** A single local server stores projects, presets, files and job history. Open it from a computer, tablet or phone. Choose English or German during setup and switch at any time. No external account or Internet connection is required for daily use.

[Deutsch](docs/de/schnellstart.md) · [Install on a Pi](docs/installation/linux.md) · [Desktop Setup](docs/installation/setup.md) · [Studio tutorial](docs/getting-started/studio.md) · [Test evidence](docs/development/validation.md)

> [!WARNING]
> **Alpha · Physical motion and laser output are locked.** Real USB support is limited to supervised, read-only diagnostics. Even opening a port can reset a controller. Isolate laser and motor power independently. No Raspberry Pi or laser model has been physically qualified. A software stop, preview or camera cannot serve as a safety device. Follow the [hardware validation plan](docs/hardware/validation.md) and the manufacturer's instructions.

![OpenLaserPi running a virtual compass job. The overview shows the path and separate sent, accepted and executed block counts.](docs/screenshots/overview.png)

## Try a project

1. [Start a server](#install), open the local address and create your administrator account. Select **Simulation** and keep the virtual profile.
2. Open **Help → Create practice project**. Both layers of [Compass rose](examples/compass.openlaserpi.json) start at 0% power. The guide and this drawing work offline. For another design, follow the [Summit coaster tutorial](docs/getting-started/studio.md) to create the two layers shown below.
3. In **Studio**, select an object or layer. Choose **Cut** or **Engrave** and set speed, power and passes independently. Preset values are copied into the project. All examples are illustrative and unverified on real material.
4. Save the design. Choose **Generate G-code** to check the paths, travel, dimensions, effective settings and estimated duration. Save a separate machine file and add it to the queue.
5. In **Jobs**, open the preflight, inspect the profile and position, and authorize one simulation. Try pausing and resuming it. Review its final state in history. Nothing starts the next job for you.

![Studio editing the Summit coaster. A line engraving and circular cut use separate settings.](docs/screenshots/studio.png)

**Planning for an S30?** The development version can [create a separate simulation](docs/api/profiles.md#rehearsing-a-physical-profile-after-alpha1) using your measured work area or a documented frame size. Copy selected presets such as a personal 4 mm wood cut. Try the design without touching USB. The original settings remain unchanged. A simulation cannot establish suitable material parameters.

### Working with an existing file

Upload a compatible ASCII `.gcode`, `.nc` or `.gc` under **Files**. [Try this zero-power outline](examples/outline.gcode). A compiled file stays separate from editable designs. Review the [supported G-code](docs/configuration/gcode.md) and the [LightBurn file exchange guide](docs/integrations/lightburn.md) before importing. Direct LightBurn control is unsupported.

After alpha.1, [compare a file with your saved material](docs/integrations/lightburn.md#comparing-a-compiled-file-after-alpha1) without changing a single command. Inspect feed, power and coordinates, declare the exporter’s maximum S value or require the reviewed starting position. See the [five checked program texts and limits](docs/integrations/lightburn.md#posted-program-texts-tested-on-2026-12-28).

Use **Materials → New material** to define a thickness such as **4 mm** and your own cut and engraving settings. Save one or both processes as personal presets or share copies with your workshop. Stars are personal. Use **Choose material** on a Studio layer. [German walkthrough with a screenshot](docs/de/schnellstart.md#eigene-vorlagen-für-holz-und-andere-materialien).

Studio accepts a documented subset of SVG and DXF, single-frame PNG, JPEG and BMP, and experimental local rendering of a selected PDF page. It supports text outlines, path editing, transforms, layers, fill, grayscale and dithering. [Material presets and test patterns](docs/getting-started/studio.md#material-workflow) use the same validation path as other projects. PWM is a controller setpoint. Optical power is unknown.

## Install

[Download v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) · [Packages and verified SHA-256 values](docs/installation/downloads.md) · [German installation guide](docs/de/setup.md)

The public alpha includes personal material presets, separate settings for cutting and engraving, test grids and the virtual machine. The `main` branch identifies as `0.1.0-alpha.2` during development. It adds [changes since the release](CHANGELOG.md#unreleased). Follow the [versioned documentation](https://github.com/leMax6608/OpenLaserPi/tree/v0.1.0-alpha.1/docs) for the interface in this build.

| Environment | Start here | Evidence |
| --- | --- | --- |
| Development computer | [Run from source](#run-from-source) | Local macOS arm64 and hosted Ubuntu tests |
| Headless Linux | [Native systemd install](docs/installation/linux.md) or [Docker Compose](docs/installation/linux.md#optional-docker) | Hosted Ubuntu 24.04 amd64 and arm64 |
| Windows x64 or ARM64, Mac Intel or Apple silicon, Linux x64 | [OpenLaserPi Setup](docs/installation/setup.md) installs the server on a separate Linux host over SSH | Native CI builds and package checks. **Unsigned** |
| Raspberry Pi OS Lite 64-bit | [Imager and host preparation](docs/installation/linux.md) · [Build a local image](docs/installation/image.md) · [Deutsch](docs/de/abbild.md) | Image build, isolated userspace and [two offline QEMU boots](https://github.com/leMax6608/OpenLaserPi/actions/runs/52309584007) tested. No board tested. Experimental [ARMv7 offline path](docs/installation/offline.md) |

The server package includes the web application. There is also a [local Docker transfer workflow](docs/installation/docker.md#build-on-another-computer). A Pi needs neither a desktop nor Node.js. The first install downloads dependencies unless they have been prepared separately. Keep the service on loopback and use the SSH tunnel. Protect accounts, designs and camera streams. Do not forward the service to the Internet.

## Run from source

Use Git, Make, Python 3.12, uv 0.14.0, Node 24.24.0 and pnpm 11.25.0 in a POSIX shell.

```sh
git clone https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup
make demo
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). Demo data persists in `.local/demo`. There is no default password. Stop the development server with Ctrl+C. For the desktop setup wizard use `make desktop`.

## How it works

The prebuilt React client talks to a single FastAPI service over same-origin HTTP and authenticated WebSockets. SQLite holds versioned records. The server stores file contents by hash. A machine owner arbitrates commands, and a background scheduler runs jobs independently of the browser. Approvals expire, belong to one credential and are invalidated by relevant changes. An interrupted job stays interrupted.

| Component | Available in this alpha | Boundary |
| --- | --- | --- |
| Control | Jog, home, set origin, frame with output disabled, pause, abort and recover in simulation | Physical commands blocked. No raw serial tunnel or automatic resume |
| [Controllers](docs/hardware/controllers.md) | GRBL 1.1 diagnostic transactions and short status observations tested over software serial ports | grblHAL and FluidNC parser fixtures. Marlin offline reports only. S30 profile requires identification |
| [Camera](docs/integrations/cameras.md) | Authenticated previews, stills, calibration, overlays and interval capture | Tested with synthetic images and local streams. No optical qualification |
| [Home Assistant and MQTT](docs/integrations/mqtt.md) | Discovery, availability, job events, workshop telemetry | Read-only publication. No start, resume or G-code topics |
| [Extensions](plugins/README.md) | Versioned, digest-reviewed declarative packages and example extensions | Local installation. No executable plugins |
| [System](docs/installation/recovery.md) | Diagnostics, encrypted backups, restore, release checks and staging | Explicit local privileged apply. No firmware updates |

### Documentation

- **Operate** · [Accounts and roles](docs/configuration/accounts.md) · [Troubleshooting](docs/troubleshooting/README.md) · [Backups in German](docs/de/sicherung.md)
- **Understand** · [Architecture](docs/architecture/0001-boundaries.md) · [Threat and hazard model](docs/architecture/threat-and-hazard-model.md) · [Measurements](docs/development/performance.md)
- **Integrate** · [HTTP and events](docs/api/http.md) · [Machine profiles](docs/api/profiles.md) · [Studio formats](docs/api/studio.md) · [Read-only example](examples/monitor.py)
- **Participate** · [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Private security reporting](SECURITY.md)

## Development

```sh
make check test audit
pnpm --dir frontend exec playwright install chromium --only-shell
make e2e
make desktop-check
make benchmark
```

For a separate development directory and configurable limits see the [sample environment](.env.example). The browser suite uses isolated servers and private data directories. Never point automated tests at real equipment. Review the [quality gates and remaining work](ROADMAP.md), [changes](CHANGELOG.md) and [dependency advisory](SECURITY.md#dependency-review).

Original code is available under the [MIT license](LICENSE). See [third-party notices](NOTICE.md) for bundled components and redistribution requirements.
