# Optionale Verbindungen

[Zurück zum Schnellstart](schnellstart.md) · [MQTT](../integrations/mqtt.md) · [Kameras](../integrations/cameras.md)

Unter **Einstellungen → Verbindungen einrichten** kannst du nach der Ersteinrichtung eine Kamera oder MQTT mit Home Assistant hinzufügen. Die Übersicht zeigt Server, Maschinenprofil, Kameras und Brokerstatus.

**Laser bearbeiten** aktualisiert die Geräteliste automatisch. Die Auswahl im Formular ändert sich erst, wenn du ein Gerät übernimmst. Das Auflisten öffnet keine Schnittstelle. Schon das Öffnen kann eine Steuerung zurücksetzen und Startbefehle der Platine auslösen. Lies den Controller erst nach der [Prüfung vor Ort](usb-steuerung.md) aus. Eine Freigabe zur Leseabfrage gilt höchstens zwei Minuten und nur einmal für die überprüfte Anmeldung, das Profil und die Gerätekennung.

Auf einem Server mit USB-Steuerung kannst du ein neues GRBL-Profil um geprüfte Werte ergänzen. Profile mit bereits hinterlegten Maschinengrenzen oder Kalibrierung bleiben dabei erhalten. Siehe [Diagnoseablauf](../hardware/controllers.md).

## Kamera mit dem Prüfraster ausrichten

Ab dem Entwicklungsstand nach Alpha 1 kannst du die Ausrichtung separat prüfen. Wähle **Kameras → Kamera hinzufügen → Simulation · Kalibrierbild**, gib einen Namen ein und aktiviere die Vorschauquelle. Wähle **Kalibrieren**. Kontrolliere die vier farbigen Eckpunkte des simulierten Rasters und speichere die Auswahl. Die normale Vorschau bleibt von der entzerrten Ansicht getrennt.

Öffne **Ausrichtung prüfen** und tippe im Uhrzeigersinn ab oben links auf die vier schwarzen Fadenkreuze. **Detail · 4×** zeigt den ausgewählten Punkt vergrößert. Die Pfeiltasten dort verschieben ihn um ein Bildpixel. **Abweichungen berechnen** zeigt Einzelwerte, größten Abstand und quadratischen Mittelwert. **Messwerte herunterladen** speichert eine JSON-Datei ohne Kamerabild.

Bei einer echten Kamera brauchst du unabhängige, feststehende Markierungen auf Höhe des Materials. Miss sie ab der linken unteren Ecke der Arbeitsfläche in Millimetern. Das Bild zählt von oben links. Prüfe neu, wenn sich Position, Brennweite, Kamerahöhe, Materialhöhe oder Auflösung ändern. Selbst eine geringe Abweichung an den gewählten Punkten gibt keine Sicherheit für die übrige Fläche. Weder der Test noch eine Kamera ersetzen Schutzmaßnahmen oder die Aufsicht vor Ort. [Technische Grenzen und API](../integrations/cameras.md#checking-registration-after-alpha1).
