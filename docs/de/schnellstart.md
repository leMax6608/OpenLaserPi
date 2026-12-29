# OpenLaserPi einrichten

[Downloads](downloads.md) · [Materialvorlagen](materialien.md) · [Hilfe](../../SUPPORT.md) · [English](../README.md)

Mit OpenLaserPi entwirfst du Werkstücke im Browser, legst eigene Werte für Schnitt und Gravur fest und prüfst den Auftrag im Simulator. Deine Projekte bleiben auf deinem Rechner oder Raspberry Pi.

> [!IMPORTANT]
> Alpha 1 unterstützt den Simulator und optionale USB-Diagnosen. Alpha 2 enthält außerdem eine [experimentelle USB-Steuerung für GRBL](usb-steuerung.md). Für diese Anleitung bleibt der Laser getrennt.

## Nach einem Update

Lass laufende Arbeiten erst zu Ende gehen. Wenn ein älterer Tab eine neue Oberfläche meldet, speichere deinen Entwurf und wähle **Seite neu laden**. Unter **System** siehst du die Kennung der Weboberfläche und bei einer nativen Installation auch den Server-Build. So kannst du verschiedene Installationen mit gleicher Versionsnummer unterscheiden.

## Auf dem Raspberry Pi

**OpenLaserPi läuft schon.** Lass die Karte im Pi. Speichere offene Entwürfe, [sichere deine Daten](sicherung.md) und wähle für das Update den ruhenden Simulator. Nutze in Setup die Option für ein vorhandenes Raspberry Pi OS oder [installiere direkt auf dem Pi](installation.md#auf-dem-raspberry-pi). Öffne anschließend die bisherige Webadresse. Bei einer direkten LAN-Installation mit dem Hostnamen `openlaserpi` ist das [openlaserpi.local:8787](http://openlaserpi.local:8787/).

**Raspberry Pi OS ist installiert.** Auch hier bleibt die Karte im Pi.

1. Lade [OpenLaserPi Setup](downloads.md#server-und-setup) für deinen Computer herunter und vergleiche die SHA-256-Prüfsumme. Die Pakete sind unsigniert.
2. Öffne [Setup](setup.md), wähle **Deutsch** und folge der Anleitung für ein neues oder vorhandenes Raspberry Pi OS. Du brauchst einen eigenen Benutzer und SSH-Zugriff auf den Pi.
3. Prüfe den SSH-Fingerabdruck direkt am Pi. Melde dich an, bestätige die Installation und öffne die Weboberfläche. Lass Setup während der Verbindung geöffnet.

Alternativ kannst du [direkt auf dem Pi installieren](installation.md#auf-dem-raspberry-pi).

**Die Karte ist neu.** Mit Setup ab Alpha 2 kannst du [ein Image erstellen](speicherkarte.md). Wähle erst in Raspberry Pi Imager die Karte aus. Beim Schreiben gehen die Daten auf der gewählten Karte verloren.

[OpenLaserPi auch auf dem Handy öffnen](installation.md#auf-dem-handy-öffnen)

## Ohne Raspberry Pi ausprobieren

Für die lokale Entwicklung brauchst du Git, Make, Python 3.12, uv 0.14.0, Node.js 24.24.0 und pnpm 11.25.0.

```sh
git clone https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup
make demo
```

Öffne [127.0.0.1:8787](http://127.0.0.1:8787). Mit Strg+C beendest du den Server. Deine Daten bleiben in `.local/demo`.

## Beim ersten Start

Wähle **Deutsch**, gib einen Benutzernamen ein und lege ein Passwort fest. Mit **Kein Passwort** kann sich jeder in deinem lokalen Netz allein mit diesem Benutzernamen anmelden. Das gilt auch für ein Administratorkonto.

Falls der Server einen einmaligen Einrichtungscode verlangt, lies ihn auf dem Pi mit `sudo cat /var/lib/openlaserpi/private/setup-code` aus. Er schützt die Ersteinrichtung eines neuen Servers im Netzwerk.

- **Ausprobieren** – Lass **Simulation** ausgewählt, bestätige den Hinweis und wähle **Simulator starten**. In der Übersicht öffnet **Übungsprojekt anlegen** eine Kompassrose mit 0 % Leistung.
- **Eigener Laser** – Gib den vollständigen Namen oder Hersteller und Modell an. Prüfe einen passenden Vorschlag am Typenschild und wähle **Angaben übernehmen**. **Einrichtung abschließen** öffnet die Maschinenansicht. Der USB-Anschluss bleibt geschlossen, bis du vor Ort eine Prüfung anforderst. [Zur USB-Anleitung](usb-steuerung.md)
- **Weitere Optionen** – Hier findest du Darstellung, Kamera, MQTT und den Profilimport für den Simulator. Du kannst diese Punkte auch später bearbeiten.

![Einrichtung auf einem Smartphone](../screenshots/simple-setup-de.png)

## In der Übersicht loslegen

**Neues Projekt** öffnet eine leere Zeichnung. Solange du im Simulator noch keine Projekte oder Entwürfe hast, kannst du auch **Übungsprojekt anlegen** wählen. Das öffnet eine Kompassrose mit 0 % Leistung.

Steht an einer Zeichnung **Vor dem Neuladen speichern**, gibt es für die letzten Änderungen keine verlässliche Kopie im Browser. Öffne den Entwurf unter **Weiterarbeiten** oder **Projekte**. Speichere ihn im Studio oder lade eine Projektdatei herunter, bevor du den Tab schließt oder neu lädst.

Unter **Weiterarbeiten** erscheinen Entwürfe in diesem Tab vor den zuletzt gespeicherten Projekten. Unter **Letzte Dateien** führt der Name direkt ins Studio oder zur Programmvorschau. Mit **Prüfen** öffnest du die Vorprüfung eines vorgemerkten Auftrags.

![Übersicht mit einem Projekt, zwei Dateien und einem vorgemerkten Auftrag im Simulator](../screenshots/recent-de.png)

## Einen Laser ändern

Ab vier Profilen kannst du nach Name, Modell, Leistung und Anschluss suchen. Klicke oben auf den Maschinennamen und dann auf den Stift neben dem Laser. Die Auswahl bleibt dabei erhalten. Ist dein Laser bereits ausgewählt und USB getrennt, geht es auch direkt über **Übersicht → Laser bearbeiten**.

Name, USB-Anschluss, Breite und Höhe stehen oben. Die Geräteliste aktualisiert sich automatisch, solange das Formular sichtbar ist. **Anschluss übernehmen** wählt den Vorschlag oder ersetzt einen vorläufigen USB-Pfad durch den passenden festen Gerätenamen. Wenn ein gespeicherter Anschluss fehlt, bleibt der Pfad erhalten. Über das Kreissymbol aktualisierst du die Liste. **Speichern** öffnet keine Verbindung.

Bei einem neuen GRBL-Profil ohne Messdaten bietet die USB-Steuerung **USB-Profil auslesen** an. Name, Anschluss, Baudrate, vorhandene Maße, Modul und Notizen kannst du noch vor dem Speichern zur [Prüfung vor Ort](usb-steuerung.md) mitnehmen. Modell und Leistung können einen Vorschlag für die Auswahl liefern. Gleiche die Angaben mit dem Typenschild ab. Bei einem erkannten Gerätewechsel musst du die Auswahl und die Trennung von Motoren und Laser erneut prüfen. Das Ergebnis enthält unter anderem die Firmware, den Verfahrweg und die PWM-Skala. Prüfe Modell, Lasermodul und nutzbare Fläche selbst. Unter **Maschinenprofile → Weitere Aktionen** findest du unter anderem den Profilverlauf und den Export.

![Laser im Beispielprofil bearbeiten](../screenshots/edit-laser-de.png)

## Änderungen speichern

Drücke **⌘S** am Mac oder **Strg+S** unter Windows und Linux. Das funktioniert auch im Eingabefeld für Breite, Geschwindigkeit oder Leistung. Korrigiere markierte Zahlen und schließe angefangene Pfade vorher ab. **Kopie speichern** behält Auswahl und Verlauf bei.

Wenn der Browser keine Zwischenkopie sichern kann, speichere das Projekt auf dem Pi oder lade es direkt in der Warnung herunter. Öffne die Datei mit **Importieren** wieder im Studio. Ein beschädigter Zwischenstand lässt sich vor dem Verwerfen separat herunterladen.

**Projekt öffnen → Projekt herunterladen** speichert einen ungesicherten Entwurf als `.openlaserpi.json` auf deinem Gerät. Schließe vorher einen offenen Pfad ab. Auf kleinen Handys findest du **Projekt herunterladen**, **Kopie speichern** und **Ansicht und Raster** unter **Mehr** (…). Die Kopie auf dem Pi ändert sich durch den Download nicht.

## Ein anderes Projekt öffnen

**Ein Motiv übernehmen** geht direkt in Studio. Markiere es und tippe bei den Objekten auf **Auswahl kopieren**. Öffne über den Ordner ein anderes Projekt und wähle **Einfügen**. Am Mac geht das auch mit ⌘C, ⌘O und ⌘V. Das Motiv behält seine Größe. Die neuen Ebenen beginnen mit 0 % Leistung. Wähle eine passende Vorlage. Einmal **Rückgängig** entfernt die gesamte Auswahl wieder.

Für eine zweite Ausführung in der aktuellen Zeichnung sucht **Duplizieren** freien Platz. Auch ausgeblendete Objekte und der eingestellte Rand zählen. Das X neben **Einfügen** leert die Studio-Zwischenablage. Sie gilt nur in diesem Tab bis zum Abmelden oder Neuladen.

Klicke in Studio auf den Ordner neben dem Projektnamen oder drücke außerhalb eines Eingabefelds **⌘O** am Mac bzw. **Strg+O** unter Windows oder Linux. Wähle das Bild aus oder tippe einen Teil des Namens ein. Bei einem einzigen Treffer reicht Enter. Mit der Pfeiltaste nach unten gelangst du zum ersten verfügbaren Eintrag. Esc bringt dich zurück zur Zeichnung.

![Im Studio zwischen vier Projekten wechseln](../screenshots/open-project-de.png)

**Neues Projekt** beginnt einen eigenen Entwurf. Bei Platzmangel im Browser speicherst du erst die aktuelle Zeichnung auf dem Server. Sind Projekte für andere Maschinen vorhanden, kannst du **Nur aktuelles Profil** einschalten. Das Öffnen eines Projekts wechselt die Maschine nie automatisch.

Unter **Projekte verwalten** kannst du umbenennen, nummerierte Kopien erstellen, herunterladen und löschen. Vorschaubilder und Downloads zeigen den gespeicherten Stand. Entwürfe im Tab bleiben lokal. Prüfe für den Auftrag immer die tatsächlichen Fahrwege und Materialwerte.

## Eine Datei öffnen

Wenn kein Auftrag läuft, wähle **Übersicht → Datei öffnen** oder ziehe Dateien in die Übersicht.

| Deine Auswahl | Was sich öffnet | Was gespeichert wird |
| --- | --- | --- |
| Eine SVG-, DXF-, PNG-, JPEG- oder BMP-Datei | Zeichnung in Studio | Original unter Dateien |
| Zwei bis zwölf Zeichnungen | Anordnung in einem neuen Entwurf | Nach dem Einfügen selbst als Projekt speichern |
| Eine PDF | Seitenauswahl im Browser | Beim Speichern nur das gewählte Rasterbild |
| Ein OpenLaserPi-Projekt (`.openlaserpi.json`) | Eigenes Projekt in Studio | Neue Kopie, bei gleichem Namen nummeriert |
| G-Code, NC oder GC | Programmvorschau | Original unter Dateien |

Öffne PDFs, Programme und Projekte einzeln. Bei einer gemischten Auswahl mit einem dieser Formate bricht der gesamte Import ab. Unter **Dateien** kannst du mehrere Originaldateien gleichzeitig speichern. Gleicher Name und Inhalt öffnen einen vorhandenen Upload erneut. Bei verändertem Inhalt bekommt die neue Datei einen Zusatz wie `(2)`.

Im Studio kannst du SVG, DXF oder ein Bild direkt in die Zeichnung ziehen. Abgelegter G-Code öffnet sich getrennt in der Vorschau, ein Projekt als eigene Kopie. Die aktuelle Maschine bleibt ausgewählt. Ein Import startet keinen Auftrag.

Kleine Motive erscheinen beim ersten Import vergrößert. Die Maße bleiben gleich. **Maschine einpassen** zeigt wieder die ganze Fläche. Neu angelegte Bildebenen stehen vor dem ersten Schnitt. Eine vorbereitete Fotovorlage gilt nur für das erste Bild auf dieser Ebene. Das nächste Bild beginnt mit 0 % Leistung. Beim Zeichnen auf einer ausgeblendeten Ebene legt Studio eine eigene sichtbare Ebene an.

### Mehrere Dateien hochladen

In **Dateien** wählst du den Zielordner und bis zu 250 Dateien aus. Der Pi verarbeitet sie einzeln. **Nach dieser Datei stoppen** lässt die laufende Datei fertig werden. **Übertragung fortsetzen** sendet nur die noch ausstehenden Dateien. Prüfe bei Fehlern den Hinweis neben dem Dateinamen und wähle **Fehlgeschlagene erneut senden**. Bereits bestätigte Dateien bleiben erhalten. Die Auswahl für einen erneuten Versuch gilt bis zur nächsten Auswahl oder bis du diese Seite verlässt.

### Motive wiederverwenden

Wähle im Studio das Bildsymbol **Aus Dateien einfügen** neben **Importieren**. Tippe auf ein Motiv oder markiere mehrere mit den Kästchen. Deine Auswahl bleibt beim Wechsel von Ordner und Seite erhalten. Die Originaldatei bleibt unverändert.

![Gespeicherte Motive direkt im aktuellen Projekt auswählen](../screenshots/gallery-de.png)

Eine kopierte Bilddatei lässt sich auch direkt einfügen. Klicke dazu außerhalb der Eingabefelder. Hast du im Studio bereits Objekte kopiert, fügt Strg/⌘ V diese ein. Mit Strg/⌘ Umschalt V kannst du die Bilddatei einfügen, sofern dein Browser das unterstützt. Ein neues, unbenanntes Projekt übernimmt beim ersten Import den Dateinamen. Prüfe nach dem Einfügen die Position und mögliche Überlappungen.

### SVG-Farben und DXF-Ebenen zuordnen

Öffne [harbor.svg](../../examples/harbor.svg) als einzelne Datei im Studio. Einfarbige Zeichnungen erscheinen weiterhin direkt auf der Arbeitsfläche.

1. Lass den Leuchtturm (`#24546A`) auf **Gravieren**. Wähle **Schneiden** für die Außenkontur (`#C14C32`) und **Auslassen** für den Hilfsrahmen (`#6D62CF`). Tippe zum Hervorheben auf die jeweilige Farbe. Gestrichelte Linien werden ausgelassen.
2. Prüfe das Ergebnis von 108 × 60 mm. Falls der Platz knapp ist, zeigt das Studio die kleinere Größe an. Erst deine Zustimmung übernimmt die Verkleinerung.
3. Wähle bei Bedarf dein [gespeichertes Material](materialien.md), etwa Birke mit 4 mm Dicke. Prüfe beide Verfahren. Ohne Vorlage starten die neuen Ebenen mit 0 % Leistung.
4. Tippe auf **2 Ebenen einfügen**. Beide Teile lassen sich gemeinsam verschieben. Tempo und Leistung änderst du je Ebene. **Rückgängig** entfernt beide Teile zusammen.

**Ein Objekt** übernimmt alle Pfade aus der Originaldatei. Prüfe bei mehreren Schnittebenen die Reihenfolge der Innen- und Außenkonturen. Das Beispiel zeigt ausschließlich den Simulator.

![Leuchtturm mit Gravur, Außenkontur und ausgelassenem Hilfsrahmen](../screenshots/harbor-de.png)

### Mehrere Motive zusammen anordnen

1. Wähle im Studio **Entwurf importieren** und markiere zwei bis zwölf SVG-, DXF-, PNG-, JPEG- oder BMP-Dateien. Du kannst sie auch gemeinsam auf die Zeichenfläche ziehen. Wähle für jede DXF ohne Einheit **mm** oder **in**.
2. Prüfe Spalten, Abstand und Maße. **Arbeitsfläche zeigen** zeigt die Lage auf dem Material. Graue Flächen sind durch vorhandene Objekte belegt, auch auf ausgeblendeten Ebenen. Mit **Motive vergrößern** prüfst du die Details. Wenn die Originalgröße nicht passt, kannst du einer gleichmäßigen Verkleinerung zustimmen. Der Abstand bleibt gleich.
3. Neue Motive starten mit 0 % Leistung. Nur über die zusätzliche Auswahl erben Vektoren die Werte einer vorhandenen Ebene. Jedes Bild erhält eine eigene Ebene mit 0 %. Prüfe die Reihenfolge und die Bildverarbeitung im Studio.
4. **Motive einfügen** lässt sich in einem Schritt rückgängig machen. Eine fehlerhafte Datei verändert den Entwurf nicht. Bei wenig Platz probiere weniger Motive oder eine andere Spaltenzahl.

Zusammen sind höchstens 32 MiB möglich. Die Grenzen für Einzeldateien und Projekte gelten zusätzlich. Öffne G-Code und PDF-Seiten einzeln.

![Mehrere Motive und ihre Abstände im Studio](../screenshots/batch-de.png)

## Am Entwurf weiterarbeiten

Im Entwicklungsstand bringt dich **Studio** zum letzten Entwurf der Sitzung zurück. Nach **Auftrag vorbereiten** kannst du mit **Zurück zum Entwurf** die Zeichnung weiterbearbeiten. Der angelegte Auftrag bleibt unverändert. Für die spätere Ausführung ist eine neue Vorprüfung nötig.

Unter **Projekte → Entwürfe in diesem Tab** findest du ungespeicherte Zeichnungen, wenn der Browser das Speichern im Tab erlaubt. Mit **Neues Projekt** beginnst du einen eigenen Entwurf. Speichere wichtige Arbeiten auf dem Server, bevor du den Tab schließt. Lokale Entwürfe sind unverschlüsselt. Wurde das Original inzwischen geändert oder gelöscht, legt das nächste Speichern ein separates Projekt an.

## Direkt aus Studio prüfen

Öffne **G-Code** für eine Vorschau ohne Auftrag. Wenn sich der Nullpunkt ändert oder eine Anfrage unterbrochen wurde, wähle **Erneut prüfen**. Deine Materialangabe bleibt erhalten. Die App startet dabei weder eine Rahmenfahrt noch einen Auftrag. Nach einem Profilwechsel gehst du zurück ins Studio.

Wähle **Auftrag prüfen** oder drücke außerhalb eines Eingabefelds **Strg+Enter** (am Mac **⌘+Enter**). OpenLaserPi erstellt das Programm, merkt es vor und prüft es. Dein Projekt kannst du unabhängig davon speichern. Kontrolliere Material, Fahrwege, Maße, Vorschub, Durchgänge und Leistung.

Mit **Zurück zum Entwurf** kannst du etwas ändern. Eine erneute Prüfung mit unveränderten Daten verwendet deinen vorhandenen Warteschlangeneintrag. Nach einer Änderung bleiben der frühere Auftrag und die Datei erhalten. Unter **G-Code** findest du die Ausgabe zum Prüfen, Speichern und Herunterladen. Wenn du zwischendurch die Seite verlässt, kann bereits eine Datei oder ein vorgemerkter Auftrag vorhanden sein. Die Prüfung startet den Laser nie.

## Studio auf dem Handy

Im Entwicklungsstand bleibt die Leiste am unteren Rand erreichbar. **Zeichnung** bringt dich zur Arbeitsfläche. **Verfahren** öffnet die Ebenenwerte oder die eigenen Werte des markierten Objekts. Mit **Maße** erreichst du Position und Größe. **G-Code** zeigt die Vorschau. **Prüfen** öffnet die Auftragsprüfung. Die Zahlen in den Bildern gelten nur für den Simulator.

![Zeichnung am Handy](../screenshots/studio-phone-de.png) ![Schnittwerte am Handy](../screenshots/studio-settings-de.png)

## Den ersten Auftrag simulieren

1. Wähle **Deutsch** und lege ein lokales Administratorkonto mit einem eigenen Passwort oder über **Kein Passwort** an. Wähle **Simulation** und bestätige das virtuelle Profil.
2. Öffne **Hilfe → Übungsprojekt anlegen**. Du erhältst eine eigene Kompassrose. Beide Ebenen sind auf 0 % Leistung eingestellt.
3. Wähle **Auftrag prüfen**. Im Entwicklungsstand gelangst du damit direkt zur Vorprüfung. Prüfe Grenzen und Fahrwege. In Alpha 1 wählst du **G-Code erzeugen**, speicherst das Programm und stellst es in die Warteschlange.
4. Falls die Prüfung fehlt oder abgelaufen ist, wähle unter **Aufträge** die **Vorprüfung**. Prüfe die Angaben, bestätige deine Anwesenheit und klicke auf **Simulation starten**. Jeder weitere Auftrag braucht eine neue Bestätigung.

Du kannst auch [outline.gcode](../../examples/outline.gcode) unter **Dateien** hochladen und in der Vorschau ansehen.

![Auftrag im Simulator vorbereiten](../screenshots/prepare-de.png)

## Einen Auftrag finden oder entfernen

In **Aufträge** kannst du Wörter aus Dateiname, Material, Projekt und Maschinenname kombinieren. Mit `Buche 4 Stern` findest du zum Beispiel den Stern aus 4 mm Buche. Der Statusfilter schränkt die Suche auf vorgemerkte oder bereits beendete Aufträge ein. Die Suche erfasst den gesamten Verlauf. Wenn du aus der Detailansicht zurückkehrst, bleiben die Suchbegriffe und die Seite erhalten. **Filter löschen** zeigt wieder alle Aufträge.

Öffne einen vorgemerkten Auftrag und wähle **Aus Warteschlange entfernen**. Lade bei Bedarf den archivierten Entwurf oder G-Code herunter, bevor du den Auftrag entfernst. Die Datei in deiner Bibliothek und gespeicherte Projekte bleiben erhalten. Es startet kein weiterer Auftrag.

## Einen Auftrag wiederholen

Unter **Aufträge** öffnet **Prüfen** die Vorprüfung eines vorgemerkten Auftrags. **Erneut vorbereiten** nimmt das archivierte Programm eines abgeschlossenen Auftrags und prüft eine neue Kopie ab der jetzigen Position. Prüfe bei relativen Fahrwegen besonders, wo das Motiv liegen wird. Die Kopie beginnt von vorn und braucht eine neue Bestätigung. Sie startet nie automatisch.

Für später kannst du den alten Auftrag öffnen und **Erneut vormerken** wählen. Falls die Prüfung fehlschlägt, öffne nach der Korrektur **Vorprüfung** bei der neuen Kopie. So bleibt es bei einem Eintrag.

## Einen eigenen Laser anlegen

Öffne **Maschine → Laser hinzufügen** und gib Hersteller und Modell ein. Du kannst den Anschluss später auswählen. **Speichern und weiter** wählt das Profil aus. Der Anschluss bleibt geschlossen. Über den Maschinennamen oben wechselst du zwischen deinem Laser und dem Simulator. Für die [Prüfung der Hardware](usb-steuerung.md) gelten eigene Voraussetzungen.

## Mehrere Namensschilder erstellen

1. Öffne im **Studio** das Etikettensymbol **Schild mit Schnittkontur**. Du kannst auch im Textwerkzeug zu diesem Dialog wechseln, wenn du keinen Rohling ausgewählt hast.
2. Schreibe einen Namen pro Zeile oder füge eine Spalte mit bis zu zwölf Namen ein. Wähle Maße, Kontur und auf Wunsch Befestigungslöcher.
3. Wähle unter **Gespeichertes Material** zum Beispiel deine eigenen Vorgaben für Holz mit 4 mm Stärke. Kontrolliere Schneiden und Gravieren einzeln. Gibt es mehrere passende Vorgaben, wähle die gewünschte aus. Ohne Auswahl bleibt der jeweilige Vorgang bei 0 %.
4. Prüfe mit **Arbeitsfläche zeigen** die Lage und füge die Schilder ein. Mit **Rückgängig** entfernst du den ganzen Satz. Ein einzelnes Schild kannst du als Gruppe verschieben. Korrigiere einen Namen per Doppelklick oder über den Stift unter **Objekte**.
5. Öffne **Auftrag prüfen**. Der Ablauf beginnt mit der Gravur. Dann folgen die Löcher und zuletzt die Außenkonturen. Den Start bestätigst du separat.

![Vier Schilder mit persönlichen Beispielwerten in der Simulation](../screenshots/signs-de.png)

Die Werte im Bild sind reine Simulationsdaten. Stelle Tempo und Leistung für dein Material selbst ein. Die längste Zeile begrenzt die gemeinsame Schrifthöhe. Prüfe auch den Abstand zu Klemmen. Ändert sich der Nullpunkt, behält **Anordnung neu berechnen** die Namen und Maße bei.

## Ein Schild beschriften

1. Lege ein Rechteck oder eine Ellipse an. Wähle die Form aus und stelle die Außenmaße ein.
2. Wähle **Text einfügen** und schreibe den Namen. Das Einpassen zentriert die Schrift und dreht sie mit dem Werkstück. Prüfe die Vorschau und die angezeigten Werte.
3. Mit **Gravieren → Anwenden** liegt die eingepasste Schrift auf einer eigenen Ebene vor dem Außenrand. Stelle die Werte für beide Ebenen getrennt ein. Sieh dir unter **G-Code** die tatsächliche Reihenfolge und die Fahrwege an.

Teilen sich vorhandene Motive eine Ebene, markiere einen Teil davon und wähle **Nur Auswahl gravieren** oder **Nur Auswahl schneiden**. Die übrigen Objekte behalten ihre bisherigen Einstellungen. **Rückgängig** führt die Ebene wieder zusammen.

![Schrift auf einem gedrehten Rechteck im Simulator](../screenshots/label-de.png)

## Mit der Maus oder dem Finger ausrichten

Greife ein Rechteck, eine Ellipse oder ein Vieleck direkt in der Form. Konturen und Bilder haben Vorrang. Bei verschachtelten Formen kannst du die kleinere innen greifen oder die Objektliste verwenden. Halte zum Aufziehen eines Auswahlrahmens im Werkstück die Umschalttaste gedrückt oder aktiviere **Mehrere Objekte auswählen**.

Mit eingeschaltetem Magneten rasten Kanten und Mittelpunkte beim Ziehen ein. Gestrichelte Linien zeigen die Ausrichtung am Motiv, Materialrand oder Arbeitsbereich. ΔX und ΔY geben den Verschiebeweg an. Lass los, um die Zeichnung abzulegen. **Rückgängig** nimmt die Verschiebung in einem Schritt zurück. Prüfe Abstände und Fahrwege vor der Bearbeitung.

![Die Mitte des Kreises rastet beim Ziehen auf der Mitte des Rechtecks ein](../screenshots/alignment-de.png)

Für freies Verschieben halte Alt oder ⌥ gedrückt. Möchtest du nur Raster und eigene Hilfslinien nutzen, entferne unter **Ansicht und Raster** das Häkchen bei **Kanten und Mitten beim Ziehen einrasten**. Deine Wahl bleibt in diesem Browser gespeichert.

## Konturen bearbeiten

Wähle ein Vektorobjekt und dann **Knoten bearbeiten**. Bei Text und Grundformen erzeugt **In Pfad umwandeln** zuerst eine Kontur aus Geraden. Mit **Rückgängig** bekommst du die ursprüngliche Form zurück.

- Ziehe einen Punkt oder gib die Arbeitskoordinaten ein. Die übrigen Punkte bleiben auch nach Drehen und Spiegeln an ihrem Ort. Mit Alt kannst du ohne Einrasten ziehen.
- Mit **Mittelpunkt einfügen** setzt du einen Punkt auf die nächste Strecke. **Hier beginnen** legt bei einer geschlossenen Kontur den Startpunkt fest. Prüfe danach die eingestellte Fahrtrichtung.
- Hat das Objekt mehrere Konturen, kannst du über **Kontur abtrennen** eine davon zum eigenen Objekt machen. So lassen sich etwa Innen- und Außenkontur auf verschiedene Ebenen legen. Achte bei Flächengravuren darauf, dass Aussparungen erhalten bleiben.
- Tippe auf **Fertig**. Speichere das Projekt und prüfe den neu erzeugten G-Code. Bereits vorgemerkte Aufträge bleiben unverändert.

## Aussparungen vor dem Außenrand schneiden

Lege für eine Platte mit Öffnungen die geschlossenen Konturen auf dieselbe Schnittebene. Verschiebe Beschriftungen auf eine Gravurebene davor. Wähle **Innenkonturen zuerst schneiden** und erzeuge die Vorschau. Unter **Schnittreihenfolge** kannst du jede Kontur einzeln hervorheben. Studio führt erst alle Durchgänge für die Öffnungen aus und schneidet dann den umgebenden Rand.

![Die Vorschau markiert die erste Öffnung einer simulierten Montageplatte](../screenshots/cut-order-de.png)

Die Prüfung vergleicht die Mittellinien bei der Ausgabepräzision des G-Codes. Prüfe Schnittbreite, Abstände und Halt loser Teile zusätzlich. Korrigiere Berührungen oder Kreuzungen vor der automatischen Sortierung. Plane offene Linien auf eigenen Ebenen und prüfe die Ebenenreihenfolge.

## Eine Fahrt im G-Code prüfen

Tippe unter der Vorschau auf **Bahn prüfen**. Wähle mit dem Regler eine Strecke oder tippe direkt auf eine Linie. Der blaue Kreis markiert das geplante Ende der Fahrt. Mit **Fahrt zentrieren** kannst du kleine Details vergrößern. Die Anzeige nennt Zeile, Programmblock, Arbeitskoordinaten, Vorschub und angeforderte Ausgabe.

Der Regler folgt den eingeblendeten Strecken. Bei großen Dateien überspringt er ausgelassene Strecken. Die Prüfung umfasst trotzdem alle Befehle. Die Anzeige löst keine Bewegung aus und meldet keine gemessene Laserleistung.

Öffne **G-Code ansehen** in der Dateivorschau oder in einem gespeicherten Auftrag. Bei einem Fehler mit Zeilennummer oder einer ausgewählten Fahrt kannst du direkt zur betroffenen Zeile springen. Kommentare und Leerzeilen zählen mit. Die Ansicht zeigt die unveränderten Befehle und erlaubt keine Ausgabe an die Maschine.

## Konten im Entwicklungsstand verwalten

Klicke in der Seitenleiste auf deinen Namen oder öffne **Einstellungen → Konto**. Du kannst den Benutzernamen bearbeiten und die [Anmeldung ändern](#anmeldung-ohne-passwort). Unter **Benutzer → Bearbeiten** können Administratoren andere Konten umbenennen und Passwörter zurücksetzen. Ein neues Passwort beendet die Sitzungen dieses Benutzers und widerruft seine API-Token.

## Entwurf platzieren

Wenn du die Arbeitsmaße im Profil hinterlegt hast, kannst du bei getrenntem Laser in **Nur Entwurf** weiterarbeiten. Dafür genügt die Verbindung zum Server. Studio legt den Nullpunkt für die Zeichnung unten links an. Nach dem Verbinden musst du die Lage am tatsächlichen Werkstücknullpunkt prüfen. Die Zeichnung bleibt an ihren Koordinaten.

Du kannst schon vor dem Zeichnen unter **Materialmaße** Breite, Höhe und Mindestrand angeben. Die durchgezogene Linie zeigt die Außenkante, die gestrichelte den nutzbaren Bereich. Neue Formen erscheinen in der Mitte. Über die Maßangabe unter der Zeichnung kannst du nachmessen und korrigieren. Mit **Material einpassen** vergrößerst du die Ansicht.

![Gespeicherte Materialfläche mit Innenrand im Simulator](../screenshots/sheet-design-de.png)

Studio speichert die Maße mit dem Projekt. Dicke, Vorschub und Leistung wählst du getrennt in der Materialvorlage. Ragt ein Motiv über den Rand, hilft **Entwurf neu platzieren**. Du kannst den Entwurf auch vorher speichern. Bei der Auftragsprüfung kontrolliert die App erneut, ob die Platte ab dem aktuellen Werkstücknullpunkt auf die Maschine passt. Prüfe die tatsächliche Lage und alle Klemmen vor Ort.

Öffne **Studio → Platzieren**. Du kannst die Auswahl oder alle sichtbaren Objekte gemeinsam verschieben. Wähle **Arbeitsfläche** oder gib unter **Material** die Breite und Höhe deines Werkstücks ein. Bei der zweiten Variante liegt die linke untere Ecke des Materials am Werkstücknullpunkt.

Wähle die gewünschte Ecke, Kante oder Mitte und gib einen Mindestrand ein. **Position übernehmen** verschiebt den Entwurf und speichert das gewählte Materialmaß im Entwurf. Bei **Arbeitsfläche** entfernst du den Materialrahmen. Die Änderung lässt sich mit einem Schritt rückgängig machen.

![Rechteck auf Material mit 4,5 mm Mindestrand platzieren](../screenshots/placement-de.png)

### Zu große Vorlage einpassen

Wähle die Vorlage und klicke unter **Objekte** auf **Auf Material verkleinern** oder **Auf Arbeitsfläche verkleinern**. Wenn du das Material erst eingeben möchtest, wähle **Platzieren → Material** und setze das Häkchen bei **Proportional verkleinern**. Prüfe die Zielmaße und bestätige mit **Verkleinern und platzieren**.

![Eine 800 × 400 mm große SVG-Datei im Simulator auf 200 × 100 mm verkleinern](../screenshots/fit-de.png)

Die Größenänderung betrifft auch Löcher und Innenkonturen. Kontrolliere ihre Maße und die Abstände. Vorschub, Leistung und Zeilenabstand bleiben gleich. Für mehrere Teile passt du zuerst ein Exemplar an. **Rückgängig** und **Wiederholen** stellen die zugehörige Auswahl und Ebene wieder her.

### Mehrere gleiche Teile

Markiere dein Motiv und wähle **Platzieren → Kopien anordnen**. Gib unter **Material** die gemessene Breite und Höhe an. Stelle anschließend **Mindestrand**, **Stückzahl gesamt** und **Abstand** ein. Das Original zählt mit. Lässt du **Spalten** leer, berechnet Studio die Anzahl pro Reihe. Mit **Fläche füllen** übernimmst du die maximale Stückzahl dieses Rasters innerhalb der Projektgrenzen.

![Fünf Schilder in zwei Reihen auf einer gemessenen Fläche im Simulator](../screenshots/series-de.png)

Prüfe den Abstand zur nächsten Kontur, Schnittbreite, Klemmen und andere sichtbare Objekte. Mit **Rückgängig** entfernst du die gesamte Anordnung in einem Schritt. Das Platzieren bewegt die Maschine nicht. Sieh dir vor jedem Auftrag die neue Vorschau an.

## Den Kopf im Simulator bewegen

Öffne **Studio → Laserkopf** neben den Zoomtasten. Im Bedienfeld und unter **Maschine** steht zwischen den Pfeilen, wie weit sich der Kopf pro Tipp bewegt. Wähle **0,1**, **1**, **5** oder **10 mm**. Weitere Strecken findest du unter **Schrittweite**. Erst ein Richtungspfeil fordert die Bewegung an. **Referenzfahrt** hat eine eigene Taste. Für den Vorschub kannst du Komma oder Punkt verwenden. Beim Einheitenwechsel werden Strecke und Geschwindigkeit umgerechnet. Nach einem Profilwechsel oder erneutem Verbinden steht die Schrittweite wieder auf 1 mm.

### Das Motiv am Kopf ausrichten

1. Wähle die zusammengehörigen Objekte aus. Ohne Auswahl übernimmt Studio alle sichtbaren Objekte. Öffne **Platzieren → Laserkopf** oder im Bedienfeld **Motiv am Kopf ausrichten**.
2. Wähle die Mitte, eine Ecke oder eine Kantenmitte am Motiv. Das rote Fadenkreuz zeigt die aktuelle Kopfposition. Der gespeicherte Materialrand gilt weiter.
3. Prüfe die Vorschau und wähle **Position übernehmen**. Nur die Zeichnung verschiebt sich. Mit **Rückgängig** holst du sie zurück. Ändert sich die Kopfposition oder der Nullpunkt zwischenzeitlich, öffne die Vorschau erneut.

![Im Simulator liegt die Mitte des Rechtecks auf der gemeldeten Kopfposition. Der gestrichelte Rahmen markiert den Materialrand.](../screenshots/align-at-head-de.png)

Im Bedienfeld verschiebst du durch Ziehen nur die Ansicht. **Zurück zum Entwurf** oder die Esc-Taste beendet die Bedienung. **Nullpunkt setzen** ist eine Maschinenaktion, die du im Editor nicht rückgängig machen kannst. Für eine USB-Fahrt gelten dieselben Voraussetzungen und lokalen Freigaben wie unter **Maschine**.

## Werkstück ausrichten

Wähle im Entwicklungsstand **Studio → Rahmenfahrt**. Die gestrichelte Umrandung zeigt die Lage des Werkstücks. Prüfe Maße und Anfahrt und bestätige deine Anwesenheit. Der Server speichert den Auftrag und prüft die Grenzen. Der Auftrag bleibt nach der Rahmenfahrt in der Warteschlange. Die Helligkeit unter **Einstellungen → Rahmenfahrt** betrifft ausschließlich die Vorschau. Die Rahmenfahrt erfolgt ohne Laserleistung.

Lass die Auftragsseite offen. Sobald der Controller die Rahmenfahrt beendet hat und wieder bereit ist, prüft OpenLaserPi die Wege für denselben Auftrag erneut. Kontrolliere Maße, maximale PWM, geschätzte Zeit und Vorschau. Die Uhr zeigt, wie lange die Prüfung noch gilt. Bestätige deine Anwesenheit für den Start erneut.

Bei Dateien mit festgelegter oder für das Ergebnis entscheidender Startposition kontrollierst du die Position selbst und wählst **Vorprüfung**. Das gilt auch nach einem Neuladen oder einer Unterbrechung. Überprüfe bei Verbindungsverlust zuerst den Zustand der Maschine vor Ort.

![Erneute Prüfung nach der Rahmenfahrt mit Maßen, PWM und verbleibender Gültigkeit im Simulator](../screenshots/frame-checked-de.png)

Wähle im Simulator **Maschine → Position und Rahmen**. Setze einen Zielpunkt auf der Karte oder gib X und Y direkt ein. So kannst du die Position kontrollieren, bevor du **Bewegung simulieren** wählst. Mit den Pfeiltasten verschiebst du die Auswahl auf der Karte. **Nullpunkt setzen** übernimmt die aktuelle Kopfposition als Werkstücknullpunkt.

Unter **Rechteck** gibst du die untere linke Ecke, Breite und Höhe an. Der gestrichelte Weg führt vom Kopf zum Start. Die Umrandung zeigt die weitere Fahrt. Die Positionsänderung und die gesamte Fahrstrecke stehen getrennt unter der Vorschau. Die Bedienoberfläche übernimmt Einheit und Geschwindigkeit aus der manuellen Steuerung.

![Rechteck mit versetztem Werkstücknullpunkt in der Simulation](../screenshots/travel-de.png)

## Eigene Vorlagen für Holz und andere Materialien

Ziehe am Leistungsregler, um die Prozentzahl und den PWM-Sollwert zu sehen. Loslassen übernimmt die Änderung. Einmal **Rückgängig** stellt den vorherigen Wert wieder her. Richtung und Fahrwegoptimierung findest du unter **Pfadoptionen**.

Mit **Auf Ebene verschieben → Neue Ebene mit 0 % Leistung** kannst du Bilder oder Vektoren ohne eigene Objektwerte getrennt bearbeiten. Liegen beide Arten auf einer Ebene, verschiebt **Bilder und Pfade trennen** nur die unpassenden Objekte. Prüfe danach die Reihenfolge und wähle die Vorlage für die neue Ebene.

Schon eine passende Vorlage gespeichert? Wähle **Materialien → Neuer Entwurf** direkt neben deiner Vorlage. So startest du mit deinen Werten, und der vorherige Entwurf bleibt in diesem Tab erhalten. Eine Bildvorlage gilt nur für das erste Bild auf der leeren Ebene.

Hast du im Studio schon Werte eingestellt, wähle direkt **Als Vorlage**. Für eine neue Vorlage ohne Entwurf öffnest du **Materialien → Neues Material**. Gib zum Beispiel **Holz** und **4 mm** ein. Bestimme Geschwindigkeit, Leistung und Durchgänge für **Schneiden** und **Gravieren** getrennt. Unter **Persönlich** siehst nur du die Vorlagen in der Bibliothek.

[Vorlagen anlegen und auf Ebenen anwenden](materialien.md) · [S30-Arbeitsfläche simulieren](materialien.md#arbeitsfläche-des-s30-simulieren) · [Prüfraster erstellen](materialien.md#werte-aus-einem-prüfraster-übernehmen)

## Ohne Internetverbindung installieren

Mit [Setup](setup.md#pi-ohne-internetzugang) kannst du Abhängigkeiten über das lokale Netz übertragen. Für die Kommandozeile gibt es eine [Anleitung mit Offline-Paketen](installation.md#ohne-internetverbindung-installieren).

## Weitere Anleitungen

- [Kamera, MQTT und USB-Diagnose](verbindungen.md)
- [Sicherung, Wiederherstellung und Updates](sicherung.md)
- [Voraussetzungen für einen SCULPFUN S30](hardware.md)

Ein Softwarestopp ersetzt keinen unabhängigen Not-Aus. Beachte Gerätehandbuch, geeignete Einhausung und Schutzbrille, Absaugung, Materialfreigabe und Brandschutz. Beaufsichtige eine reale Maschine immer persönlich.

## Anmeldung ohne Passwort

Wähle **Einstellungen → Konto → Passwort ändern → Kein Passwort**. Bestätige bei einem passwortgeschützten Konto einmal das bisherige Passwort. Ein bereits gekoppelter Browser kann direkt umstellen. Die übrigen Sitzungen und API-Schlüssel werden ungültig.

Gib danach beim Anmelden nur den Namen ein und lass das Passwortfeld leer. Das funktioniert auch auf einem zweiten Gerät direkt im lokalen Netz. Wer den Namen kennt und den Server dort erreicht, erhält alle Rechte des Kontos. Verwende diese Option ausschließlich in einem isolierten, vertrauenswürdigen Netz. Über einen konfigurierten Reverse Proxy ist sie gesperrt.

**Passwort ändern** lässt dich jederzeit ein neues Passwort setzen. Die bisherige Browserkopplung mit Wiederherstellungsschlüssel bleibt eine separate Option. USB-Freigaben und der Schlüssel für verschlüsselte Datensicherungen bleiben unverändert.

Bei Passwörtern gibt es keine Mindestlänge oder Zeichenregeln. Das Eingabefeld ist technisch auf 256 Zeichen begrenzt. Kurze Passwörter sind leicht zu erraten.

## Einen Pfad nach Maß zeichnen

Wähle im Studio **Pfad zeichnen**. Tippe auf die Zeichenfläche oder gib X und Y ein. Auf dem Handy öffnet **Maße** die Eingabe. Mit **Abstand zum letzten Punkt** und den Werten ΔX 20 und ΔY 0 fügst du in einem Millimeterprojekt eine waagerechte Strecke von 20 mm an. **Punkt hinzufügen** übernimmt diese Werte.

Die Rücktaste entfernt den letzten Punkt, wenn du gerade kein Feld bearbeitest. Halte beim Zeichnen die Umschalttaste für 45°-Schritte gedrückt. Enter beendet den offenen Pfad. Umschalt+Enter verbindet ihn mit dem Startpunkt. Im selben Tab findest du eine angefangene Zeichnung unter **Projekte**, sofern der Browser Entwürfe speichern kann. Beende den Pfad, bevor du das Projekt auf dem Pi speicherst.
