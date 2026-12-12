# B2500 Flespi Bridge

Diese App verbindet den vorhandenen MQTT-Dienst von Home Assistant mit mqtt.flespi.io über TLS auf Port 8883. hm2mqtt bleibt für die Gerätefunktionen zuständig. Keine zusätzliche Mosquitto-Bridge für dasselbe Gerät betreiben.

1. In der Konfiguration unter device_id die zwölfstellige Geräte-ID ohne Doppelpunkte eingeben.
2. Unter flespi_token einen eigenen eingeschränkten Flespi-Token speichern. Für die Statusdaten benötigt er Subscribe auf `hame_energy/HMJ-2/device/<device_id>/ctrl` und für Befehle Publish auf `hame_energy/HMJ-2/App/<device_id>/ctrl`. Den Platzhalter durch die kleingeschriebene Geräte-ID ersetzen. Token und Backups vertraulich behandeln.
3. Speichern und starten. Im Protokoll für beide Broker auf „Abo aktiv“ achten. Eine erfolgreiche Anmeldung allein bestätigt keine Antwort des Speichers.
4. Über MAC-Home die B2500-Prüfung ausführen. Nach der ersten Antwort die gefundenen Entitäten prüfen.

Die App öffnet keine eingehenden Ports. Sie reicht nur aktuelle Telegramme der beiden Topics weiter. Beim Ausfall einer Verbindung werden Befehle verworfen. Zum Rückbau die App stoppen und deinstallieren und den eigenen Token in Flespi widerrufen. Den von MAC-Energy verwendeten Token unverändert lassen.
