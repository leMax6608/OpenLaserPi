# Lokales Abbild für Raspberry Pi Imager

Für die grafische Einrichtung im Entwicklungsstand nach Alpha 1 nutze [Image vorbereiten in Setup](speicherkarte.md).

Der experimentelle Weg erzeugt unter Linux eine eigene Abbilddatei für Raspberry Pi OS Lite mit 64 oder 32 Bit. Der [normale Einrichtungsweg](setup.md) funktioniert mit einem bereits eingerichteten Raspberry Pi OS. Ein echter Pi und Speicherkarten wurden noch nicht geprüft.

In den QEMU-Tests mit [64 Bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261358/job/161974044953) und [32 Bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261343/job/161974043873) installierte der erste Start die Offline-Pakete. Beim zweiten Start lief der Dienst ohne erneute Installation. An beiden Prüfpunkten reagierte die lokale Schnittstelle. Es gab noch keine Benutzer oder Aufträge in OpenLaserPi.

Die virtuellen Systeme hatten jeweils 512 MiB RAM, einen Debian-Kernel und keine Netzwerkkarte. Erst nach den Startprüfungen lief in einer privaten Kopie eine [Speichermessung mit einem Testkonto](../development/performance.md#constrained-offline-guest). Das sagt noch nichts über den Bootloader des Pi, WLAN, SSH oder die Einrichtung einer echten Karte aus.

## Vorbereitung und Bau

Du brauchst einen Linux-Rechner mit Python ab 3.11, e2fsprogs, xz-utils und mindestens 8 GiB freiem Speicher. Arbeite ohne Root-Rechte in einem eigenen, leeren Ordner. Nach dem Einfügen der Pakete bleiben mindestens 2 GiB im Dateisystem frei. Davon kann das Betriebssystem beim ersten Start Platz für die Auslagerungsdatei reservieren. Die Installation benötigt danach noch 512 MiB. Das Beispiel für die veröffentlichte Alpha benötigt außerdem Git und curl. Es lädt den passenden Quellstand und beide Pakete für Trixie, arm64 und Python 3.13. Vergleiche die folgenden Werte vorher mit den [veröffentlichten Prüfsummen](../installation/downloads.md). Der Entwicklungsstand akzeptiert nur Pakete seiner eigenen Version.

```sh
(
  set -eu
  git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/leMax6608/OpenLaserPi.git OpenLaserPi-0.1.0-alpha.1
  cd OpenLaserPi-0.1.0-alpha.1
  test "$(git rev-parse HEAD)" = 23e945078fc1f6105d09fd0aea4d97cef3f328c9
  url=https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1
  server=openlaserpi-0.1.0-alpha.1-server.tar.gz
  wheels=openlaserpi-0.1.0-alpha.1-wheels-trixie-arm64-cp313.zip
  for file in "$server" "$wheels"; do
    curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 "$url/$file" -o "$file"
  done
  out="$HOME/OpenLaserPi-Imager"
  python3 -I scripts/prepare_image.py --download-base \
    --server "$server" --server-sha256 70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d \
    --wheels "$wheels" --wheels-sha256 330f6ca24f803268196bc0890fa6e9be2448ca96b24c5b729b61c3a2e5511587 \
    --output "$out"
  cd "$out"
  sha256sum --check openlaserpi-0.1.0-alpha.1-trixie-arm64.img.xz.sha256
)
```

Das Skript prüft den Originaldownload von Raspberry Pi OS Lite 64 Bit vom 24.12.2026 und die entpackte Datei. Mit `--base /pfad/zur/originaldatei.img.xz` anstelle von `--download-base` kannst du offline arbeiten. Verwende nur die im [Bauhandbuch](../installation/image.md) aufgeführte Originalversion. Das Skript arbeitet ausschließlich mit Dateien.

### Optionales 32-Bit-Abbild unter Linux

Die Desktop-App bereitet das 64-Bit-System vor. Der Linux-Bau im Entwicklungsstand nach Alpha 1 kann zusätzlich [Raspberry Pi OS Lite vom 25.12.2026 mit 32 Bit](https://downloads.raspberrypi.com/raspios_lite_armhf/images/raspios_lite_armhf-2026-12-25/2026-12-25-raspios-trixie-armhf-lite.img.xz.sha256) verwenden. Wähle dafür `--arch armhf --download-base`, das Paket `openlaserpi-0.1.0-alpha.2-wheels-trixie-armhf-cp313.zip` mit dessen eigener `--wheels-sha256`, das Serverarchiv mit Prüfsumme aus demselben Bau und einen eigenen leeren Zielordner. Die Ausgabedatei heißt `openlaserpi-0.1.0-alpha.2-trixie-armhf.img.xz`.

Die Abhängigkeiten erfordern ARMv7 oder neuer. Der erste Pi Zero, Zero W und Pi 1 sind ausgeschlossen. Die Geräteauswahl im Imager ist ein Filter für das Abbild. Ein Test auf einem echten Pi steht aus.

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
