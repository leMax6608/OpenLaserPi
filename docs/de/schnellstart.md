# OpenLaserPi einrichten

[Downloads](downloads.md) · [Materialvorlagen](materialien.md) · [Hilfe](../../SUPPORT.md) · [English](../README.md)

Mit OpenLaserPi entwirfst du Werkstücke im Browser, legst eigene Werte für Schnitt und Gravur fest und prüfst den Auftrag im Simulator. Deine Projekte bleiben auf deinem Rechner oder Raspberry Pi.

> [!IMPORTANT]
> Die veröffentlichte Version 0.1.0-alpha.1 unterstützt ausschließlich den Simulator und optionale USB-Diagnosen. Der Entwicklungsstand enthält außerdem eine [experimentelle USB-Steuerung für GRBL](usb-steuerung.md). Für diese Anleitung bleibt der Laser getrennt.

## Auf dem Raspberry Pi

1. Lade [OpenLaserPi Setup](downloads.md#server-und-setup) für deinen Computer herunter und vergleiche die SHA-256-Prüfsumme. Die Pakete sind unsigniert.
2. Öffne [Setup](setup.md), wähle **Deutsch** und folge der Anleitung für ein neues oder vorhandenes Raspberry Pi OS. Du brauchst einen eigenen Benutzer und SSH-Zugriff auf den Pi.
3. Prüfe den SSH-Fingerabdruck direkt am Pi. Melde dich an, bestätige die Installation und öffne die Weboberfläche. Lass Setup während der Verbindung geöffnet.

Alternativ kannst du [direkt auf dem Pi installieren](installation.md#auf-dem-raspberry-pi) oder im Entwicklungsstand nach Alpha 1 [ein Image direkt in Setup erstellen](speicherkarte.md).

## Ohne Raspberry Pi ausprobieren

Für die lokale Entwicklung brauchst du Git, Make, Python 3.12, uv 0.14.0, Node.js 24.24.0 und pnpm 11.25.0.

```sh
git clone https://github.com/leMax6608/OpenLaserPi.git
cd OpenLaserPi
make setup
make demo
```

Öffne [127.0.0.1:8787](http://127.0.0.1:8787). Mit Strg+C beendest du den Server. Deine Daten bleiben in `.local/demo`.

## Den ersten Auftrag simulieren

1. Wähle **Deutsch** und lege ein lokales Administratorkonto mit einem eigenen Passwort oder über **Ohne Passwort** an. Wähle **Simulation** und bestätige das virtuelle Profil.
2. Öffne **Hilfe → Übungsprojekt anlegen**. Du erhältst eine eigene Kompassrose. Beide Ebenen sind auf 0 % Leistung eingestellt.
3. Wähle in Studio **G-Code erzeugen**. Prüfe Grenzen und Fahrwege, speichere das Programm und stelle es in die Warteschlange.
4. Öffne unter **Aufträge** die **Vorprüfung**. Prüfe die Angaben, bestätige deine Anwesenheit und klicke auf **Simulation starten**. Jeder weitere Auftrag braucht eine neue Bestätigung.

Du kannst auch [outline.gcode](../../examples/outline.gcode) unter **Dateien** hochladen und in der Vorschau ansehen.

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

Klicke in der Seitenleiste auf deinen Namen oder öffne **Einstellungen → Konto**. Du kannst deinen Namen bearbeiten oder über **Passwort ändern** auf die Anmeldung ohne Passwort umstellen. Speichere den Wiederherstellungsschlüssel privat. Administratoren können unter **Benutzer → Bearbeiten** andere Konten umbenennen und Passwörter zurücksetzen. Ein neues Passwort beendet die Sitzungen dieses Benutzers und widerruft seine API-Token.

## Werkstück ausrichten

Im Entwicklungsstand öffnet das Rahmensymbol im Studio **Werkstück umfahren**. Prüfe die Maße und bestätige deine Anwesenheit. Der Server speichert den Auftrag und prüft die Grenzen. Der Auftrag bleibt nach der Rahmenfahrt in der Warteschlange. Die Helligkeit unter **Einstellungen → Werkstück umfahren** betrifft ausschließlich die Vorschau. Die Rahmenfahrt erfolgt ohne Laserleistung.

Wähle im Simulator **Maschine → Position und Rahmen**. Setze einen Zielpunkt auf der Karte oder gib X und Y direkt ein. So kannst du die Position kontrollieren, bevor du **Bewegung simulieren** wählst. Mit den Pfeiltasten verschiebst du die Auswahl auf der Karte. **Nullpunkt setzen** übernimmt die aktuelle Kopfposition als Werkstücknullpunkt.

Unter **Rechteck** gibst du die untere linke Ecke, Breite und Höhe an. Der gestrichelte Weg führt vom Kopf zum Start. Die Umrandung zeigt die weitere Fahrt. Die Positionsänderung und die gesamte Fahrstrecke stehen getrennt unter der Vorschau. Die Bedienoberfläche übernimmt Einheit und Geschwindigkeit aus der manuellen Steuerung.

![Rechteck mit versetztem Werkstücknullpunkt in der Simulation](../screenshots/travel-de.png)

## Eigene Vorlagen für Holz und andere Materialien

Öffne **Materialien → Neues Material** und gib zum Beispiel **Holz** und **4 mm** ein. Bestimme Geschwindigkeit, Leistung und Durchgänge für **Schneiden** und **Gravieren** getrennt. Unter **Persönlich** siehst nur du die Vorlagen in der Bibliothek.

[Vorlagen anlegen und auf Ebenen anwenden](materialien.md) · [S30-Arbeitsfläche simulieren](materialien.md#arbeitsfläche-des-s30-simulieren) · [Prüfraster erstellen](materialien.md#werte-aus-einem-prüfraster-übernehmen)

## Ohne Internetverbindung installieren

Mit [Setup](setup.md#pi-ohne-internetzugang) kannst du Abhängigkeiten über das lokale Netz übertragen. Für die Kommandozeile gibt es eine [Anleitung mit Offline-Paketen](installation.md#ohne-internetverbindung-installieren).

## Weitere Anleitungen

- [Kamera, MQTT und USB-Diagnose](verbindungen.md)
- [Sicherung, Wiederherstellung und Updates](sicherung.md)
- [Voraussetzungen für einen SCULPFUN S30](hardware.md)

Ein Softwarestopp ersetzt keinen unabhängigen Not-Aus. Beachte Gerätehandbuch, geeignete Einhausung und Schutzbrille, Absaugung, Materialfreigabe und Brandschutz. Beaufsichtige eine reale Maschine immer persönlich.

## Anmeldung ohne Passwort

Wähle **Einstellungen → Passwort ändern → Ohne Passwort**. Bestätige mit dem bisherigen Passwort. Speichere den einmal angezeigten Wiederherstellungsschlüssel für das Konto sicher und getrennt vom Sicherungsschlüssel für Backups. Du benötigst ihn nach einer Abmeldung oder für sensible Änderungen. Der aktuelle Browser bleibt 30 Tage angemeldet. Andere Sitzungen und API-Schlüssel werden widerrufen.

Auf dem Handy öffnest du dieselbe Serveradresse und wählst **Diesen Browser koppeln**. Am bereits angemeldeten Gerät erzeugst du unter **Einstellungen → Weiteren Browser koppeln** einen Einmalcode für drei Minuten. Gib auf dem Handy den Kontonamen und den Code ein. Verwende nur private Geräte. HTTP im Heimnetz ist unverschlüsselt. Verwende für vertrauliche Anmeldedaten HTTPS oder den SSH-Tunnel.

Bei Passwörtern gibt es keine Mindestlänge oder Zeichenregeln. Das Eingabefeld ist technisch auf 256 Zeichen begrenzt. Kurze Passwörter sind leicht zu erraten.
