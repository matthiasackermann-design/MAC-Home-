# Setup

Open MAC Home from the iPhone Home Screen, connect Home Assistant as usual, then Settings → Push-Benachrichtigungen. Choose "Push-Dienst einrichten", enable notifications, configure categories and save. Test a notification. Each device has its own subscription and settings. Changes restart only this add-on. If delivery fails, verify the web app permission and service status.

The add-on reads Home Assistant entity states every 5 seconds and sends Web Push directly to the browser provider. It creates a status-only entity sensor.mac_home_push_bridge. The server-side private key and notification history are in /data. The devices_json option is managed by MAC Home; do not copy it or share it. No device controls are invoked. Smoke notifications supplement the physical smoke detector only.
