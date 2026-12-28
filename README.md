# OpenLaserPi

**Open-source laser control. Built for everyone.**

A local-first Raspberry Pi server and browser workspace. OpenLaserPi is an early development alpha with virtual motion, GRBL diagnostics and a bilingual web interface.

> **Physical control is locked.** No machine or Raspberry Pi model has been physically validated. A software stop is not an emergency stop. Never run a laser unattended. Follow the manufacturer's manual and use independent protective measures.

![OpenLaserPi setup running in Chromium](docs/screenshots/welcome.png)

## Run from source

Use Python 3.12, uv 0.14.0, Node 24 and pnpm 11.25.0. Start with a clean terminal in the project directory.

```sh
git clone https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup
make demo
```

Open [the local server](http://127.0.0.1:8787). Choose English or German, create an administrator and select **Simulation**. The demo persists in `.local/demo`. No serial port is opened.

## Development

```sh
make check test audit
pnpm --dir frontend exec playwright install chromium --only-shell
make e2e
```

The [architecture decision](docs/architecture/0001-boundaries.md), [delivery checklist](ROADMAP.md) and [security notes](SECURITY.md) describe scope and limitations. Original code is under the [MIT license](LICENSE).
