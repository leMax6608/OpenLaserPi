# OpenLaserPi herunterladen

[v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) · [Einrichtung](setup.md) · [English](../installation/downloads.md)

OpenLaserPi Setup läuft auf deinem Computer und installiert den Server auf dem Raspberry Pi. **Wähle den Prozessor deines Computers.**

> [!IMPORTANT]
> **Nur Simulation.** Lass den Laser getrennt. Die Pakete sind unsigniert. Prüfe vor dem Öffnen die SHA-256-Prüfsumme.

## Server und Setup

| Computer | Setup | Größe |
| --- | --- | ---: |
| Windows · Intel / AMD | [x64 · EXE](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-x64-unsigned.exe) | 36,3 MB |
| Windows · ARM | [ARM64 · EXE](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-arm64-unsigned.exe) | 27,1 MB |
| Mac · Apple silicon | [ARM64 · DMG](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-arm64-unsigned.dmg) | 42,1 MB |
| Mac · Intel | [x64 · DMG](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-x64-unsigned.dmg) | 46,3 MB |
| Linux · Intel / AMD | [x64 · TAR.GZ](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-linux-x64-unsigned.tar.gz) | 71,6 MB |

Unter Windows findest du den Systemtyp in [Einstellungen → System → Info](https://support.microsoft.com/de-de/windows/experience/find-information-about-your-windows-device). Auf dem Mac steht der Chip unter [Apple-Menü → Über diesen Mac](https://support.apple.com/de-de/116943). Bei einem Chip der M-Serie wählst du Apple silicon.

**Weiter** · [Über SSH auf dem Pi installieren](setup.md#pi-vorbereiten-und-verbinden).

Für die Installation im Terminal findest du das [Serverarchiv und alle Befehle in der Anleitung für den Pi](installation.md#auf-dem-raspberry-pi).

## Download prüfen

Öffne im Download-Ordner ein Terminal. Ersetze DATEI durch den Namen der heruntergeladenen Datei. Vergleiche das vollständige Ergebnis mit der passenden Zeile unten. Bei Abweichungen brich ab.

- Windows · `(Get-FileHash -Algorithm SHA256 -LiteralPath '.\DATEI.exe').Hash`
- macOS · `shasum -a 256 DATEI.dmg`
- Linux · `sha256sum DATEI.tar.gz`

<details>
<summary>SHA-256 für Setup, Server und Quellarchive anzeigen</summary>

| Datei | SHA-256 |
| --- | --- |
| [Windows · Intel / AMD](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-x64-unsigned.exe) | `3269f7005d0733da1fd7397f881dde2bc8e504f9791498858ebad864dc64bec4` |
| [Windows · ARM](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-windows-arm64-unsigned.exe) | `60bd9af4e4aea1c0726efffb309349c23578e2c5c199108f62747bdd1f7fc3a2` |
| [Mac · Apple silicon](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-arm64-unsigned.dmg) | `e06761666960b109daa86125a603aa1fc92f92b3088217787758d9f56f71c557` |
| [Mac · Intel](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-macos-x64-unsigned.dmg) | `9a95eb30634b391055babdfc297cf4fde637e562f7b89e5483a87a470edefe5e` |
| [Linux · Intel / AMD](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-linux-x64-unsigned.tar.gz) | `69856e306f2489aa18ee1dd5a0afab402d9f03b966a452be39e04ba2ecf23665` |
| [Serverarchiv](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-server.tar.gz) | `70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d` |
| [Quellcode der Bibliotheken](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/OpenLaserPi-Setup-0.1.0-alpha.1-third-party-sources.zip) | `3a7d15fa9f9541a51c39d00f1cdf2a00ade1ab3861b660282074fa8fd1cb7e6e` |

</details>

Diese Werte wurden nach der Veröffentlichung überprüft. Du vertraust dabei GitHub als Quelle. Den Paketen fehlen die Apple-Beglaubigung und die Windows-Herausgebersignatur. Lass die Schutzfunktionen deines Betriebssystems aktiviert.

## Optionale Offline-Pakete

Nur für eine Installation ohne Internetzugang auf dem Pi. Wähle das Paket passend zu [System, Architektur und Python auf dem Pi](installation.md#ohne-internetverbindung-installieren). Lass das ZIP unverändert. Die Ausgabe für armhf erfordert ARMv7 oder neuer.

<details>
<summary>Pakete für Debian 12 und 13 anzeigen</summary>

| Download | SHA-256 |
| --- | --- |
| [bookworm-amd64-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-amd64-cp311.zip) | `e6617e645fd55592eaad781891c52f42174f7ae85b7ac435d2b69887cc88e086` |
| [bookworm-arm64-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-arm64-cp311.zip) | `ddc5d7d1690a759bd3b897774ad80e748b92d470a17cbcf8e62e039a56c15e16` |
| [bookworm-armhf-cp311.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-bookworm-armhf-cp311.zip) | `e3a8e715bd8965a8ba21476662e6439c7f3ace9813997975d2ff49c7b93e1f4f` |
| [trixie-amd64-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-amd64-cp313.zip) | `e10c0a9081cfdda5179e5de9640f0f8f860094070649dcbd483c71a879a3bb4a` |
| [trixie-arm64-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip) | `330f6ca24f803268196bc0890fa6e9be2448ca96b24c5b729b61c3a2e5511587` |
| [trixie-armhf-cp313.zip](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/openlaserpi-0.1.0-alpha.1-wheels-trixie-armhf-cp313.zip) | `a20f9a4bc6a0a31bfea7760bd8edb2085f04b7936ef923a57adce22942a39ab9` |

</details>

[SHA256SUMS](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/SHA256SUMS) · [BUILD.json](https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/BUILD.json) · [Build-Protokoll](https://github.com/leMax6608/OpenLaserPi/actions/runs/52318136699) · [23e9450](https://github.com/leMax6608/OpenLaserPi/commit/23e945078fc1f6105d09fd0aea4d97cef3f328c9) · [Testergebnisse](../development/validation.md)
