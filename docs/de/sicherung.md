# Datensicherung und Updates

Wechsle nach Überprüfung der realen Maschine zur ruhenden Simulation. Melde dich als Administrator an. Unter **System → Sicherung erstellen** erhältst du ein verschlüsseltes Archiv. Prüfe es mit **Prüfen und ansehen** und lade es herunter.

**Sichere die Datei /var/lib/openlaserpi/private/recovery.key zusätzlich auf einem getrennten, verschlüsselten Datenträger.** Ohne den ursprünglichen Schlüssel ist das Archiv unbrauchbar. Teile weder das Archiv noch den Schlüssel. Die Sicherung enthält auch Konten samt Passwort-Hashes und Kameraaufnahmen. Zugangsdaten für MQTT und die Host-Konfiguration müssen separat verwaltet werden.

Auf einem neuen Pi installierst du zuerst dieselbe oder eine kompatible neuere Version und richtest ein temporäres Administratorkonto ein. Halte den Dienst an und stelle den ursprünglichen Schlüssel im Datenverzeichnis mit Benutzer und Gruppe openlaserpi und Modus 0600 wieder her. Sichere vorhandene Daten und bisherige Schlüssel vor jeder Ersetzung.

Starte den Dienst. Importiere die Sicherung und kontrolliere Prüfsumme, Datum und Inhalt. Mit dem aktuellen Administratorpasswort und **RESTORE** bestätigst du das Ersetzen des Datenbestands. Vorher wird ein Wiederherstellungspunkt erzeugt. Melde dich anschließend mit einem Konto aus der Sicherung an. Sitzungen, Tokens und Auftragsfreigaben verfallen. Der Simulator ist aktiv. Kameras, MQTT und Erweiterungen bleiben aus, bis du sie erneut konfigurierst.

USB-Freigaben gehören zu einem bestimmten Aufbau. Übertrage `/etc/openlaserpi/commission.json` und die Berechtigung für die separate Tastatur niemals auf ein anderes System. Eine Sicherung enthält weder die USB-Sitzung noch die Bestätigung der Rahmenfahrt. Nach einer Wiederherstellung oder Rückkehr zur vorherigen Version beginnt die Prüfung erneut mit der Bewegungsfreigabe. Eine ungeklärte USB-Sitzung verhindert Wartungsarbeiten auch bei gestopptem Dienst.

Die Update-Suche kontaktiert GitHub nur auf Anforderung. Aktiviere den Vorabkanal für Alpha-Versionen. Prüfe die Versionshinweise. Die native Installation bereitet das Paket nach Eingabe von Passwort und **UPDATE** vor. Der angezeigte Befehl für den Pi prüft die Veröffentlichung erneut und ruft das Installationsskript auf. Für Docker und die Entwicklungsumgebung erfolgen Updates über den Host.

Details, Größenlimits, Verzeichnisrechte und Rückkehr zur vorherigen Version stehen im [englischen Betriebshandbuch](../installation/recovery.md).

## Zur vorherigen Version zurückkehren

Der Installer der veröffentlichten Alpha 1 legt bei einem Versionswechsel nur die frühere Datenbank ab. Für inzwischen gelöschte Dateien und Kamerabilder brauchst du eine vollständige Sicherung. Verwende bei diesem älteren Verfahren das zugehörige Installationspaket.

Ab dem Entwicklungsstand Alpha 2 erstellt der neue Installer vor dem Wechsel zusätzlich eine verschlüsselte Sicherung mit Datenbank, Programmen und zugehörigen Bildern. Diese Anleitung gilt für einen Wechsel mit dem neuen Installer.

1. Erstelle vor dem Update eine eigene geprüfte Sicherung. Bewahre beide Serverpakete und den ursprünglichen Schlüssel getrennt auf. Sorge für ausreichend freien Speicher in `/opt` und `/var`. Plane für die Wiederherstellung Platz für zwei temporäre Kopien der Daten und die Datenbank ein.
2. Trenne die Hardware, stelle den Simulator auf Bereitschaft und prüfe das Dienstprotokoll mit `sudo journalctl -u openlaserpi -n 80 --no-pager`. Erstelle vor der Rückkehr eine unabhängige Kopie des gestoppten Systems. Die Konten und Passwörter werden ebenfalls auf ihren damaligen Stand zurückgesetzt.
3. Führe im geprüften **neueren** Installationspaket `sudo bash install.sh --rollback` aus. Das Skript prüft den Versionswechsel, die Datenbank und die Dateiinhalte. Es sichert den neueren Datenstand unter `/opt/openlaserpi/rescue/state.olpb` und stellt den früheren Stand aus `/opt/openlaserpi/before/state.olpb` wieder her.
4. Melde dich mit einem früheren Administratorkonto an. Kontrolliere Konten, Vorlagen, Aufträge und Dateien. Sitzungen und Tokens sind ungültig. Der Simulator ist aktiv. MQTT, Kameras und Erweiterungen sind deaktiviert.
5. Für die spätere Rückkehr zum neueren Stand sichere zuerst die Datei aus `rescue` mit dem passenden Schlüssel. Installiere die zugehörige neuere Version und importiere die Datei in **System**. Ein ursprünglicher Stand ohne Administrator lässt sich nur über das Installationsskript wiederherstellen.

Pro Verzeichnis steht ein Sicherungsstand zur Verfügung. Beim nächsten Update wird `before` ersetzt, bei der nächsten Rückkehr `rescue`. Das vollständige Löschen bei der Deinstallation entfernt beide. Eine getrennte Sicherung bleibt erforderlich.

## Projekte und Entwürfe

Läuft deine Anmeldung ab, während der aktuelle Entwurf nur im Arbeitsspeicher liegt, melde dich im selben Tab mit demselben Bediener- oder Administratorkonto wieder an. Speichere das Projekt anschließend. Beim Kontowechsel, Neuladen oder Schließen des Tabs geht diese Kopie verloren. Zwischenablage, Rückgängig-Verlauf und Maschinenfreigaben werden nicht übernommen.

Unter **System** zeigt der Server getrennt an, wie viel Platz Dateien und Auftragsdaten, bearbeitbare Projekte und archivierte Entwürfe belegen. Das gemeinsame Limit `OLP_STORAGE_MB` beträgt anfangs 512 MiB. Sicherungen und Kameraaufnahmen brauchen zusätzlichen Platz. Prüfe deshalb auch den freien Speicher auf dem Datenträger.

Studio archiviert beim Erzeugen des G-Codes den Entwurf mit allen Ebenen und Einstellungen. Mehrere Aufträge können sich denselben unveränderten Entwurf teilen. Im Auftragsverlauf lädt **Originalentwurf** die JSON-Datei herunter. Mit **Kopie bearbeiten** entsteht ein eigenes Projekt. Der frühere Auftrag bleibt unverändert. Importierter Maschinencode hat keinen bearbeitbaren Originalentwurf.
