# OpenLaserPi auf die microSD-Karte bringen

[Zur Einrichtung](setup.md) · [English](../installation/card.md)

**Vorschau für Alpha 2.** Die erste Alpha bietet die Einrichtung über SSH. Die folgenden Schritte gelten für Setup-Pakete mit **Image vorbereiten**. Das Image verwendet Raspberry Pi OS Lite mit 64 Bit und startet OpenLaserPi im Simulator. Die Prüfung auf einem echten Pi steht noch aus.

## 1. Image erstellen

Lade [Raspberry Pi Imager](https://www.raspberrypi.com/software/) und öffne das [geprüfte Setup-Paket](setup.md#paket-öffnen) auf deinem Computer. Halte mindestens 2 GiB lokalen Speicher frei. Die Karte brauchst du erst im nächsten Schritt.

![OpenLaserPi Setup mit ausgewählter neuer microSD-Karte](../screenshots/setup-card-de.png)

1. Wähle **Deutsch → Ich möchte eine microSD-Karte vorbereiten → Image vorbereiten**.
2. Lass **Offizielles System laden** ausgewählt. Hast du die passende Datei schon, ziehe sie in das gestrichelte Feld oder klicke darauf und wähle die Datei. Die Auswahl wechselt automatisch zu **Vorhandene OS-Datei verwenden**.
3. Prüfe den Zielordner und drücke **Image erstellen**. Setup legt einen neuen Ordner an. Es prüft die Originaldatei und das fertige Image auf deinem Rechner. Es lädt keine deiner Dateien hoch.

<details>
<summary>Welche OS-Datei kann ich verwenden?</summary>

![Auswahl zwischen automatischem Download und einer lokalen OS-Datei](../screenshots/setup-os-de.png)

Die Image-Daten passen genau zu [Raspberry Pi OS Lite 64 Bit vom 24.12.2026](https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2026-12-24/2026-12-24-raspios-trixie-arm64-lite.img.xz). Du kannst das unveränderte `.img.xz` oder die entpackte `.img` auswählen. Eine andere Ausgabe scheitert auch nach dem Umbenennen an der Prüfsumme. Für einen Pi mit bereits installiertem System nimm die [SSH-Einrichtung](setup.md#pi-vorbereiten-und-verbinden).

</details>

## 2. Mit Raspberry Pi Imager schreiben

Verwende **Raspberry Pi Imager 2.x**. Öffne die Liste direkt aus Setup. Bei direkter Auswahl der Datei `.img.xz` fehlen die [Informationen zur Einrichtung](https://github.com/raspberrypi/rpi-imager/blob/v2.1.0/doc/os_customisation_formats.md) für WLAN und SSH.

Klicke **In Raspberry Pi Imager öffnen**. Wähle dein Pi-Modell und **OpenLaserPi**. Vergib Hostnamen, Benutzerkonto und ein eigenes Passwort. Stelle Sprache und Netzwerk ein. Aktiviere SSH möglichst mit deinem öffentlichen Schlüssel. Ohne SSH kann Setup später keine Verbindung herstellen.

> [!WARNING]
> **Beim Schreiben wird das gesamte ausgewählte Laufwerk gelöscht.** Sichere benötigte Daten. Trenne andere Datenträger und prüfe Laufwerksname und Kapazität der microSD-Karte. Bestätige erst dann das Schreiben im Imager und warte auf die Verifikation.

Unter Linux braucht Imager 2.1.0 selbst für die lokale Liste eine aktive Netzwerkverbindung. Dein Heimnetz reicht aus. Bei einer Offline-Meldung verbinde dich mit dem Netzwerk und öffne die Datei erneut.

Fehlt OpenLaserPi in der Liste, klicke in Setup auf **Ordner anzeigen**. Öffne im Imager die App-Optionen und wähle bei der Inhaltsquelle die lokale Datei `OpenLaserPi.rpi-imager-manifest`. Übernimm die Änderung. Diese Datei erhält die Einrichtungsoptionen für WLAN und SSH. Lass alle vier Dateien im ursprünglichen Ordner. Der Imager kennzeichnet den ersten Eintrag dieser eigenen Liste automatisch als Empfehlung. Das Datum bezieht sich auf Raspberry Pi OS. Der Test auf einem echten Pi steht noch aus. [Imager-Anleitung](https://www.raspberrypi.com/documentation/computers/imager.html)

## 3. Pi starten und öffnen

1. Stecke die Karte in den ausgeschalteten Pi und starte ihn. Lass den Laser getrennt. Beim ersten Start installiert sich OpenLaserPi aus den enthaltenen Paketen. Dafür braucht der Pi keinen Internetzugang.
2. Warte einige Minuten. Klicke in Setup auf **Pi suchen**, vergleiche den SSH-Fingerabdruck direkt am Pi und [melde dich an](setup.md#pi-vorbereiten-und-verbinden).
3. Klicke bei Bedarf **Erneut prüfen**. Sobald Setup den Server erkennt, wähle **Weboberfläche öffnen**. Der Assistent prüft Version und Erreichbarkeit auf dem Standardport 8787 durch den SSH-Tunnel. Lass Setup während der Verbindung geöffnet.
4. Lege in der Weboberfläche ein eigenes Administratorkonto an und [starte die erste Simulation](schnellstart.md#den-ersten-auftrag-simulieren).

Bei Problemen prüfe das [Protokoll des ersten Starts](abbild.md#einrichtung). Ein Neustart wiederholt eine bereits versuchte Installation nicht automatisch.
