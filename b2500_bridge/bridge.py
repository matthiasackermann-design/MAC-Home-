"""Relay only live HMJ-2 packets. Never queue commands across disconnects."""
import json
import os
import re
import signal
import ssl
import threading
import time
from urllib.request import Request, urlopen

import paho.mqtt.client as mqtt


class Relay:
    def __init__(self, mac, local, remote):
        if not re.fullmatch("[0-9a-f]{12}", mac):
            raise ValueError("Invalid device ID")
        self.mac = mac
        self.local, self.remote = local, remote
        self.ready = {local: False, remote: False}
        self.status = f"hame_energy/HMJ-2/device/{mac}/ctrl"
        self.command = f"hame_energy/HMJ-2/App/{mac}/ctrl"
        self.reported = set()
        for client in (local, remote):
            client.on_connect = self.connected
            client.on_disconnect = self.disconnected
            client.on_subscribe = self.subscribed
            client.on_message = self.forward
            client.reconnect_delay_set(2, 60)

    def label(self, client):
        return "Mosquitto" if client is self.local else "Flespi"

    def connected(self, client, userdata, flags, reason, properties):
        self.ready[client] = False
        if reason.is_failure:
            print(self.label(client), "Anmeldung fehlgeschlagen", reason.value)
            return
        client.subscribe(self.command if client is self.local else self.status, qos=0)

    def subscribed(self, client, userdata, mid, reasons, properties):
        ok = bool(reasons) and not any(r.is_failure for r in reasons)
        self.ready[client] = ok
        print(self.label(client), "Abo aktiv" if ok else "Abo abgelehnt")

    def disconnected(self, client, userdata, flags, reason, properties):
        self.ready[client] = False
        print(self.label(client), "getrennt")

    def forward(self, client, userdata, msg):
        if msg.retain or not msg.payload or not all(self.ready.values()):
            return
        if client is self.local and msg.topic == self.command:
            target = self.remote
        elif client is self.remote and msg.topic == self.status:
            target = self.local
        else:
            return
        if target.is_connected():
            info = target.publish(msg.topic, msg.payload, qos=0, retain=False)
            if info.rc == mqtt.MQTT_ERR_SUCCESS and client not in self.reported:
                self.reported.add(client)
                print(self.label(client), "erstes Live-Telegramm weitergereicht")

    def run(self, service, token, stop):
        self.local.username_pw_set(service.get("username"), service.get("password"))
        if service.get("ssl"):
            self.local.tls_set_context(ssl.create_default_context())
        self.remote.username_pw_set(token)
        self.remote.tls_set_context(ssl.create_default_context())
        self.local.connect_async(service["host"], int(service["port"]), 45)
        self.remote.connect_async("mqtt.flespi.io", 8883, 45)
        for c in self.ready:
            c.loop_start()
        while not stop.wait(60):
            for c, active in self.ready.items():
                if not active:
                    print(self.label(c), "noch nicht bereit")
        for c in self.ready:
            c.disconnect()
            c.loop_stop()


def service_info():
    request = Request("http://supervisor/services/mqtt", headers={
        "Authorization": "Bearer " + os.environ["SUPERVISOR_TOKEN"]})
    with urlopen(request, timeout=10) as response:
        return json.load(response)["data"]


def client():
    return mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, clean_session=True,
                       protocol=mqtt.MQTTv311)


if __name__ == "__main__":
    with open("/data/options.json", encoding="utf-8") as file:
        options = json.load(file)
    token = options.get("flespi_token", "").strip()
    if not token or any(c.isspace() for c in token):
        raise SystemExit("Flespi-Token in der Konfiguration prüfen.")
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    relay = Relay(options["device_id"].strip().lower(), client(), client())
    while not stop.is_set():
        try:
            service = service_info()
        except Exception:
            print("Warte auf den MQTT-Dienst des Supervisors.")
            stop.wait(30)
            continue
        relay.run(service, token, stop)
        break
