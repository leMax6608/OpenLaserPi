# OpenLaserPi documentation

[English](../README.md) · [Deutsch](de/schnellstart.md) · [Downloads](installation/downloads.md) · [Release history](../CHANGELOG.md)

![Open-source laser control. Built for everyone.](../assets/branding/header.svg)

OpenLaserPi runs on a local server. Choose English or German during setup or change language later in Settings. The simulator works without a machine. Alpha 2 adds [experimental GRBL control](hardware/usb-control.md) after separate local qualification. [Deutsche USB-Anleitung](de/usb-steuerung.md).

## Install

| I want to… | Guide |
| --- | --- |
| Set up a Pi from Windows, macOS or Linux | [OpenLaserPi Setup](installation/setup.md) or [a new microSD card](installation/card.md) |
| Use the terminal on Raspberry Pi OS Lite | [Native installation](installation/linux.md) |
| Install without internet on the Pi | [Offline packages](installation/offline.md) or [a local OS image](installation/image.md) |
| Run a container | [Docker Compose](installation/linux.md#optional-docker) and [offline transfer](installation/docker.md) |
| Try a development build on this computer | [Run from source](../README.md#run-from-source) |

## Use OpenLaserPi

1. [Run your first simulated job](getting-started/first-job.md) using the included compass design.
2. [Make a coaster](getting-started/studio.md#make-the-summit-coaster) and edit [objects and layers](getting-started/studio.md#objects-and-layers).
3. [Build a material library](getting-started/studio.md#material-workflow) and [compare a range of settings](getting-started/studio.md#compare-values-and-keep-a-new-preset).
4. [Import a design](getting-started/studio.md#file-support-and-boundaries) or [check an exported G-code file](integrations/lightburn.md).
5. [Organize a series, plan offcuts and compare earlier jobs](getting-started/workshop.md).

See [supported G-code](configuration/gcode.md) for limits on units, coordinates and commands. Before considering a USB connection, read the [controller notes](hardware/controllers.md) and [hardware checklist](hardware/validation.md). Even opening a serial port can reset a controller. A software stop cannot replace an independent emergency stop. Always supervise physical equipment in person.

## Manage a server

- [Accounts, roles and API tokens](configuration/accounts.md)
- [LAN access and HTTPS](installation/https.md)
- [Backups, recovery and updates](installation/recovery.md)
- [Camera setup and alignment](integrations/cameras.md)
- [MQTT and Home Assistant](integrations/mqtt.md)
- [Troubleshooting](troubleshooting/README.md) and [support](../SUPPORT.md)

## Develop and extend

A single FastAPI service owns the controller and job queue. SQLite stores versioned records and the server delivers the React client as static files. Browsers receive machine state over authenticated WebSockets. The Pi needs no desktop or Node.js runtime.

- [Server architecture](architecture/0001-boundaries.md), [desktop setup](architecture/0002-desktop.md), [image preparation](architecture/0003-image-preparation.md) and [threat and hazard model](architecture/threat-and-hazard-model.md)
- [HTTP API and WebSocket events](api/http.md), [machine profiles](api/profiles.md), [Studio and preset formats](api/studio.md) and [extension API](../plugins/README.md)
- [Validation log](development/validation.md), [performance measurements](development/performance.md) and [release process](development/release.md)
- [Roadmap](../ROADMAP.md), [contribution guide](../CONTRIBUTING.md), [code of conduct](../CODE_OF_CONDUCT.md) and [security policy](../SECURITY.md)
