# Optionale Verbindungen

[Zurück zum Schnellstart](schnellstart.md) · [MQTT](../integrations/mqtt.md) · [Kameras](../integrations/cameras.md)

Wähle im letzten Einrichtungsschritt bei Bedarf Kamera oder MQTT mit Home Assistant. Speichere die jeweiligen Einstellungen vor „Weiter“. Über „Einstellungen → Verbindungen einrichten“ kannst du die Schritte jederzeit wiederholen. Die Übersicht zeigt den lokalen Server, das Maschinenprofil, aktivierte Kameras und den Verbindungszustand des Brokers.

Die USB-Diagnose ist auf neuen Installationen gesperrt. Die Geräteauswahl erstellt eine Profilkopie. Das Auflisten öffnet keine Schnittstelle. Schon das Öffnen kann eine Steuerung zurücksetzen und Startbefehle der Platine auslösen. Lass die Abfrage aus, solange Gerät, Firmware, Stromtrennung und Schutzmaßnahmen vor Ort ungeklärt sind. Eine Freigabe zur Leseabfrage gilt höchstens zwei Minuten und nur einmal für die überprüfte Anmeldung, das Profil und die Gerätekennung. Es werden keine gemeldeten Werte in das Profil übernommen. Siehe [Diagnoseablauf](../hardware/controllers.md).

## Kamera mit dem Prüfraster ausrichten

Ab dem Entwicklungsstand nach Alpha 1 kannst du die Ausrichtung separat prüfen. Wähle **Kameras → Kamera hinzufügen → Simulation · Kalibrierbild**, gib einen Namen ein und aktiviere die Vorschauquelle. Wähle **Kalibrieren**. Kontrolliere die vier farbigen Eckpunkte des simulierten Rasters und speichere die Auswahl. Die normale Vorschau bleibt von der entzerrten Ansicht getrennt.

Öffne **Ausrichtung prüfen** und tippe im Uhrzeigersinn ab oben links auf die vier schwarzen Fadenkreuze. **Detail · 4×** zeigt den ausgewählten Punkt vergrößert. Die Pfeiltasten dort verschieben ihn um ein Bildpixel. **Abweichungen berechnen** zeigt Einzelwerte, größten Abstand und quadratischen Mittelwert. **Messwerte herunterladen** speichert eine JSON-Datei ohne Kamerabild.

Bei einer echten Kamera brauchst du unabhängige, feststehende Markierungen auf Höhe des Materials. Miss sie ab der linken unteren Ecke der Arbeitsfläche in Millimetern. Das Bild zählt von oben links. Prüfe neu, wenn sich Position, Brennweite, Kamerahöhe, Materialhöhe oder Auflösung ändern. Selbst eine geringe Abweichung an den gewählten Punkten gibt keine Sicherheit für die übrige Fläche. Weder der Test noch eine Kamera ersetzen Schutzmaßnahmen oder die Aufsicht vor Ort. [Technische Grenzen und API](../integrations/cameras.md#checking-registration-after-alpha1).
