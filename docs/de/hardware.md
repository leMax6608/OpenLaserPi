# SCULPFUN S30 vor Ort prüfen

**Stand der Alpha** · Bisher wurde keine reale Maschine geprüft. Das Profil enthält bewusst keine freigegebene Arbeitsfläche, Motorgrenzen oder optische Leistung. Alpha 1 unterstützt nur Fahrten im Simulator. Die [experimentelle USB-Steuerung](usb-steuerung.md) im Entwicklungsstand kann eine reale Anlage bewegen und Laserleistung anfordern.

1. Lass den Laser getrennt. Notiere bei ausgeschalteter Anlage die genaue S30-Variante, Modulbezeichnung, Platine, Rahmen, Erweiterungen, Endschalter und Zubehör. Vergleiche die Typenschilder mit dem passenden Handbuch. Die Herstellerwerte der [verschiedenen Varianten](../hardware/validation.md) sind keine vermessene Freigabe.
2. Installiere auf dem Pi zunächst nur den Simulator. Halte Pi-Modell, Betriebssystem, Architektur, Paketversion, Speicherverbrauch, Temperatur und Ergebnisse der Fehler- und Wiederanlauftests fest.
3. Beauftrage eine fachkundige Person mit der lokalen Prüfung. Dazu gehören die unabhängige Energieabschaltung, der Not-Aus, eine geeignete Einhausung, Verriegelungen, lokale Freigabe, Augenschutz, Absaugung, geeignete Materialien und Brandschutz. Eine Kamera und Softwaretasten ersetzen keine dieser Maßnahmen.
4. Eine Leseabfrage braucht eine gesonderte ausdrückliche Freigabe vor Ort. Laser und Motoren müssen unabhängig stromlos und gegen Wiedereinschalten gesichert sein. Prüfe auch die mögliche Versorgung über USB. Bereits das Öffnen des Anschlusses kann die Platine zurücksetzen und Startbefehle auslösen. Bei Unklarheit bleibt die Schnittstelle geschlossen.
5. Prüfe im zugelassenen Diagnoseumfang Anschluss, Baudrate, Firmwarekennung, Einheiten, Achsen, Nullpunkt, Grenzwerte und Leistungsskala anhand der tatsächlichen Konfiguration. Aktive Eingänge, Alarme, unerwartete Antworten oder Verbindungsverlust beenden den Test. Verändere keine Einstellungen und überbrücke keine Schutzfunktion.
6. Nur nach ausdrücklicher Freigabe und unabhängiger physischer Trennung der Laserquelle kommt die [Bewegungsprüfung](usb-steuerung.md) infrage. Dokumentiere Referenz, Richtung, Verfahrweg, Rahmen, Befestigung, Stopp, Fehlerverhalten und Wiederanlauf. Die Freigabe für eine spätere beaufsichtigte Emissionsprüfung erfolgt davon getrennt durch eine qualifizierte Person vor Ort.

Dokumentiere Ergebnisse und offene Punkte im [englischen Prüfprotokoll](../hardware/validation.md). Entferne vor einer Veröffentlichung Seriennummern, Adressen, Zugangsdaten, persönliche Angaben und vertrauliche Bilder.

## Prüfprotokoll in OpenLaserPi

Lege deinen Laser unter **Maschinenprofile → Laser hinzufügen** an. Öffne als Administrator **Weitere Aktionen → Prüfprotokoll** bei deinem Profil. Lass die Simulation ausgewählt und den Laser getrennt. Das Protokoll verbindet sich mit keiner Maschine.

![Leeres Prüfprotokoll für einen S30 mit getrennt aufgeführten Herstellerangaben](../screenshots/hardware-log-de.png)

1. Trage unter **Ausstattung** nur abgelesene und geprüfte Angaben ein. Lass Unbekanntes leer. Die Nennmaße des Herstellers dienen der Orientierung. **Notizen speichern** gilt auch für die Prüfliste.
2. Unter **Prüfliste** steht **Offen** für ungeprüfte Punkte. Mit **Dokumentiert** vermerkst du eine Beobachtung. Kennzeichne Unklarheiten mit **Prüfen**. Kein Eintrag erteilt eine Freigabe.
3. Unter **Messwerte → 10 Sekunden messen** erfasst du die aktuelle Rechnerlast. Miss einmal ohne Auftrag und bei Bedarf erneut während einer Simulation. Die letzte Messung jeder Lastart bleibt erhalten. Der Server startet dazu keinen Auftrag. Bereits vorhandene Firmwareantworten kannst du als Text auswerten. Gespeichert werden die erkannte Version und ausgewählte Zahlenwerte.
4. Über **Teilen → JSON-Bericht prüfen** siehst du vor dem Herunterladen den gesamten Bericht. Gehe ihn auch ohne Namen, Notizen und Gerätekennungen auf sensible Informationen durch. Es erfolgt kein automatischer Upload.

Alle Administratoren dieses Servers können die Einträge sehen. Speichere keine Zugangsdaten darin. Für einen Umbau bitte eine neue Profilversion oder eine Kopie anlegen. Frühere Protokolle bleiben zusammen mit den letzten zehn Profilversionen lesbar. Das Löschen eines Profils entfernt auch seine Protokolle. Bestehende Sicherungen können alte Einträge enthalten.

## Eigene Profile sichern und vergleichen

Im Entwicklungsstand nach Alpha 1 kannst du in **Maschinenprofile** das mitgelieferte Profil duplizieren und unter einem eigenen Namen speichern. Lass unbekannte Maße, Leistung und Grenzwerte leer. Verwende für Notizen keine Zugangsdaten. Angemeldete Konten sehen das aktuelle Profil.

Unter **Weitere Aktionen → Profilverlauf** sehen Administratoren nach der ersten Bearbeitung bis zu zehn frühere Stände. Prüfe die Änderungen vor der Bestätigung. Durch die Wiederherstellung entsteht eine neue Version. Auswahl, Verbindung und Firmware ändern sich dabei nicht. Wechsle vor dem Bearbeiten eines aktiven Profils zum Simulator. Gelöschte Profile verlieren auch ihre Historie. Aufträge behalten ihre jeweilige Kopie.

**Weitere Aktionen → Profil exportieren** lässt den USB-Anschluss und die Notizen zunächst weg. Für die eigene Sicherung lassen sich beide aufnehmen. Der Download direkt aus dem Verlauf enthält lokale Angaben. Prüfe vor dem Teilen auch die restlichen Felder.

## Welche Abfragen sind vorgesehen?

Die Diagnose zeigt vor der Bestätigung die serverseitig festgelegte Folge an. GRBL 1.1 wird nach Status, Identität, ausgewählten numerischen Einstellungen und Parserzustand gefragt. Beim experimentellen grblHAL-Profil wird die erweiterte Identitätsabfrage verwendet. Bei FluidNC wird die numerische Firmwareversion aus der Meldung herausgelesen. Für diese beiden experimentellen Familien werden keine Einstellungen abgefragt. Ohne bekannte Meldeeinheit sind Positionswerte nur Rohwerte. Bei Abweichungen zur Anleitung des konkreten Controllers bleibt der Anschluss geschlossen. [Technische Einzelheiten und Quellen](../hardware/controllers.md#diagnostic-transaction).

## Unerwartete Controller-Antwort

Wenn der kurze Statustest Daten empfängt, achte auf Hinweise zu Position und Vorschub. Eine ESP32-Startmeldung kann zum [separaten Statusformat](../hardware/grbl-esp32.md#isolated-status-check) gehören. Sie beweist weder das genaue Modell noch die Eignung zur Steuerung.

Meldet die Profilprüfung mehrere Abweichungen, zeigt sie die betroffenen GRBL-Nummern. Die Werte stammen aus dem letzten Lesevorgang. Vergleiche sie vor Ort mit dem richtigen Handbuch und dem Profil. Übertrage keine Werte aus dem Beispielbild in die Firmware.

![Beispiel mit vier absichtlich widersprüchlichen Werten im virtuellen USB-Test](../screenshots/usb-settings-de.png)

Nach einem Gerätewechsel prüfst du den Anschluss neu. Bei einem vorübergehenden Fehler der Geräteliste bleibt die Eingabe im Dialog erhalten. **Erneut versuchen** lädt nur die Geräteliste. Die Freigabe zum Auslesen gilt immer für einen einzigen Versuch.

Lies zuerst die fett markierte Meldung in der USB-Diagnose und den Prüfschritt darunter. **Zuvor empfangen** zeigt die Antwortgruppen, die in diesem Versuch schon vorlagen. Wenn etwa der Status und die Firmware gelesen wurden, aber die Einstellungen fehlschlagen, musst du keinen zweiten Statustest starten.

- Bei **Statusabfrage (?)** beachte den Hinweis zu Positionswerten, Achsen, Versatz oder Vorschub. Vergleiche das Protokoll mit dem Handbuch der eingebauten Platine.
- Meldet der Controller nur die Werkstückposition (WPos), fehlt der Steuerung die Maschinenposition (MPos). Ein einzelner Status kann lesbar sein, obwohl der vollständige Test scheitert.
- Unter **Details zur Diagnose → USB-Bericht speichern** erhältst du einen lokalen Bericht ohne Gerätenamen, Anschlusspfad oder Originalantwort. Er enthält feste Kategorien und Zähler. Prüfe ihn vor dem Teilen.

Die App sucht nach dem Versuch erneut nach USB-Geräten. Das öffnet den Anschluss nicht. Prüfe die Maschine vor Ort und lass die Schutzmaßnahmen aktiv. Verändere keine Firmwareeinstellungen, um eine Prüfung zu umgehen.

## Zeitlich begrenzte Beobachtung

Nur ein ausdrücklich freigegebener, von Motor- und Laserenergie unabhängig getrennter GRBL-1.1-Aufbau kommt für diese Diagnose infrage. Die normale Abfrage liefert einen einzelnen Bericht. Bei ausgewählter Beobachtung folgen nach der Erkennung höchstens 30 Sekunden lang Statusabfragen mit maximal einer Abfrage pro Sekunde. Das Verlassen der Diagnose, ein abgemeldetes Konto, unerwartete Aktivität und ein geänderter Positionswert beenden die Abfrage. Über **Beobachtung beenden** kann ein Administrator den Anschluss schließen lassen. Aufträge bleiben gesperrt. Prüfe jede Unsicherheit vor Ort anhand des unabhängigen Schutzkonzepts. Der gemeldete Zustand kann die tatsächliche Abschaltung der Laserquelle nicht nachweisen. Die Funktion wurde ausschließlich mit Softwaregegenstellen und virtuellen Anschlüssen getestet.
