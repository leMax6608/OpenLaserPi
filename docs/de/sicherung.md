# Datensicherung und Updates

Wechsle nach Überprüfung der realen Maschine zur ruhenden Simulation. Melde dich als Administrator an. Unter **System → Sicherung erstellen** erhältst du ein verschlüsseltes Archiv. Prüfe es mit **Prüfen und ansehen** und lade es herunter.

**Sichere die Datei /var/lib/openlaserpi/private/recovery.key zusätzlich auf einem getrennten, verschlüsselten Datenträger.** Ohne den ursprünglichen Schlüssel ist das Archiv unbrauchbar. Teile weder das Archiv noch den Schlüssel. Die Sicherung enthält auch Konten samt Passwort-Hashes und Kameraaufnahmen. Zugangsdaten für MQTT und die Host-Konfiguration müssen separat verwaltet werden.

Auf einem neuen Pi installierst du zuerst dieselbe oder eine kompatible neuere Version und richtest ein temporäres Administratorkonto ein. Halte den Dienst an und stelle den ursprünglichen Schlüssel im Datenverzeichnis mit Benutzer und Gruppe openlaserpi und Modus 0600 wieder her. Sichere vorhandene Daten und bisherige Schlüssel vor jeder Ersetzung.

Starte den Dienst. Importiere die Sicherung und kontrolliere Prüfsumme, Datum und Inhalt. Mit dem aktuellen Administratorpasswort und **RESTORE** bestätigst du das Ersetzen des Datenbestands. Vorher wird ein Wiederherstellungspunkt erzeugt. Melde dich anschließend mit einem Konto aus der Sicherung an. Sitzungen, Tokens und Auftragsfreigaben verfallen. Der Simulator ist aktiv. Kameras, MQTT und Erweiterungen bleiben aus, bis du sie erneut konfigurierst.

Die Update-Suche kontaktiert GitHub nur auf Anforderung. Aktiviere den Vorabkanal für Alpha-Versionen. Prüfe die Versionshinweise. Die native Installation bereitet das Paket nach Eingabe von Passwort und **UPDATE** vor. Der angezeigte Befehl für den Pi prüft die Veröffentlichung erneut und ruft das Installationsskript auf. Für Docker und die Entwicklungsumgebung erfolgen Updates über den Host.

Details, Größenlimits, Verzeichnisrechte und Rückkehr zur vorherigen Version stehen im [englischen Betriebshandbuch](../installation/recovery.md).

## Projekte und Entwürfe

Unter **System** zeigt der Server getrennt an, wie viel Platz Dateien und Auftragsdaten, bearbeitbare Projekte und archivierte Entwürfe belegen. Das gemeinsame Limit `OLP_STORAGE_MB` beträgt anfangs 512 MiB. Sicherungen und Kameraaufnahmen brauchen zusätzlichen Platz. Prüfe deshalb auch den freien Speicher auf dem Datenträger.

Studio archiviert beim Erzeugen des G-Codes den Entwurf mit allen Ebenen und Einstellungen. Mehrere Aufträge können sich denselben unveränderten Entwurf teilen. Im Auftragsverlauf lädt **Originalentwurf** die JSON-Datei herunter. Mit **Kopie bearbeiten** entsteht ein eigenes Projekt. Der frühere Auftrag bleibt unverändert. Importierter Maschinencode hat keinen bearbeitbaren Originalentwurf.
