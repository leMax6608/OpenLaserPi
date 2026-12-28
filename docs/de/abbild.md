# Lokales Abbild für Raspberry Pi Imager

Der experimentelle Weg erzeugt unter Linux eine eigene Abbilddatei für Raspberry Pi OS Lite 64 Bit. Der [normale Einrichtungsweg](setup.md) funktioniert mit einem bereits eingerichteten Raspberry Pi OS. Ein echter Pi und Speicherkarten wurden noch nicht geprüft.

Im [ARM64-Test mit QEMU](https://github.com/leMax6608/OpenLaserPi/actions/runs/52309584007) hat der erste Start die Offline-Pakete installiert. Beim zweiten Start lief der Dienst ohne erneute Installation. An beiden Prüfpunkten war die lokale Schnittstelle erreichbar. Es gab keine Anwendungskonten, Anmeldedaten oder Aufträge. Der Test verwendete einen Debian-Kernel, ein gesperrtes Gastkonto und eine private Kopie ohne Netzwerkkarte. Er prüft weder den Bootloader des Pi noch WLAN, SSH oder die Einrichtung einer echten Karte.

## Vorbereitung und Bau

Du brauchst einen Linux-Rechner mit Python ab 3.11, e2fsprogs, xz-utils und mindestens 8 GiB freiem Speicher. Arbeite ohne Root-Rechte im ausgecheckten Projekt. Nach dem Einfügen der Pakete bleiben mindestens 2 GiB im Dateisystem frei. Davon kann das Betriebssystem beim ersten Start Platz für die Auslagerungsdatei reservieren. Die Installation benötigt danach noch 512 MiB. Lege das Serverarchiv und das passende Paket für Trixie, arm64 und Python 3.13 aus demselben Build in `artifacts/` ab. Trage die beiden unabhängig aus einer vertrauenswürdigen Quelle geprüften SHA-256-Werte als jeweils 64 kleine Hexadezimalzeichen ein.

```sh
out="$HOME/OpenLaserPi-Imager"
python3 -I scripts/prepare_image.py --download-base \
  --server artifacts/openlaserpi-0.1.0-alpha.1-server.tar.gz \
  --server-sha256 SERVER_PRUEFSUMME \
  --wheels artifacts/openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip \
  --wheels-sha256 PAKET_PRUEFSUMME \
  --output "$out"
cd "$out"
sha256sum --check openlaserpi-0.1.0-alpha.1-trixie-arm64.img.xz.sha256
```

Das Skript prüft den Originaldownload von Raspberry Pi OS Lite 64 Bit vom 24.12.2026 und die entpackte Datei. Mit `--base /pfad/zur/originaldatei.img.xz` anstelle von `--download-base` kannst du offline arbeiten. Verwende nur die im [Bauhandbuch](../installation/image.md) aufgeführte Originalversion. Das Skript arbeitet ausschließlich mit Dateien.

## Einrichtung

1. Öffne `OpenLaserPi.rpi-imager-manifest` mit dem [offiziellen Raspberry Pi Imager](https://www.raspberrypi.com/software/). Lass Abbild und Manifest am ursprünglichen Speicherort. Das Manifest enthält einen absoluten Pfad. Falls nötig, wähle es in den App-Optionen als benutzerdefinierte Quelle und starte Imager neu.
2. Wähle dein Pi-Modell und den OpenLaserPi-Eintrag. Lege ein eigenes Benutzerkonto, Hostnamen, Netzwerk und SSH mit deinem öffentlichen Schlüssel fest. Sollten diese Optionen fehlen, überprüfe das Manifest vor dem Schreiben.
3. **Imager löscht das gesamte gewählte Laufwerk.** Sichere den Inhalt vorher, trenne andere Datenträger und kontrolliere das Ziel samt Kapazität. Erst danach bestätigst du das Schreiben in Imager. Warte die Prüfung ab.
4. Starte den Pi ohne angeschlossenen Laser. Prüfe den SSH-Fingerabdruck direkt am Pi. Ein Timer stößt die Installation nach der Ersteinrichtung einmalig an. Die benötigten Python-Pakete liegen auf dem Abbild. Es gibt kein vorgegebenes Kennwort.

Prüfe auf dem Pi die Installation.

```sh
systemctl status openlaserpi --no-pager
sudo journalctl -b -u openlaserpi-firstboot.service --no-pager
curl -fsS http://127.0.0.1:8787/api/health
```

Öffne vom eigenen Rechner mit `ssh -N -L 8787:127.0.0.1:8787 BENUTZER@openlaserpi.local` einen Tunnel und rufe [die lokale Einrichtung](http://127.0.0.1:8787) auf. Passe Benutzername und Hostnamen an. Wähle **Simulation**.

Scheitert die Installation nach dem ersten Versuch, bleibt die Markierung `attempted` unter `/usr/local/share/openlaserpi-seed` erhalten. Ein Neustart wiederholt die Installation dann nicht. Prüfe Protokoll und Speicherplatz und nutze bei Bedarf die [manuelle Offline-Installation](../installation/offline.md). Erhalte vorhandene Daten und lass die Markierung stehen.
