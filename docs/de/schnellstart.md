# OpenLaserPi einrichten

Die Alpha steuert ausschließlich den Simulator. Lass Laser und Motoren getrennt. Auch ein Softwarestopp ersetzt keinen unabhängigen Not-Aus. Beachte das Gerätehandbuch, die geeignete Einhausung und Schutzbrille, Absaugung, Materialfreigabe und Brandschutz. Beaufsichtige eine reale Maschine immer persönlich.

Die [erste öffentliche Alpha](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) enthält persönliche Materialvorlagen, gemeinsame Werkstattkopien, Prüfraster und den Simulator. [Downloads mit SHA-256](../installation/downloads.md) · [Setup für Windows und Mac](setup.md) · [Direkt auf dem Pi installieren](#auf-dem-raspberry-pi).

Auch ein [lokales Abbild mit Offline-Paketen](abbild.md) ist möglich. Der Abbildbau ist experimentell.

## Auf dem Entwicklungsrechner

Installiere Git, Python 3.12, uv 0.14.0, Node 24, pnpm 11.25.0 und Make. Führe die folgenden Befehle aus.

```sh
git clone https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup
make demo
```

Öffne [OpenLaserPi](http://127.0.0.1:8787), wähle Deutsch, lege ein Administratorkonto mit mindestens zwölf Zeichen im Passwort an und wähle „Simulation“. Die Demodaten bleiben in .local/demo. Unter „Dateien“ kannst du examples/outline.gcode mit null Leistung hochladen, in der Vorschau ansehen und zur Warteschlange hinzufügen. Starte die Vorprüfung, bestätige deine Anwesenheit und klicke auf „Simulation starten“. Nach einer Rahmenfahrt ist die Prüfung zu wiederholen.

Über **Hilfe → Übungsprojekt anlegen** erhältst du eine eigene Kopie der Kompassrose. Beide Ebenen sind auf 0 % Leistung eingestellt. Du kannst sie in Studio bearbeiten und den Ablauf im Simulator ausprobieren. Die integrierte Hilfe und das Beispiel funktionieren auch ohne Internet. Mit „Holz 4mm“ findest du die folgende Anleitung direkt in der Anwendung.

## Eigene Vorlagen für Holz und andere Materialien

1. Öffne **Materialien → Neues Material**. Trage beispielsweise **Holz** und **4 mm** ein. Mit **Sorte oder Qualität** und **Lieferant** unterscheidest du verschiedene Platten. Es gibt keine universellen Schnittwerte für eine Materialstärke.
2. Lass **Schneiden** aktiviert, wenn du eine Schnittvorlage erstellen möchtest. Aktiviere bei Bedarf zusätzlich **Gravieren**. Du kannst jedes Verfahren einzeln speichern. Trage pro Verfahren eigene Werte für Geschwindigkeit, Einheit, Leistung und Durchgänge ein. Druckluft steht nur bei entsprechendem Profil zur Verfügung. Beim Anlegen sind Geschwindigkeit und Leistung leer.
3. Wähle **Persönlich** oder **Werkstatt** aus. **Beide Vorlagen speichern** legt zwei einzeln bearbeitbare Einträge an. Die Suche findet zum Beispiel `Holz 4mm`. Du kannst die Dicke auch direkt filtern. Der Stern markiert häufig verwendete Vorlagen. **Neue Vorlage** bietet zusätzliche Einstellungen für Linien-, Flächen- und Rastergravur.
4. Öffne in Studio unter **Ebenen → Material wählen** das Material. Prüfe beide Vorlagen, wähle das aktive Verfahren und bestätige mit **Auf Ebene anwenden**. Schneiden und Gravieren behalten getrennte Werte. Für eine Gravur mit anschließendem Konturschnitt legst du zwei Ebenen in dieser Reihenfolge an.
5. Individuelle Objektwerte bleiben erhalten. Spätere Änderungen in der Bibliothek überschreiben ein Projekt nicht. **Gespeicherte Werte übernehmen** ersetzt die lokalen Werte der gewählten Vorlage. Bei einem Programm mit einem einzigen zugeordneten Material übernimmt die Vorschau dessen Bezeichnung in das Auftragsfeld. Vorlagen ändern keinen importierten G-Code.

![Eigene Vorlagen für Holz mit 4 mm Stärke und leeren Eingabefeldern für Leistung und Geschwindigkeit](../screenshots/materials-de.png)

**Persönlich** ist voreingestellt. Nur dein Konto sieht die Vorlage in der Bibliothek. Für die Weitergabe wählst du **Duplizieren → Werkstatt**. Prüfe dabei die Notizen. Alle Konten sehen Werkstattvorlagen, andere Bediener können sie bearbeiten und löschen. Sterne gelten nur für dein Konto. Beim Import wählst du die gewünschten Einträge und die Zielbibliothek. Die persönlichen Vorlagen bleiben auf dem lokalen Server und sind Bestandteil der Gesamtsicherung. Geteilte Projekte und Aufträge enthalten die übernommenen Einstellungen, Materialbezeichnung, Sorte, Stärke und Lieferant. Die Vorlagennotizen bleiben in der Bibliothek.

Beim unvollständigen S30-Profil kannst du ungeprüfte Angaben vormerken. Ein gespeicherter Eintrag bestätigt weder die Eignung des Materials noch die Maschinenwerte. Prüfe vor jedem realen Einsatz das konkrete Produkt, Beschichtungen, Klebstoffe, Absaugung und unabhängige Schutzmaßnahmen. Reale Ausführung ist in dieser Alpha gesperrt.

### Frühere Einstellungen vergleichen und wieder übernehmen

Nach der ersten Bearbeitung findest du ab dem Entwicklungsstand nach Alpha 1 neben deiner Vorlage das Uhrensymbol **Vorlagenverlauf**. Wähle eine frühere Version aus. Unter **Geänderte Werte vergleichen** siehst du genau, was sich ändern würde.

- Mit **Als persönliche Kopie bearbeiten** kannst du eine Variante unter einem eigenen Namen speichern. Der bisherige Eintrag bleibt erhalten.
- Zum Zurücksetzen prüfst du die Unterschiede und bestätigst **Als neue Version wiederherstellen**. Auch dieser Stand ist anschließend ungeprüft. Ein geändertes Maschinenprofil musst du zuerst in einer Kopie überprüfen.
- Die letzten zehn früheren Stände bleiben gespeichert. In der Werkstatt sehen andere Bediener auch ältere Notizen. Persönliche Einträge sind in der Bibliothek nur für dein Konto sichtbar. Bereits gespeicherte Projekte, abgeschlossene Aufträge und Favoriten ändern sich nicht.

![Vorlagenverlauf mit Vergleich von Geschwindigkeit, Durchgängen und Notizen](../screenshots/material-versions-de.png)

In den Zahlenfeldern für Studio und Materialvorlagen funktionieren Komma und Punkt als Dezimalzeichen. Verwende keine Tausendertrennzeichen. Mit **Esc** im markierten Feld verwirfst du eine unvollständige Eingabe.

### Arbeitsfläche des S30 simulieren

Ab dem Entwicklungsstand nach Alpha 1 kannst du eine vorhandene Vorlage wie **Holz 4 mm schneiden** für eine eigene Simulation übernehmen. Du brauchst weder USB noch Internet. Für eine neue Vorlage kannst du auch zuerst die Simulation erstellen und darin dein Material anlegen.

1. Öffne als Administrator **Maschinenprofile**. Wähle in der Zeile **SCULPFUN S30** das Bildschirmsymbol **Simulationsprofil erstellen**.
2. Wähle den passenden Standardrahmen oder **Maße eingeben** für eine eigene Fläche. Vergib einen Namen. Die Herstellerwerte beschreiben den Standardrahmen. Die tatsächlich nutzbare Fläche kann kleiner sein.
3. Verwende die virtuellen Grenzen oder trage deine eigenen ein. Aktiviere virtuelle Druckluft nur, wenn du sie in der Simulation brauchst. Öffne **Prüfen und Vorlagen wählen**.
4. Markiere bei Bedarf die zum Ausgangsprofil gehörende Holzvorlage. Bestätige die Simulation und erstelle die Kopie. Originale bleiben unverändert. Die Kopien sind persönlich und ungeprüft.
5. Drücke **Simulation auswählen**. Im **Studio** kannst du jetzt über **Material wählen** die Kopie auf eine Ebene legen. Prüfe Wege, Arbeitsfläche und die getrennten Werte für Schneiden und Gravieren, bevor du den simulierten Auftrag freigibst.

![Arbeitsfläche eines S30 mit virtuellen Grenzen und XY-Vorschau einrichten](../screenshots/s30-simulation-de.png)

Die Simulation prüft den Ablauf. Ob dein Werkstück durchtrennt wird, lässt sich daraus nicht ableiten. Die [Hardwareprüfung](hardware.md) steht weiterhin aus.

### Auf der Arbeitsfläche zentrieren

Studio speichert die Positionen relativ zum Werkstücknullpunkt. Liegt dieser auf der simulierten Fläche von 400 × 400 mm bei X 80 und Y 50, reicht dein Zeichenbereich von X −80 bis 320 und Y −50 bis 350 mm. Das Dreieck markiert die linke untere Maschinenecke. Der aktuelle Versatz gilt auch für das Kamerabild.

Wähle unter **Objekte** eine Form oder Gruppe und drücke **Auf Fläche zentrieren**. Das verschiebt die Auswahl im Entwurf und ist mit **Rückgängig** umkehrbar. Nach einer Änderung des Nullpunkts bleiben die Objektwerte erhalten. Prüfe deshalb die Lage erneut. Der Auswahlrahmen ist ein Hinweis. Bei der G-Code-Erstellung kontrolliert der Server die tatsächlichen Wege.

### Nach Änderungen am Maschinenprofil

Ab dem Entwicklungsstand nach Alpha 1 merkt sich eine maschinengebundene Vorlage auch die Profilversion. Nach einer Änderung oder Wiederherstellung öffnest du die Vorlage über **Bearbeiten**. Prüfe Modul, Leistungsskala, Vorschub und Druckluft. Erst nach deiner Bestätigung kannst du die Werte für das geänderte Profil übernehmen. Prüfe bei bestehenden Projekten die verwendeten Ebenen und Objektwerte getrennt. Erzeuge anschließend neuen G-Code. Die alte Datei bleibt unverändert. Eine generische Vorlage ohne Maschinenbindung durchläuft weiterhin die Prüfung gegen das gewählte Profil.

### Eigene Vorlage aus dem Verlauf anlegen

Im Entwicklungsstand nach der ersten Alpha findest du in **Aufträge** bei jedem Studio-Auftrag unter der Vorschau die tatsächlich gewählten Werte. Markiert ist auch, wenn ein Objekt eigene Einstellungen hat. Öffne das Lesezeichensymbol **Als neue Vorlage speichern**, gib deiner Variante einen Namen und prüfe Material, Stärke, Maschine und Verfahren. Die Kopie ist zunächst persönlich und ungeprüft. Der bisherige Eintrag und das frühere Programm bleiben unverändert.

![Verlauf eines simulierten Probeschnitts mit gespeicherten Werten](../screenshots/job-presets-de.png)

Die Beispielwerte sind frei gewählte Testdaten für den Simulator. Die Laufzeit hängt hier vom Simulationstempo ab. Der Vorschub für den Schnitt kann deutlich unter dem höchsten Vorschub für die Leerfahrten liegen. Bei Rastergravuren zeigt der PWM-Wert die Obergrenze für die Bildverarbeitung. Der Verlauf enthält keine Messung der optischen Leistung.

### Werte aus einem Prüfraster übernehmen

1. Wähle im Simulator das Kolbensymbol neben einer passenden Schnitt-, Linien- oder Flächenvorlage. Damit übernimmst du deren Materialangaben, Einheit und Startwerte für den **Materialtest**.
2. Vergleiche Geschwindigkeiten und Leistungsstufen oder wähle für eine Schnittvorlage **Schnittdurchgänge**. Bei dieser Auswahl erhöht sich die Anzahl der Durchgänge von Spalte zu Spalte um eins. Lege auch die Endgeschwindigkeit und die Größe des Rasters fest.
3. Wähle **Raster prüfen**. A1 liegt unten links. Klicke ein Feld an oder wechsle mit den Pfeiltasten. **Feldwerte herunterladen** exportiert die Werte für alle Felder als CSV. Die Simulation zeigt den geplanten Ablauf. Sie kann keine Aussage über den Schnitt durch eine echte Platte treffen.
4. Über **Feld als neue Vorlage speichern** kannst du zum Beispiel B2 einen eigenen Namen geben. Die Kopie ist zunächst ungetestet. Die ursprüngliche Vorlage bleibt erhalten.
5. Mit **Testprojekt erstellen** öffnest du das vollständige Raster in Studio. Jedes Feld hat eigene Einstellungen. Ein Auftrag entsteht erst bei der späteren ausdrücklichen Übernahme des erzeugten Programms. Bei geändertem Nullpunkt gehe zurück und prüfe das Raster neu.

![Simulierter Materialtest mit Feld B2, drei Durchgängen und null Prozent Leistung](../screenshots/material-grid-de.png)

### Importierten G-Code mit deiner Vorlage vergleichen

Öffne nach Alpha 1 unter **Dateien → Vorschau** die **Programmdetails**. Bei einer passenden LightBurn-Kopfzeile öffnet sich **Export prüfen**. Vergleiche die Angaben im Dateikommentar mit der berechneten Lage auf der Arbeitsfläche. Kommentare allein sind keine verlässliche Positionsangabe.

Unter **Mit Materialvorlage vergleichen** findest du deine Vorlage über `Holz 4mm`. Die Tabelle stellt Vorschub und Leistungsbefehle der Datei den Vorlagenwerten gegenüber. Angaben in mm/s werden für den Vergleich umgerechnet. Die Vorlage, ihre privaten Notizen und die Datei bleiben unverändert. **Materialnamen eintragen** übernimmt auf Wunsch die sichtbare Materialbezeichnung für alle Konten.

![Vergleich einer simulierten Beispieldatei mit einer ungeprüften Holzvorlage](../screenshots/export-reference-de.png)

Trage bei **S-Wert Max des Exports** den bekannten Höchstwert aus den Geräteeinstellungen der Entwurfssoftware ein. Lasse das Feld bei Unklarheit leer. Der höchste Wert in einer Datei kann deutlich kleiner sein. Mit **Startpunkt und Nullpunktversatz festhalten** verhinderst du eine Vorprüfung oder Wiederholung an einer anderen Position. Es erfolgt keine automatische Bewegung. Die [Testübersicht](../integrations/lightburn.md#posted-program-texts-tested-on-2026-12-28) nennt die fünf öffentlich geteilten Programmtexte und die Grenzen des Vergleichs.

## Auf dem Raspberry Pi

1. Schreibe mit dem [offiziellen Raspberry Pi Imager](https://www.raspberrypi.com/software/) Raspberry Pi OS Lite in der 64-Bit-Variante auf eine geeignete Speicherkarte. Das ausgewählte Laufwerk wird gelöscht. Konfiguriere Benutzer, SSH-Schlüssel, Netzwerk und bei Bedarf den Hostnamen openlaserpi. Starte den Pi ohne Laser.
2. Prüfe den SSH-Fingerabdruck direkt am Pi mit `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Vergleiche ihn vor der ersten Verbindung. Ersetze BENUTZER und openlaserpi.local im Folgenden durch deine Angaben.
3. Melde dich vom Rechner aus mit `ssh BENUTZER@openlaserpi.local` an. Vergleiche den folgenden SHA-256-Wert mit dem [geprüften Serverarchiv](../installation/downloads.md#server-and-setup).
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

Der Dienst läuft unter openlaserpi. Prüfe ihn mit `systemctl status openlaserpi`. Vor Updates den Simulator in Bereitschaft bringen und die Daten unter /var/lib/openlaserpi sowie die Konfiguration unter /etc/openlaserpi bei gestopptem Dienst sichern. Erneutes Installieren erhält die Einstellungen. Mit `sudo bash uninstall.sh` entfernst du den Dienst unter Erhalt der Daten. Die [englische Anleitung](../installation/linux.md) erklärt Wiederherstellung und Docker.

Eine erfolgreiche Installation auf einem Linux-Runner belegt keine Prüfung auf einem Raspberry Pi oder SCULPFUN S30. Für ARMv7 mit 32-Bit-Benutzerland gibt es einen experimentellen Weg über die Offline-Pakete. Die zugehörigen Tests nutzen emuliertes Debian.

Für Sicherungen, Wiederherstellung und Updates siehe [Betrieb und Sicherung](sicherung.md).

## Optionale Verbindungen

Wähle im letzten Einrichtungsschritt bei Bedarf Kamera oder MQTT mit Home Assistant. Speichere die jeweiligen Einstellungen vor „Weiter“. Über „Einstellungen → Verbindungen einrichten“ kannst du die Schritte jederzeit wiederholen. Die Übersicht zeigt den lokalen Server, das Maschinenprofil, aktivierte Kameras und den Verbindungszustand des Brokers.

Die USB-Diagnose ist auf neuen Installationen gesperrt. Die Geräteauswahl erstellt eine Profilkopie. Das Auflisten öffnet keine Schnittstelle. Schon das Öffnen kann eine Steuerung zurücksetzen und Startbefehle der Platine auslösen. Lass die Abfrage aus, solange Gerät, Firmware, Stromtrennung und Schutzmaßnahmen vor Ort ungeklärt sind. Eine Freigabe zur Leseabfrage gilt höchstens zwei Minuten und nur einmal für die überprüfte Anmeldung, das Profil und die Gerätekennung. Es werden keine gemeldeten Werte in das Profil übernommen. Siehe [Diagnoseablauf](../hardware/controllers.md).

## Kamera mit dem Prüfraster ausrichten

Ab dem Entwicklungsstand nach Alpha 1 kannst du die Ausrichtung separat prüfen. Wähle **Kameras → Kamera hinzufügen → Simulation · Kalibrierbild**, gib einen Namen ein und aktiviere die Vorschauquelle. Wähle **Kalibrieren**. Kontrolliere die vier farbigen Eckpunkte des simulierten Rasters und speichere die Auswahl. Die normale Vorschau bleibt von der entzerrten Ansicht getrennt.

Öffne **Ausrichtung prüfen** und tippe im Uhrzeigersinn ab oben links auf die vier schwarzen Fadenkreuze. **Detail · 4×** zeigt den ausgewählten Punkt vergrößert. Die Pfeiltasten dort verschieben ihn um ein Bildpixel. **Abweichungen berechnen** zeigt Einzelwerte, größten Abstand und quadratischen Mittelwert. **Messwerte herunterladen** speichert eine JSON-Datei ohne Kamerabild.

Bei einer echten Kamera brauchst du unabhängige, feststehende Markierungen auf Höhe des Materials. Miss sie ab der linken unteren Ecke der Arbeitsfläche in Millimetern. Das Bild zählt von oben links. Prüfe neu, wenn sich Position, Brennweite, Kamerahöhe, Materialhöhe oder Auflösung ändern. Selbst eine geringe Abweichung an den gewählten Punkten gibt keine Sicherheit für die übrige Fläche. Weder der Test noch eine Kamera ersetzen Schutzmaßnahmen oder die Aufsicht vor Ort. [Technische Grenzen und API](../integrations/cameras.md#checking-registration-after-alpha1).

## Ohne Internetverbindung installieren

Für Windows und macOS beschreibt [die Setup-Anleitung](setup.md#pi-ohne-internetzugang) die Übertragung über SSH.

Bereite zuerst die Systempakete python3, python3-venv, ca-certificates, curl, libffi8, libjpeg62-turbo, zlib1g und util-linux aus den Paketquellen des Betriebssystems vor. Prüfe mit `dpkg --print-architecture`, `cat /etc/os-release`, `uname -m` und `/usr/bin/python3 -V` die Zielplattform. Für Debian 13 passen Trixie und cp313, für Debian 12 Bookworm und cp311. Wähle die passende Architektur arm64, amd64 oder experimentell armhf ab ARMv7.

Übertrage das [Serverarchiv und das zugehörige ZIP-Paket derselben Version](../installation/downloads.md#optional-offline-dependencies). Prüfe beide anhand der vertrauenswürdigen SHA-256-Werte. Entpacke nur das Serverarchiv. Wechsle in das Serververzeichnis und führe `sudo bash install.sh --offline=/absoluter/Pfad/Paket.zip --sha256=PRUEFSUMME` mit dem tatsächlichen Dateinamen und dem unabhängig geprüften Hash des ZIP-Pakets aus. Lass `--install-deps` bei dieser Installation weg. Die [vollständige Anleitung](../installation/offline.md) beschreibt Grenzen und Tests.

## Docker ohne Internet am Zielgerät

Auf einem vertrauenswürdigen Rechner mit Python ab 3.11, Docker Buildx und Compose erstellst du ein lokales Paket. Für 64-Bit-ARM nutze `python3 scripts/package_container.py --arch arm64 --output artifacts/transfer`. Für 64-Bit-x86 nutze `--arch amd64`. Übertrage das ganze Verzeichnis und vergleiche zuerst die Prüfsumme von `SHA256SUMS` mit dem separat aufbewahrten Wert. Die [Docker-Anleitung](../installation/docker.md#load-on-the-target) beschreibt die Prüfung der Dateien, das Laden, den Start ohne Registry-Zugriff und die Kopplung. Der Zielrechner benötigt bereits Docker und Compose. Die Standardeinstellung bindet nur an die lokale Adresse und gibt keine Geräte frei.

Vor einem Update oder Stopp prüfst du den Ruhezustand des Simulators. Führe `docker compose -p openlaserpi exec -T openlaserpi python -I maintenance.py prepare de` aus. Nur nach erfolgreicher Prüfung folgt `docker compose -p openlaserpi down`. Mit `docker compose -p openlaserpi exec -T openlaserpi python -I maintenance.py cancel de` kannst du eine vorbereitete Wartung abbrechen, solange der Container noch läuft. Die Option `down -v` würde die Daten löschen.
