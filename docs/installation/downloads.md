# Download OpenLaserPi

[v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) · [Installation](setup.md) · [Deutsch](../de/downloads.md)

OpenLaserPi Setup runs on your computer and installs the server on your Raspberry Pi. **Choose the processor of your computer.**

> [!IMPORTANT]
> **Simulation only.** Keep the laser disconnected. Desktop packages are unsigned. Check the SHA-256 before opening a file.

## Server and Setup

| Computer | Setup | Size |
| --- | --- | ---: |
| Windows · Intel / AMD | [x64 · EXE](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-x64-unsigned.exe) | 36.3 MB |
| Windows · ARM | [ARM64 · EXE](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-arm64-unsigned.exe) | 27.1 MB |
| Mac · Apple silicon | [ARM64 · DMG](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-arm64-unsigned.dmg) | 42.1 MB |
| Mac · Intel | [x64 · DMG](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-x64-unsigned.dmg) | 46.3 MB |
| Linux · Intel / AMD | [x64 · TAR.GZ](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-linux-x64-unsigned.tar.gz) | 71.6 MB |

On Windows, check [Settings → System → About](https://support.microsoft.com/en-gb/windows/experience/find-information-about-your-windows-device) for the system type. On a Mac, check [Apple menu → About This Mac](https://support.apple.com/en-us/116943). An M-series chip means Apple silicon.

**Next** · [Install on your Pi using SSH](setup.md#existing-pi).

For a terminal installation, use the [server archive and installation commands](linux.md#install-the-public-alpha).

## Check your download

Open a terminal in the download folder. Replace FILE with the downloaded filename. Compare the entire result with the matching row below. Stop if anything differs.

- Windows · `(Get-FileHash -Algorithm SHA256 -LiteralPath '.\FILE.exe').Hash`
- macOS · `shasum -a 256 FILE.dmg`
- Linux · `sha256sum FILE.tar.gz`

<details>
<summary>Show SHA-256 checksums for Setup, server and sources</summary>

| File | SHA-256 |
| --- | --- |
| [Windows · Intel / AMD](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-x64-unsigned.exe) | `3269f7005d0733da1fd7397f881dde2bc8e504f9791498858ebad864dc64bec4` |
| [Windows · ARM](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-arm64-unsigned.exe) | `60bd9af4e4aea1c0726efffb309349c23578e2c5c199108f62747bdd1f7fc3a2` |
| [Mac · Apple silicon](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-arm64-unsigned.dmg) | `e06761666960b109daa86125a603aa1fc92f92b3088217787758d9f56f71c557` |
| [Mac · Intel](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-x64-unsigned.dmg) | `9a95eb30634b391055babdfc297cf4fde637e562f7b89e5483a87a470edefe5e` |
| [Linux · Intel / AMD](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-linux-x64-unsigned.tar.gz) | `69856e306f2489aa18ee1dd5a0afab402d9f03b966a452be39e04ba2ecf23665` |
| [Server archive](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-server.tar.gz) | `70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d` |
| [Third-party sources](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-third-party-sources.zip) | `3a7d15fa9f9541a51c39d00f1cdf2a00ade1ab3861b660282074fa8fd1cb7e6e` |

</details>

These values were verified after publication. They rely on GitHub as a source of trust. The builds have no Apple notarization or Windows publisher signature. Keep operating system protections enabled.

## Optional offline dependencies

Only needed when installing without internet access on the Pi. Match the [OS, architecture and Python version of the Pi](offline.md) and keep the ZIP intact. The armhf build requires ARMv7 or newer.

<details>
<summary>Show packages for Debian 12 and 13</summary>

| Download | SHA-256 |
| --- | --- |
| [bookworm-amd64-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-amd64-cp311.zip) | `e6617e645fd55592eaad781891c52f42174f7ae85b7ac435d2b69887cc88e086` |
| [bookworm-arm64-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-arm64-cp311.zip) | `ddc5d7d1690a759bd3b897774ad80e748b92d470a17cbcf8e62e039a56c15e16` |
| [bookworm-armhf-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-armhf-cp311.zip) | `e3a8e715bd8965a8ba21476662e6439c7f3ace9813997975d2ff49c7b93e1f4f` |
| [trixie-amd64-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-amd64-cp313.zip) | `e10c0a9081cfdda5179e5de9640f0f8f860094070649dcbd483c71a879a3bb4a` |
| [trixie-arm64-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip) | `330f6ca24f803268196bc0890fa6e9be2448ca96b24c5b729b61c3a2e5511587` |
| [trixie-armhf-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-armhf-cp313.zip) | `a20f9a4bc6a0a31bfea7760bd8edb2085f04b7936ef923a57adce22942a39ab9` |

</details>

[SHA256SUMS](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/SHA256SUMS) · [BUILD.json](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/BUILD.json) · [Release run](https://github.com/leMax6608/OpenLaserPi/actions/runs/52318136699) · [23e9450](https://github.com/leMax6608/OpenLaserPi/commit/23e945078fc1f6105d09fd0aea4d97cef3f328c9) · [Test results](../development/validation.md)
