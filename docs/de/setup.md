# OpenLaserPi Setup für Windows und macOS

Der Assistent installiert den Server über SSH auf dem Raspberry Pi. Danach arbeitest du im Browser. Das Entfernen des Assistenten auf deinem Computer lässt die Pi-Installation unverändert.

Für eine neue Installation ohne Internetzugang auf dem Pi gibt es den experimentellen [Bau eines lokalen Abbilds](abbild.md).

![Deutscher Assistent mit Anleitung für Raspberry Pi Imager](../screenshots/setup-de.png)

## Paket öffnen

Verwende nur ein geprüftes Paket aus einer Veröffentlichung oder einem erfolgreichen [Paketlauf](https://github.com/leMax6608/OpenLaserPi/actions/workflows/setup.yml). Die Alpha-Pakete sind unsigniert und nicht notarisiert. Wenn dein Betriebssystem sie blockiert, nutze den geprüften Quellcode oder die [manuelle Installation](schnellstart.md). Deaktiviere keine Schutzfunktionen.

- **Windows** · Wähle die passende EXE für x64 oder ARM64. Vergleiche `Get-FileHash .\DATEI.exe -Algorithm SHA256` mit der vertrauenswürdigen Prüfsumme. Öffne die EXE und starte OpenLaserPi Setup über das Startmenü.
- **macOS** · Wähle die DMG für Apple Silicon (arm64) oder Intel (x64). Prüfe `shasum -a 256 DATEI.dmg`. Öffne das Image, ziehe die App in den Programme-Ordner und starte sie.

## Pi vorbereiten und verbinden

1. Lass den Laser getrennt. Wähle **Deutsch** und das vorhandene Betriebssystem. Für eine neue Karte führt der zweite Eintrag zum offiziellen [Raspberry Pi Imager](https://www.raspberrypi.com/software/). Wähle Raspberry Pi OS Lite mit 64 Bit. Richte Hostname, persönliches Konto, WLAN und SSH mit deinem öffentlichen Schlüssel ein. Das Schreiben löscht das gewählte Laufwerk. Prüfe Auswahl und Sicherungen sorgfältig. Warte die Verifizierung ab und starte den Pi.
2. Verwende ein vertrauenswürdiges lokales Netz. Gib Hostname oder lokale IPv4-Adresse und SSH-Port ein. Die optionale Suche zeigt per mDNS angekündigte SSH-Dienste. Sie kann auch andere Geräte enthalten. Ein Pi ohne Eintrag ist oft über seine IP-Adresse erreichbar.
3. Führe den angezeigten Befehl für den SSH-Fingerabdruck direkt an einer vertrauenswürdigen Konsole des Pi aus. Vergleiche ihn vollständig. Bei einer Abweichung brich ab. Der Assistent kontrolliert bekannte Schlüssel und prüft den bestätigten Schlüssel vor der Anmeldung erneut.
4. Nutze einen privaten Schlüssel mit optionaler Passphrase oder dein SSH-Passwort. Setup prüft Linux, systemd, Architektur, Python 3.11–3.14, mindestens 512 MiB freien Speicher, vorhandene Installationen und sudo. Zugangsdaten gehören ausschließlich in die passenden lokalen Eingabefelder. Nur die Sprachauswahl bleibt dauerhaft gespeichert.
5. Prüfe die mitgelieferte Version oder rufe auf Wunsch GitHub-Veröffentlichungen ab. Für ein eigenes Serverpaket benötigst du die SHA-256-Prüfsumme einer vertrauenswürdigen Quelle. Der Installer verwendet sudo. Lass die direkte LAN-Freigabe deaktiviert, wenn du den SSH-Tunnel verwendest. Bestehende Einstellungen bleiben erhalten.
6. Bestätige die Installation. Das Paket wird per SFTP übertragen und auf dem Pi erneut geprüft. Für die Abhängigkeiten braucht der Pi bei der Installation Internet. Warte auf die Prüfung des Dienstes und der API.
7. Öffne die Weboberfläche und lass Setup für den SSH-Tunnel geöffnet. Erstelle dein Administratorkonto mit der Simulation. Der letzte Schritt zeigt auch den SSH-Befehl für spätere Verbindungen.

Bei einem Abbruch kontrollierst du auf dem Pi mit `sudo systemctl status openlaserpi` den tatsächlichen Zustand. Eine Installation kann weiterlaufen, wenn SSH getrennt wird. Erst nach Klärung erneut versuchen. Siehe [Sicherung und Wiederherstellung](sicherung.md) sowie [Installation und Rollback](../installation/linux.md). Die normale Deinstallation des Servers mit `sudo bash /opt/openlaserpi/current/uninstall.sh` erhält die Daten.
