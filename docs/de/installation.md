# OpenLaserPi im Terminal installieren

[Zurück zum Schnellstart](schnellstart.md) · [Einrichtung mit Setup](setup.md) · [English](../installation/linux.md)

Diese Anleitung installiert den Server direkt auf einem Linux-System. Lass die Maschine für diese Installation getrennt und verwende den Simulator. Die [experimentelle USB-Steuerung](usb-steuerung.md) erfordert ein neueres Serverpaket als die unten verlinkte Alpha 1 und eine gesonderte Prüfung.

## Auf dem Raspberry Pi

1. Schreibe mit dem [offiziellen Raspberry Pi Imager](https://www.raspberrypi.com/software/) Raspberry Pi OS Lite in der 64-Bit-Variante auf eine geeignete Speicherkarte. Das ausgewählte Laufwerk wird gelöscht. Konfiguriere Benutzer, SSH-Schlüssel, Netzwerk und bei Bedarf den Hostnamen openlaserpi. Starte den Pi ohne Laser.
2. Prüfe den SSH-Fingerabdruck direkt am Pi mit `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Vergleiche ihn vor der ersten Verbindung. Ersetze BENUTZER und openlaserpi.local im Folgenden durch deine Angaben.
3. Melde dich vom Rechner aus mit `ssh BENUTZER@openlaserpi.local` an. Vergleiche den folgenden SHA-256-Wert mit dem [geprüften Serverarchiv](downloads.md#server-und-setup).
4. Für eine frische 64-Bit-Installation mit Internetzugang führe den gesamten Block auf dem Pi aus. Er hält beim ersten Fehler an und zeigt bei Erfolg am Ende das temporäre Verzeichnis mit dem Installationsskript an. Der Dienst läuft anschließend aus `/opt`. Bewahre das geprüfte Archiv für eine spätere Deinstallation oder Wiederherstellung auf.

```sh
(
  set -eu
  work=$(mktemp -d)
  cd "$work"
  file=openlaserpi-0.1.0-alpha.1-server.tar.gz
  curl -fL --proto '=https' --proto-redir '=https' --retry 3 \
    -o "$file" "https://github.com/leMax6608/OpenLaserPi/releases/download/v0.1.0-alpha.1/$file"
  printf '%s  %s\n' 70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d "$file" | sha256sum --check
  tar -xzf "$file"
  cd openlaserpi-0.1.0-alpha.1
  sha256sum --check --quiet SHA256SUMS
  sudo bash install.sh --install-deps
  systemctl is-active openlaserpi
  curl -fsS http://127.0.0.1:8787/api/health
  printf '\n%s\n' "$PWD"
)
```

5. Öffne auf deinem Rechner ein separates Terminal und starte `ssh -N -L 8787:127.0.0.1:8787 BENUTZER@openlaserpi.local`. Öffne im Browser [die lokale Adresse](http://127.0.0.1:8787). Der Pi braucht weder Node noch eine grafische Oberfläche. Ein Browserfenster ist für einen gestarteten Simulationsauftrag nicht erforderlich.
6. Nur in einem geschützten Netz kannst du bei der ersten Installation `--lan` ergänzen. Damit bindet der Dienst an alle IPv4-Schnittstellen. Nutze HTTPS oder den SSH-Tunnel für Anmeldedaten. Für die Ersteinrichtung über das LAN lies am Pi den einmaligen Code mit `sudo cat /var/lib/openlaserpi/private/setup-code`. Keine Portfreigabe ins Internet anlegen.

Der Dienst läuft unter openlaserpi. Prüfe ihn mit `systemctl status openlaserpi`. Vor Updates die Laserverbindung trennen, die Maschine physisch sichern und die Daten unter /var/lib/openlaserpi sowie die Konfiguration unter /etc/openlaserpi bei gestopptem Dienst sichern. Erneutes Installieren erhält die Einstellungen. Mit `sudo bash uninstall.sh` entfernst du den Dienst unter Erhalt der Daten. Die [englische Anleitung](../installation/linux.md) erklärt Wiederherstellung und Docker.

Eine erfolgreiche Installation auf einem Linux-Runner belegt keine Prüfung auf einem Raspberry Pi oder SCULPFUN S30. Für ARMv7 mit 32-Bit-Benutzerland gibt es einen experimentellen Weg über die Offline-Pakete. Die zugehörigen Tests nutzen emuliertes Debian.

Für Sicherungen, Wiederherstellung und Updates siehe [Betrieb und Sicherung](sicherung.md).

## Auf dem Handy öffnen

Ab dem Entwicklungsstand nach Alpha 1 findest du als Administrator unter **Einstellungen → Konto → Auf anderem Gerät öffnen** einen lokalen QR-Code. Verbinde das Handy mit demselben vertrauenswürdigen Netzwerk, scanne den Code und melde dich an. Bei mehreren Adressen kannst du im Menü wechseln. Beispiel aus einem Testnetz mit zwei Adressen.

![Lokaler QR-Code in den Einstellungen](../screenshots/address-de.png)

Der Code enthält nur die Adresse. Für ein Konto ohne Passwort wählst du nach dem Scannen auf dem ersten Gerät **Weiteren Browser koppeln**. Auf dem Handy gibst du den Benutzernamen und den Einmalcode ein. Halte den Code geheim.

**Nur lokaler Zugriff** bedeutet, dass der Server nur am Pi oder per SSH-Tunnel erreichbar ist. `127.0.0.1` auf dem Handy verweist auf das Handy selbst. Für verschlüsselten Zugriff von mehreren Geräten eignet sich [HTTPS](../installation/https.md).

In einem abgeschotteten Heimnetz kannst du den Zugriff auch direkt auf dem Pi einrichten. HTTP überträgt Anmeldedaten und Sitzungs-Cookies unverschlüsselt. Alle Geräte im gewählten Netz erreichen die Anmeldung. Verwende keine Portweiterleitung.

1. Speichere offene Entwürfe und trenne die Laserverbindung. Bei laufendem Dienst kann das Laserprofil ausgewählt bleiben. Ältere Versionen benötigen für das erste Update noch den Simulator im Leerlauf. Bei bereits gestopptem Dienst bleibt diese Voraussetzung bestehen.
2. Führe diesen Befehl in deiner SSH-Sitzung am Pi aus.

    ```sh
    sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --lan --de
    ```

3. Prüfe das angezeigte Netz. Bestätige mit `LAN`. Der Dienst startet neu und zeigt die Adresse an. Er akzeptiert lokale Verbindungen und Geräte aus dem gewählten privaten IPv4-Netz bis zur Größe eines /24. Beim ersten Start über LAN brauchst du zusätzlich den Einrichtungscode vom Pi.
4. Öffne die angezeigte Adresse auf dem Handy. Wenn die Seite nicht lädt, prüfe Gast-WLAN, Firewall und Netz. Bei einem fehlgeschlagenen Start versucht das Skript die alte Einstellung wiederherzustellen. Prüfe dann `sudo systemctl status openlaserpi`.

Der Befehl gehört zur nativen Installation. Eigene Proxy- oder HTTPS-Konfigurationen musst du manuell verwalten. Für den Wechsel zurück zum lokalen Zugriff bestätigst du den folgenden Befehl mit `LOCAL`.

```sh
sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --local --de
```

## Ohne Internetverbindung installieren

Für Windows und macOS beschreibt [die Setup-Anleitung](setup.md#pi-ohne-internetzugang) die Übertragung über SSH.

Bereite zuerst die Systempakete python3, python3-venv, ca-certificates, curl, libffi8, libjpeg62-turbo, zlib1g und util-linux aus den Paketquellen des Betriebssystems vor. Prüfe mit `dpkg --print-architecture`, `cat /etc/os-release`, `uname -m` und `/usr/bin/python3 -V` die Zielplattform. Für Debian 13 passen Trixie und cp313, für Debian 12 Bookworm und cp311. Wähle die passende Architektur arm64, amd64 oder experimentell armhf ab ARMv7.

Übertrage das [Serverarchiv und das zugehörige ZIP-Paket derselben Version](downloads.md#optionale-offline-pakete). Prüfe beide anhand der vertrauenswürdigen SHA-256-Werte. Entpacke nur das Serverarchiv. Wechsle in das Serververzeichnis und führe `sudo bash install.sh --offline=/absoluter/Pfad/Paket.zip --sha256=PRUEFSUMME` mit dem tatsächlichen Dateinamen und dem unabhängig geprüften Hash des ZIP-Pakets aus. Lass `--install-deps` bei dieser Installation weg. Die [vollständige Anleitung](../installation/offline.md) beschreibt Grenzen und Tests.

## Docker ohne Internet am Zielgerät

Auf einem vertrauenswürdigen Rechner mit Python ab 3.11, Docker Buildx und Compose erstellst du ein lokales Paket. Für 64-Bit-ARM nutze `python3 scripts/package_container.py --arch arm64 --output artifacts/transfer`. Für 64-Bit-x86 nutze `--arch amd64`. Übertrage das ganze Verzeichnis und vergleiche zuerst die Prüfsumme von `SHA256SUMS` mit dem separat aufbewahrten Wert. Die [Docker-Anleitung](../installation/docker.md#load-on-the-target) beschreibt die Prüfung der Dateien, das Laden, den Start ohne Registry-Zugriff und die Kopplung. Der Zielrechner benötigt bereits Docker und Compose. Die Standardeinstellung bindet nur an die lokale Adresse und gibt keine Geräte frei.

Vor einem Update oder Stopp prüfst du den Ruhezustand des Simulators. Führe `docker compose -p openlaserpi exec -T openlaserpi python -I maintenance.py prepare de` aus. Nur nach erfolgreicher Prüfung folgt `docker compose -p openlaserpi down`. Mit `docker compose -p openlaserpi exec -T openlaserpi python -I maintenance.py cancel de` kannst du eine vorbereitete Wartung abbrechen, solange der Container noch läuft. Die Option `down -v` würde die Daten löschen.
