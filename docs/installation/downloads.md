# Downloads for v0.1.0-alpha.1

This [public prerelease](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) is for design, simulation and read-only diagnostics. Physical control is locked. [Deutsch](../de/schnellstart.md) · [Setup auf Deutsch](../de/setup.md).

These are the digests of the files independently downloaded after the [release run](https://github.com/leMax6608/OpenLaserPi/actions/runs/52318136699) at [23e9450](https://github.com/leMax6608/OpenLaserPi/commit/23e945078fc1f6105d09fd0aea4d97cef3f328c9). Compare the full SHA-256 before opening a file. These hashes are recorded in the source history. They do not authenticate the publisher independently of GitHub. Stop if anything differs.

## Server and Setup

Use either the [server archive for a manual installation](linux.md) or one [Setup package](setup.md) for your desktop to install that same server on the Pi. Desktop builds are **unsigned** and lack Apple notarization. The last row contains source code for redistributable components.

| Download | SHA-256 |
| --- | --- |
| [Server archive](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-server.tar.gz) | `70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d` |
| [Linux · x64](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-linux-x64-unsigned.tar.gz) | `69856e306f2489aa18ee1dd5a0afab402d9f03b966a452be39e04ba2ecf23665` |
| [macOS · Apple silicon](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-arm64-unsigned.dmg) | `e06761666960b109daa86125a603aa1fc92f92b3088217787758d9f56f71c557` |
| [macOS · Intel](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-x64-unsigned.dmg) | `9a95eb30634b391055babdfc297cf4fde637e562f7b89e5483a87a470edefe5e` |
| [Windows · ARM64](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-arm64-unsigned.exe) | `60bd9af4e4aea1c0726efffb309349c23578e2c5c199108f62747bdd1f7fc3a2` |
| [Windows · x64](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-x64-unsigned.exe) | `3269f7005d0733da1fd7397f881dde2bc8e504f9791498858ebad864dc64bec4` |
| [Third-party sources](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-third-party-sources.zip) | `3a7d15fa9f9541a51c39d00f1cdf2a00ade1ab3861b660282074fa8fd1cb7e6e` |

## Optional offline dependencies

Match the Pi's OS, architecture and Python with the [offline guide](offline.md). An armhf installation requires ARMv7 or newer and remains experimental. Do not mix builds. Leave the ZIP intact.

| Download | SHA-256 |
| --- | --- |
| [bookworm-amd64-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-amd64-cp311.zip) | `e6617e645fd55592eaad781891c52f42174f7ae85b7ac435d2b69887cc88e086` |
| [bookworm-arm64-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-arm64-cp311.zip) | `ddc5d7d1690a759bd3b897774ad80e748b92d470a17cbcf8e62e039a56c15e16` |
| [bookworm-armhf-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-armhf-cp311.zip) | `e3a8e715bd8965a8ba21476662e6439c7f3ace9813997975d2ff49c7b93e1f4f` |
| [trixie-amd64-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-amd64-cp313.zip) | `e10c0a9081cfdda5179e5de9640f0f8f860094070649dcbd483c71a879a3bb4a` |
| [trixie-arm64-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip) | `330f6ca24f803268196bc0890fa6e9be2448ca96b24c5b729b61c3a2e5511587` |
| [trixie-armhf-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-armhf-cp313.zip) | `a20f9a4bc6a0a31bfea7760bd8edb2085f04b7936ef923a57adce22942a39ab9` |

[Build record](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/BUILD.json) · [SHA256SUMS](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/SHA256SUMS) · [Release notes](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) · [Test evidence](../development/validation.md)
