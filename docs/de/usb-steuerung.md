# Einen GRBL-Laser über den Pi steuern

[English](../hardware/usb-control.md) · [Hardwareprüfung](hardware.md) · [SCULPFUN S30](../hardware/grbl-esp32.md)

Diese Anleitung gilt für den **experimentellen Server ab 0.1.0-alpha.2**. Die veröffentlichte Alpha 1 kann nur simulieren und auslesen. OpenLaserPi läuft auf dem Pi und nutzt die vorhandene Controller-Firmware. Es flasht keine Platine und schreibt keine GRBL-Einstellungen.

> [!WARNING]
> Es gibt noch keinen Test an einem echten Laser. Diese Version kann Motoren bewegen und Laserstrahlung auslösen. Ein Ein-/Ausschalter allein bestätigt weder einen unabhängigen Not-Aus noch die Schutzwirkung einer Einhausung. Wer die Schutzmaßnahmen und den sicheren Referenzpunkt nicht vor Ort prüfen kann, bleibt in der Simulation.

## 1. Server ohne Maschine installieren

Verwende das geprüfte Linux-Serverarchiv mit dem zugehörigen SHA-256-Wert. Bei einem Entwicklungsbuild findest du Archiv und Prüfsummendatei im entpackten GitHub-Actions-Artefakt **server-ubuntu-24.04-arm**. Prüfe zusätzlich den SHA-256-Wert aus der Übergabe. Das Archiv enthält die gebaute Oberfläche. Auf dem Pi brauchst du weder Node.js noch einen Desktop.

Lass den Laser vom Pi getrennt. Sichere vor einem Update Daten und Wiederherstellungsschlüssel. Die aktuelle Version erlaubt Wartung bei ordnungsgemäß getrennter Maschine. Ältere Versionen können den Wechsel zum ruhenden Simulator verlangen. Auf einem unterstützten Raspberry Pi OS Lite mit Internetzugang im Verzeichnis mit beiden Dateien ausführen.

```sh
(
  set -eu
  name=openlaserpi-0.1.0-alpha.2
  sha256sum --check "$name-server.tar.gz.sha256"
  tar -xzf "$name-server.tar.gz"
  cd "$name"
  sha256sum --check --quiet SHA256SUMS
  sudo bash install.sh --install-deps --serial-control
  systemctl is-active openlaserpi
  curl -fsS http://127.0.0.1:8787/api/health
)
```

Die Standardinstallation lauscht auf dem Pi lokal. Prüfe den SSH-Fingerabdruck am Pi. Ersetze den Benutzernamen und gegebenenfalls den Rechnernamen und öffne auf deinem Computer einen Tunnel.

```sh
ssh -N -L 8787:127.0.0.1:8787 BENUTZER@openlaserpi.local
```

Öffne [OpenLaserPi](http://127.0.0.1:8787), wähle Deutsch, erstelle deinen Administrator und übe zunächst mit dem Simulator. Bei einer Offline-Installation muss unter anderem das Systempaket `acl` schon installiert sein. Der Schalter `--serial-control` stellt die USB-Einrichtung bereit. Er startet keine Verbindung.

## 2. Aufbau vor Ort prüfen

Beauftrage eine fachkundige Person mit der [Prüfung der Anlage](../hardware/validation.md). Kläre Herstellerunterlagen, unabhängigen Not-Aus, Schutzkontakte, Einhausung, Augenschutz, Absaugung, Material und Brandschutz. Eine Kamera oder die Stopp-Schaltfläche ersetzt keine Schutzvorrichtung.

Für den **S30 mit 5 W** sind 380 × 385 mm eine [Herstellerangabe](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w) für den Standardrahmen. Eine dokumentierte Firmwarevariante meldet 400 × 410 mm. Miss den tatsächlich nutzbaren Bereich mit Befestigungen und prüfe die Achsen. Die Leistungsskala stammt aus dem Controller. 5 W ist die Modulbezeichnung, keine PWM-Einstellung.

Erst nach ausdrücklicher lokaler Freigabe und unabhängiger Trennung von Antrieben und Laserquelle darf eine Person vor Ort USB prüfen. USB kann den Controller mit Strom versorgen und beim Öffnen neu starten. Schließe andere Sender einschließlich LightBurn. Bei unklarer Trennung abbrechen.

1. Öffne **Maschine → Laser hinzufügen**. Gib den vollständigen Namen ein oder trage Hersteller und Modell getrennt ein. Bei einem eindeutigen Treffer kannst du nach dem Abgleich mit dem Typenschild **Angaben übernehmen** wählen. Das ergänzt Modell, Modul und Nennleistung. Ein eigener Anzeigename bleibt möglich. Nur der Simulator ist vorinstalliert. Wähle **Speichern und weiter**. Hast du schon einen erkannten Anschluss gespeichert, kannst du direkt [verbinden](#gespeicherten-laser-verbinden). Für eine einzelne Abfrage wähle **USB-Profil auslesen**. Ohne gespeicherten Anschluss erscheint bei aktivierter USB-Steuerung direkt die Geräteliste. Bei genau einem geeigneten Gerät und leerem Profilanschluss erscheint **Anschluss übernehmen**. Diese Auswahl lässt den Anschluss geschlossen. Prüfe Gerät und dokumentierte Baudrate, auch bei einer Vorauswahl. Ein Tabwechsel, ein anderes Gerät oder eine neue Verbindung erfordern eine neue Bestätigung. Bei abgelaufener Liste wähle **Geräte neu suchen**. **Controller auslesen** prüft den Status gleich mit. **USB-Status testen (?)** ist optional und schließt den Anschluss nach einer Statusantwort. Ein eindeutiger, stabiler Gerätepfad kann ausgewählt bleiben. Prüfe Gerät und Trennung vor jeder neuen Abfrage.

   ![Vorschlag nach Eingabe des vollständigen Modellnamens](../screenshots/label-hint-de.png)

   Auf einem Server mit reiner Diagnose kannst du unter **Maschine** den Anschluss und die Baudrate direkt im eigenen Profil speichern. Ein einzelnes Gerät wird nur bei einem leeren Anschluss vorgeschlagen. Das Speichern öffnet den Anschluss nicht. Fehlt ein bisher gespeichertes Gerät, wähle den Anschluss nach einer Prüfung vor Ort selbst.
   Unter **Empfangene Statusfelder** siehst du nach dem optionalen Statustest, welche Angaben in dieser einzelnen Antwort enthalten waren. Bei gemeldetem Vorschub, Drehzahl, aktivem Zubehör oder Eingang zeigt die App auch bei `Idle` eine Warnung. Ein Statuswert beweist keinen sicheren Stillstand. Prüfe Unklarheiten vor Ort.

2. Vergleiche Firmware, Meldungen, Schalter, Referenzfahrt, Schrittweite, Leistungsskala und Arbeitsbereich mit der Anlage. Unter **Controller-Einstellungen** findest du die Vorschubgrenzen und die gemeldete Vollaussteuerung, falls verfügbar. Trage die gemessene Nutzfläche ein. Bei einem noch nicht eingerichteten XY-Profil erscheinen bereits eingegebene Maße zur Kontrolle. Prüfe sie erneut. Eine unpassende Eingabe wird markiert und bleibt zum Korrigieren erhalten. Unter Breite und Höhe steht jeweils die engere Obergrenze. Der Hinweis über den Schaltflächen springt zur nächsten offenen Eingabe und klappt bei Bedarf die Maschinenangaben auf. Alle Bestätigungen bleiben bei dir. Wähle **Dieses Profil ergänzen** für dein leeres Profil oder **Als Kopie speichern**. USB bleibt getrennt. Unklare oder abweichende Werte erfordern eine Prüfung am Gerät. Ändere keine Schutzparameter, um die Prüfung zu bestehen.
3. Die direkte Browsersteuerung und der Tastaturweg benötigen eine geprüfte XY-Referenzfahrt mit Schaltern. Ohne Referenzfahrt ist nur eine fachgerecht eingerichtete, separat rückgemeldete XY-Vorrichtung am Maschinennullpunkt vorgesehen. Das Programm nimmt keinen Startpunkt an.

![Arbeitsfläche und offene Prüfung an einem virtuellen USB-Gerät](../screenshots/usb-survey-de.png)

### Gespeicherten Laser verbinden

Unter **Übersicht** und **Maschine** siehst du, ob der Pi den gespeicherten USB-Adapter erkennt. Fehlt der Anschluss, prüfe Kabel und Steckplatz. Die Erkennung öffnet keinen Anschluss. Ein anderes Gerät wird nicht automatisch übernommen.

Fehlt der gespeicherte Anschluss, aktualisiert sich die Liste automatisch. Mit **USB-Schnittstellen suchen** kannst du sie sofort prüfen. Erscheint ein anderes Gerät, vergleiche es vor Ort. Wähle als Administrator **Anderen Anschluss auswählen → Anschluss speichern**. In der neuen Profilversion ändert sich nur der Anschluss. Die bisherige Freigabe geht nicht auf ein anderes Gerät über. Ändert sich die Liste während der Auswahl, prüfe sie erneut.

Prüfe vor Ort den ausgewählten Controller und trenne Motoren und Laser physisch vom Strom. USB kann den Controller neu starten. Wähle für den Lesemodus **Nur lesend verbinden**. Bei einer eingerichteten Steuerung prüfe den Modus neben **Verbinden**. Mit dem Klick bestätigst du diese Bedingungen für genau diese Verbindung.

- **Nur lesen** benötigt einen erkannten Anschluss in deinem eigenen GRBL-Profil und ein Administratorkonto. Du brauchst weder Koordinaten noch eine Tastatur oder GPIO-Angaben. Halte die Motoren und die Laserquelle stromlos. Die angezeigte Maschinenposition hat einen ungeprüften Nullpunkt.
- **Nur Bewegung** oder **Bewegung und Laserleistung** erscheinen nach der [lokalen Einrichtung](#3-zuerst-nur-bewegung-prüfen). Der Server prüft die Freigabe und das Gerät erneut. Die Verbindung startet keine Referenzfahrt und keinen Auftrag.

Die Verbindung bleibt beim Seitenwechsel und Neuladen bestehen, solange die Sitzung gültig ist. **Trennen** schließt den Anschluss. Bei einem Fehler prüfe die Maschine vor Ort. Es gibt keinen automatischen Verbindungsversuch.

![Lesemodus in der Übersicht mit virtueller USB-Maschine](../screenshots/usb-monitor-de.png)

Unter **Controllerdetails** findest du die beim Verbinden ausgelesenen Werte. Wähle **Trennen und Profil ergänzen**, um ein unvollständiges Profil zu prüfen. Bei einem vollständigen Profil kannst du stattdessen eine Kopie anlegen. Erst dein Speichern übernimmt die Werte. Die App öffnet den Anschluss dafür kein zweites Mal.

Bei der unterstützten S30-Firmware trennt OpenLaserPi beim Einrichten und Öffnen einer Steuerungsverbindung aktive Funkverbindungen im BT-Modus. Es prüft danach die Antwort OFF und liest den Controller erneut aus. Die gespeicherten Einstellungen und das WLAN des Pi bleiben unverändert. „Nur lesen“ schaltet keinen Funk ab. Trenne bei aktivem Funk die Leseverbindung und wähle **Maschine → USB-Steuerung einrichten**.

Bei der unterstützten S30-Firmware prüft OpenLaserPi neben dem eingestellten Bluetooth-Modus auch den gemeldeten Funkstatus. Das WLAN des Pi bleibt unabhängig. Bei Abweichungen zeigt die App die betroffenen Funk- und PWM-Werte. **Controllerbericht speichern** exportiert eine begrenzte Übersicht als `openlaserpi-controller.json`. Das [Beispiel](../screenshots/controller-check-de.png) zeigt absichtlich widersprüchliche Testdaten. Lass Abweichungen anhand der Unterlagen für die tatsächliche Platine und das Lasermodul vor Ort prüfen. Die App schreibt keine Einstellungen.

Für eine kurze Einzelprüfung stehen unter **Maschine → USB-Diagnose** die Funktionen **Controller prüfen** und **Status prüfen** zur Verfügung. Nur die zeitlich begrenzte Statusprüfung endet beim Verlassen der Seite oder nach spätestens 30 Sekunden.

Erfasse im Profil nur die einzeln geprüften Rückmeldekontakte. Ein gesetztes Häkchen weist keine Verdrahtung nach und gibt die Steuerung nicht frei.

### Von der Live-Position zur Steuerung

**Verbunden · Nur lesen** bedeutet, dass der Pi aktuelle Antworten vom Controller erhält. Eine Steuerverbindung braucht eine geprüfte Anlage und eine am Pi eingerichtete Steuerungsart. Ein Ein-/Ausschalter allein reicht dafür nicht aus. Lass die unabhängigen Schutzvorrichtungen und den Not-Aus fachkundig prüfen, bevor du die Steuerung einrichtest.

1. Lass Motoren und Laser physisch vom Strom getrennt. Wähle im vollständigen eigenen GRBL-Profil innerhalb von fünf Minuten nach dem Verbinden **Steuerung einrichten**. Verwende dieselbe Sitzung. Bei Hinweisen auf Funk, PWM oder Referenzfahrt öffne zuerst **Controllerdetails**.
2. Wähle die direkte Browsersteuerung, eine separate Tastatur oder die Rückmeldekontakte der Schutzschaltung passend zur geprüften Anlage. Fehlt bei der Einrichtung über Tastatur der lokale Eingang, bleibt die Position sichtbar. Die App erkennt eine separate USB-Tastatur mit F8 und Esc am Pi und wartet auf deine Auswahl. Eine Tastatur kann die Schutzvorrichtungen nicht überwachen.
3. Sobald die Prüfung passt, schließt die App die Leseverbindung. Gib die gemessene linke untere Ecke ein. Die angezeigten Bereiche grenzen die möglichen Koordinaten ein. Miss die tatsächliche Lage am Gerät.
4. Über **Prüfung am Pi vorbereiten** verwendest du die gelesenen Werte einmalig für den Bewegungsentwurf. Weiter geht es mit der [lokalen Prüfung](#3-zuerst-nur-bewegung-prüfen). Bei der späteren Steuerverbindung liest der Pi den Controller erneut aus.

![Einrichtung aus der Live-Position eines virtuellen S30](../screenshots/usb-prepare-de.png)

### Wenn die USB-Prüfung scheitert

Bei belegtem Anschluss prüfe vor Ort, ob CNCjs, LightBurn oder ein anderes Programm das Gerät verwendet. Gib den Anschluss erst nach sicherem Stillstand frei. Bei fehlenden Rechten prüfe das Dienstkonto und seine serielle Gruppe. Bei einem verschwundenen Anschluss überprüfe die Verbindung am Pi und aktualisiere die Liste.

Bei einer mehrdeutigen Zuordnung zeigt die Geräteliste die Anzahl der betroffenen Anschlüsse. Prüfe die Geräte lokal. Zeigt die App eine fehlende USB-Kennung, prüfe den Adapter und die USB-Verbindung zum Linux-Server. Eine Auswahl anhand des Namens allein reicht nicht aus.

Im Entwicklungsstand kannst du bei einem GRBL-Profil auch unter **USB-Diagnose** den kurzen Statustest wählen. Bei eingerichteter USB-Steuerung findest du ihn unter **Weitere Diagnose und Statusbeobachtung**. Die App sendet einmal `?` und schließt anschließend den Anschluss. Für eine erneute Abfrage muss die Trennung von Antrieben und Laserquelle vor Ort erneut geprüft werden.

Bei einem Fehler zeigt die App den Prüfschritt und die Baudrate. Unlesbare Zeichen können auf die falsche Baudrate hindeuten. Eine Antwort mit Kommas statt senkrechter Striche kann ein älteres Statusformat sein. Prüfe Gerät, Handbuch und Datenkabel. Bei fehlender Antwort ist der Maschinenzustand unbekannt.

Meldet der Controller einen numerischen Fehler oder Alarm, zeigt die Diagnose auch den Code. Die Bedeutung hängt von der installierten Firmware ab. Bei einer erweiterten Abfrage steht dabei, nach welcher Einstellung gefragt wurde.

Scheitert die Erkennung beim Verbinden oder unmittelbar vor einer Bewegung, findest du unter **Maschine** die letzte fehlgeschlagene Leseabfrage. Prüfe dort den Schritt, den Hinweis zum Antwortformat und die bereits beantworteten Abfragen. Diese Angaben sind für angemeldete Bediener und Administratoren sichtbar. Sie bleiben bis zum Quittieren oder bis zum Serverneustart im Arbeitsspeicher. Ein Verbindungsfehler bestätigt keinen Stillstand. Sichere die Maschine vor Ort und trenne sie vor dem Quittieren physisch von der Energieversorgung. Sie bleibt getrennt.

Mit **Details zur Diagnose → USB-Bericht speichern** erhältst du eine kleine JSON-Datei. Sie enthält Prüfschritt, Antwortformat, Baudrate, Zähler und gegebenenfalls den Einstellungsnamen oder Fehlercode. Seriennummer, Anschluss, Einstellungswerte und Rohdaten sind ausgeschlossen. Die Datei bleibt auf deinem Gerät. Prüfe sie vor einer Weitergabe.

## 3. Zuerst nur Bewegung prüfen

Falls du ohne bestehende Leseverbindung beginnst, öffne **Maschine → USB-Steuerung einrichten**. Gib die gemessene linke untere Ecke in Maschinenkoordinaten ein. Wähle unter **Steuerungsart** die [direkte Browsersteuerung](#direkte-browsersteuerung-ohne-kopplung), eine **separate USB-Tastatur direkt am Pi** oder die geprüften, elektrisch getrennten Rückmeldungen der Schutzschaltung. Eine Tastatur meldet nur eine lokale Bedienhandlung. Sie erkennt keinen Not-Aus, Türkontakt oder Laserzustand. Verwende sie nie zur Passworteingabe.

- Wähle **Nur Bewegung**. Klicke je nach Einstieg auf **Einrichtung prüfen** oder **Prüfung am Pi vorbereiten**. Ein Administrator muss den angezeigten Befehl innerhalb von 15 Minuten in einem Pi-Terminal prüfen. Vergleiche Gerät, Konfiguration und Einstellungen im Terminal vor jeder Bestätigung. Bei Zweifeln abbrechen.
- Mit `?` zeigt das Terminal alle Werte. Bei einer separaten Freigabetastatur fordert der Pi dich auf, dort innerhalb von 30 Sekunden F8 zu drücken und loszulassen. Esc bricht ab. Diese Prüfung gilt ausschließlich für die Tastatur. Im Tastaturbetrieb braucht jeder Fahrbefehl eine neue Bestätigung.
- Lass die Seite offen. Falls der Browser die Zwischenablage sperrt, markiert **Befehl kopieren** den gesamten Text. Drücke auf dem Mac **⌘C** oder am PC **Strg+C**. Sobald der Pi genau diese Einrichtung bestätigt, erscheint **Verbinden** mit dem freigegebenen Modus. Der Anschluss bleibt geschlossen, bis du das Gerät und seine physische Trennung erneut geprüft und die Verbindung selbst geöffnet hast.
- Verbinde das eingerichtete Profil bei weiter isolierter Maschine. Prüfe den Controllerbericht. Führe erst nach gesonderter Freigabe den örtlichen Bewegungstest nach Herstelleranweisung durch. Die Laserquelle muss während der gesamten Bewegungsprüfung unabhängig physisch getrennt bleiben.
- Für jede angeforderte Aktion zuerst die Vorschau prüfen. Bei Tastatur- oder GPIO-Betrieb danach an der separaten Tastatur **F8 drücken und loslassen** oder den geprüften lokalen Taster verwenden. Die Freigabe gilt einmalig für höchstens 15 Sekunden. Erst die bestätigte Schaltfläche in der Sitzung, die die Verbindung geöffnet hat, sendet die Aktion.
- Prüfe Referenz, Richtung, gemessene Wege, Nullpunkt, Freiräume und **Position und Rahmen** bei getrennter Quelle. Eine erfolgreich abgeschlossene Rahmenfahrt ist Voraussetzung für die nächste Stufe. Die örtliche Prüfung von Schutzfunktionen und Fehlerfällen bleibt zusätzlich nötig.

### Ohne Tastatur arbeiten

Hat die Maschine nur einen Ein-/Ausschalter, kannst du im Dialog **Nur ein Ein-/Ausschalter?** direkt **Nur lesend verbinden** wählen. Beachte die oben beschriebene Trennung der Energieversorgung. Über **Studio öffnen** kannst du weiterarbeiten, während die Leseverbindung bestehen bleibt. Fehlt eine bereits eingerichtete Tastatur, können Admins in der Übersicht oder unter Maschine **Nur lesend verbinden** wählen. Vor einem Wechsel der Betriebsart die Verbindung trennen. Eine neu angeschlossene Tastatur schaltet die Steuerung nie automatisch frei.

Ohne Tastatur am Pi bietet die Ersteinrichtung bei geeigneter Maschine und Anmeldung direkt die Browsersteuerung an. Angaben zu Schutzeingängen im Profil wählen bei XY-Referenzfahrt keine GPIO-Schaltung aus. Für eine vorhandene Schaltung wähle **Weitere Eingänge → Steuerungsart → Schutzschaltung mit GPIO-Rückmeldung**. Dieser Weg erfordert eine geprüfte unabhängige Schutzschaltung mit Rückmeldekontakten, einen lokalen Bestätigungstaster und die Einrichtung am Pi. Im Browser kannst du **Stopp** direkt anfordern. Die Anforderung bestätigt keinen Stillstand. Der normale Ein-/Ausschalter liefert dem Pi keine Rückmeldung.

### Optionale Tastatur nachträglich anschließen

Wähle bei eingeklappter Auswahl **Weitere Eingänge**. Schließe die separate Tastatur am Pi an. Im geöffneten Formular aktualisiert sich die Liste automatisch, solange sie leer ist. Mit **Angeschlossene Tastaturen suchen** kannst du sie auch sofort aktualisieren. Bei einem Wechsel verwendest du das Aktualisieren-Symbol neben dem Gerät. Die Suche liest die Liste der Eingabegeräte. Der serielle Anschluss bleibt geschlossen. Die Koordinaten bleiben im Formular erhalten. Vergleiche den berechneten Bereich beider Achsen mit der Maschine, wähle die Tastatur neu aus und prüfe die Schutzmaßnahmen erneut. Bei einer geänderten Konfiguration musst du die Maske neu öffnen.

## 4. Beaufsichtigter Betrieb

### Direkte Browsersteuerung ohne Kopplung

Für eine Maschine mit geprüfter XY-Referenzfahrt und Endschaltern kannst du unter **Maschine → USB-Steuerung einrichten → Direkt im Browser steuern** den Betrieb ohne F8 oder GPIO einrichten. Danach können alle angemeldeten Bediener und Administratoren im lokalen Werkstattnetz die Maschine mit jedem Browser steuern. Eine Kopplung an ein Gerät oder ein bestimmtes Konto entfällt. Wenn die Auswahlliste bereits sichtbar ist, steht der Eintrag unter **Steuerungsart**. Für die Einrichtung brauchst du Administratorrechte. Die reine Namensanmeldung, API-Tokens und weitergeleitete Anfragen sind gesperrt.

Der Pi erkennt weder Anwesenheit noch Schutzkontakte, Betriebsart oder Not-Aus. Die Maschine muss die nötige Absicherung unabhängig gewährleisten. Schütze das iPad vor fremdem Zugriff und schließe Fernzugriffe aus. Über unverschlüsseltes HTTP können Zugangsdaten mitgelesen werden.

Die beiden bestehenden Prüfstufen für Bewegung und Laserleistung bleiben erhalten. Nach der Einrichtung löst die letzte Schaltfläche die angezeigte Aktion direkt aus. Vergewissere dich vor dem Tippen, dass die angezeigten Bedingungen erfüllt sind.

Zum Wechseln des iPads warte bis zum Stillstand und wähle **Trennen**. Melde dich auf dem neuen Gerät als Bediener oder Administrator an, wähle **Verbinden** und führe die Referenzfahrt durch. Eine erneute Einrichtung am Pi entfällt. Offene Aktionen werden nicht übertragen. Bestehende Einrichtungen für F8 oder GPIO bleiben unverändert. Eine ältere Entwicklungsversion mit Browser- oder Kontokennung erfordert eine neue Einrichtung. Geht das iPad verloren, sichere die Maschine vor Ort und widerrufe die Einrichtung am Pi.

### Aufträge und Rahmenfahrt

Im Entwicklungsstand führen **Start prüfen** oder **Rahmenfahrt prüfen** zur Prüfung der jeweiligen Aktion. Kontrolliere Datei, Material, Maße und die angezeigte Leistung des konkreten Vorgangs. Bestätige deine Anwesenheit, den freien Arbeitsbereich und die Schutzmaßnahmen im Dialog. Bei Tastatur- oder GPIO-Betrieb sind die Freigabe am Gerät und der abschließende Start eigene Schritte. Wenn du den Tab oder die Seite verlässt, wird die offene Anfrage verworfen. Das gilt auch für die Zurück-Taste. Ein laufender Auftrag wird dadurch nicht angehalten.

Erst nach bestandener, dokumentierter Bewegungs- und Schutzprüfung und ausdrücklicher Freigabe durch die verantwortliche Person kommt die zweite Stufe **Bewegung und Laserleistung** infrage. Trenne die Verbindung im bestätigten Ruhezustand und isoliere die Maschine erneut. Vergleiche die angezeigte linke untere Ecke und die Eingänge aus dem Bewegungstest mit dem Aufbau vor Ort. Eine erneute Eingabe entfällt. Lass dieselbe Konfiguration am Pi gesondert prüfen und bestätigen. Für geänderte Werte ist ein neuer Bewegungstest nötig. Ein geändertes Profil oder eine Störung erfordert eine neue Bewegungsprüfung.

Erstelle unter **Materialien** eigene Werte für Schnitt und Gravur. Wähle die passende Vorlage in Studio, prüfe die Bahnen und wähle **Auftrag vorbereiten**. Prüfe Rahmen, Start und Fortsetzung einzeln. Bei direkter Browsersteuerung bestätigt die jeweilige Schaltfläche die angezeigten Bedingungen. Bleib vor Ort. Keine automatische Fortsetzung oder Abarbeitung der Warteschlange.

**Bei Störung ist der Stillstand unbestätigt.** Nutze die unabhängige Notabschaltung und das örtliche Notfallverfahren. Ein Softwarestopp, Esc an der separaten Tastatur oder ein abgezogenes USB-Kabel beweist keine Abschaltung. Prüfe den Aufbau nach sicherer Trennung. Die Fehlerquittierung bewegt nichts und startet keine Verbindung.

## Wartung

Bei Tastaturbetrieb muss ein Administrator nach einem Neustart des Pi oder erneutem Anstecken der Tastatur bei getrennter Maschine das Gerät prüfen und den vorübergehenden Lesezugriff erneuern. Der Dienst benötigt keinen Zugriff auf alle Eingabegeräte.

```sh
sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py --de key
```

Drücke F8 nach Aufforderung auf der zugeordneten Tastatur am Pi. Die Eingabe des Textes „F8“ über SSH genügt nicht. Übersicht und Maschinenseite erkennen die erneuerte Leseberechtigung automatisch. Zum Öffnen der Verbindung wähle anschließend **Verbinden**.

Zum Entfernen der Freigabe nach sicherer Trennung und Schließen der USB-Verbindung verwende `sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py --de remove`. [Sicherung und Wiederherstellung](sicherung.md) übertragen keine lokale Freigabe.

Eine ältere Entwicklungsdatei mit Konto- oder Browserkennung sperrt die Steuerung. Schließe USB und trenne die Maschine sicher von der Energieversorgung. Verwende am Pi den obigen Befehl zum Entfernen, prüfe die Warnung und bestätige nur den veralteten Eintrag mit `REMOVE`. Durchlaufe anschließend beide Einrichtungsstufen erneut. Unbekannte oder beschädigte Dateien bleiben gesperrt und müssen vor Ort geprüft werden.
