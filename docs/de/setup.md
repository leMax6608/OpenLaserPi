# OpenLaserPi Setup

[Downloads](downloads.md) · [Neue microSD-Karte](speicherkarte.md) · [English](../installation/setup.md)

Der Assistent installiert den Server über SSH auf dem Raspberry Pi. Danach arbeitest du im Browser. Das Entfernen des Assistenten auf deinem Computer lässt die Pi-Installation unverändert.

Eine neue microSD-Karte kannst du im Entwicklungsstand nach Alpha 1 [direkt in Setup vorbereiten](speicherkarte.md). Für Linux gibt es auch den [manuellen Imagebau](abbild.md).

Wenn der Server bereits installiert ist, bietet diese Version nach der Anmeldung **Weboberfläche öffnen** an. Setup prüft die Verbindung auf dem Standardport 8787 durch einen SSH-Tunnel. Der separate Weg über **Installation aktualisieren oder reparieren** führt zur Paketwahl.

![Deutscher Assistent mit Anleitung für Raspberry Pi Imager](../screenshots/setup-de.png)

## Paket öffnen

Wähle unter [Downloads und Prüfsummen](downloads.md#server-und-setup) das Programm für den Computer, von dem aus du den Pi einrichtest. Die Pakete aus [v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) enthalten den Server. Die ZIP-Datei mit den Quelltexten brauchst du für die Installation nicht. Die Alpha-Pakete sind unsigniert und nicht notarisiert. Wenn dein Betriebssystem sie blockiert, nutze den geprüften Quellcode oder die [manuelle Installation](schnellstart.md). Deaktiviere keine Schutzfunktionen.

- **Windows** · Wähle die passende EXE für x64 oder ARM64. Vergleiche `Get-FileHash .\DATEI.exe -Algorithm SHA256` mit der vertrauenswürdigen Prüfsumme. Öffne die EXE und starte OpenLaserPi Setup über das Startmenü.
- **macOS** · Wähle die DMG für Apple Silicon (arm64) oder Intel (x64). Prüfe `shasum -a 256 DATEI.dmg`. Öffne das Image, ziehe die App in den Programme-Ordner und starte sie.
- **Linux** · Prüfe `sha256sum DATEI.tar.gz` und entpacke das Archiv für x64. Starte `./OpenLaserPi\ Setup/OpenLaserPi\ Setup` aus dem entpackten Verzeichnis. Lass die mitgelieferten Bibliotheken im selben Ordner.

## Pi vorbereiten und verbinden

1. Lass den Laser getrennt. Wähle **Deutsch** und das vorhandene Betriebssystem. Für eine neue Karte führt der zweite Eintrag zum offiziellen [Raspberry Pi Imager](https://www.raspberrypi.com/software/). Wähle Raspberry Pi OS Lite mit 64 Bit. Richte Hostname, persönliches Konto, WLAN und SSH mit deinem öffentlichen Schlüssel ein. Das Schreiben löscht das gewählte Laufwerk. Prüfe Auswahl und Sicherungen sorgfältig. Warte die Verifizierung ab und starte den Pi.
2. Verwende ein vertrauenswürdiges lokales Netz. Gib Hostname oder lokale IPv4-Adresse und SSH-Port ein. Die optionale Suche zeigt per mDNS angekündigte SSH-Dienste. Sie kann auch andere Geräte enthalten. Ein Pi ohne Eintrag ist oft über seine IP-Adresse erreichbar.
3. Führe den angezeigten Befehl für den SSH-Fingerabdruck direkt an einer vertrauenswürdigen Konsole des Pi aus. Vergleiche ihn vollständig. Bei einer Abweichung brich ab. Der Assistent kontrolliert bekannte Schlüssel und prüft den bestätigten Schlüssel vor der Anmeldung erneut.
4. Nutze einen privaten Schlüssel mit optionaler Passphrase oder dein SSH-Passwort. Setup prüft Linux, systemd, Architektur, Python 3.11–3.14, mindestens 512 MiB freien Speicher, vorhandene Installationen und sudo. Zugangsdaten gehören ausschließlich in die passenden lokalen Eingabefelder. Nur die Sprachauswahl bleibt dauerhaft gespeichert.
5. Prüfe die mitgelieferte Version oder rufe auf Wunsch GitHub-Veröffentlichungen ab. Für ein eigenes Serverpaket benötigst du die SHA-256-Prüfsumme einer vertrauenswürdigen Quelle. Der Installer verwendet sudo. Lass die direkte LAN-Freigabe deaktiviert, wenn du den SSH-Tunnel verwendest. Bestehende Einstellungen bleiben erhalten.
6. Bestätige die Installation. Das Paket wird per SFTP übertragen und auf dem Pi erneut geprüft. Im Standardmodus lädt der Pi Abhängigkeiten aus dem Internet. Für ein abgeschottetes Netz wähle vor der Bestätigung [die Offline-Übertragung](#pi-ohne-internetzugang). Warte auf die Prüfung des Dienstes und der API.
7. Öffne die Weboberfläche und lass Setup für den SSH-Tunnel geöffnet. Erstelle dein Administratorkonto mit der Simulation. Der letzte Schritt zeigt auch den SSH-Befehl für spätere Verbindungen.

Bei einem Abbruch kontrollierst du auf dem Pi mit `sudo systemctl status openlaserpi` den tatsächlichen Zustand. Eine Installation kann weiterlaufen, wenn SSH getrennt wird. Erst nach Klärung erneut versuchen. Siehe [Sicherung und Wiederherstellung](sicherung.md) sowie [Installation und Rollback](../installation/linux.md). Die normale Deinstallation des Servers mit `sudo bash /opt/openlaserpi/current/uninstall.sh` erhält die Daten.

## Pi ohne Internetzugang

Installiere die [Systemvoraussetzungen](installation.md#ohne-internetverbindung-installieren) im Voraus. Die lokale SSH-Verbindung muss während der Einrichtung funktionieren. Unter **Python-Abhängigkeiten** stehen je nach Betriebssystem folgende Wege zur Wahl.

- **Auf dem Pi herunterladen** setzt den Internetzugang des Pi voraus.
- **Über diesen Rechner von GitHub übertragen** funktioniert, wenn dein Computer Zugang zum Internet hat. Klicke auf **Diese Version auf GitHub prüfen**. Vergleiche die Prüfsummen der beiden Pakete. Nach der Freigabe lädt der Rechner das zum veröffentlichten Server passende ZIP und überträgt es zum Pi.
- **Lokales Offline-ZIP übertragen** lässt sich auch ohne Internet am Computer verwenden. Nutze das in Setup enthaltene Serverpaket oder ein geprüftes lokales Archiv. Wähle die angezeigte ZIP-Datei, gib ihren SHA-256-Wert aus einer unabhängigen vertrauenswürdigen Quelle ein und wähle **Offline-ZIP prüfen**.

Für Debian 13 mit 64-Bit-ARM und Python 3.13 endet der Dateiname auf `trixie-arm64-cp313.zip`. Die Versionsnummer muss zum Server passen. Eine Änderung der Auswahl erfordert eine neue Freigabe. Setup wechselt nach einem Fehler nicht selbstständig zum Online-Download. Der experimentelle Weg für ARMv7 mit 32-Bit-Betriebssystem setzt ein passendes Offline-Paket voraus. Tests auf einem physischen Pi stehen noch aus.
