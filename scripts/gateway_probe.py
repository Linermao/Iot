import argparse
import json
from itertools import batched
from threading import Event

from paho.mqtt import client as mqtt

from iot.contracts import SIM_GATEWAY_ID, telemetry_topic
from iot.settings import Settings
from scripts.hangzhou_fixture import MINUTES, readings


class GatewayProbe:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, protocol=mqtt.MQTTv311)
        self.connected = Event()
        self.connect_reason = None
        self.client.on_connect = self.on_connect

    def on_connect(self, client, userdata, flags, reason, properties):
        self.connect_reason = reason
        self.connected.set()

    def publish(self, messages) -> int:
        topic = telemetry_topic(SIM_GATEWAY_ID)
        self.client.connect(self.settings.mqtt_host, self.settings.mqtt_port)
        self.client.loop_start()
        count = 0
        try:
            if not self.connected.wait(10):
                raise TimeoutError("MQTT broker did not confirm connection")
            if self.connect_reason.is_failure:
                raise RuntimeError(f"MQTT connection rejected: {self.connect_reason}")
            for batch in batched(messages, 100):
                sent = [self.client.publish(topic, json.dumps(message), qos=1) for message in batch]
                for publication in sent:
                    publication.wait_for_publish(timeout=10)
                    if not publication.is_published():
                        raise TimeoutError(f"MQTT did not acknowledge message {publication.mid}")
                    count += 1
        finally:
            self.client.disconnect()
            self.client.loop_stop()
        return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Probe MQTT ingestion with synthetic gateway readings")
    parser.add_argument("--minutes", type=int, default=MINUTES)
    args = parser.parse_args()
    if not 1 <= args.minutes <= MINUTES:
        parser.error(f"--minutes must be between 1 and {MINUTES}")
    count = GatewayProbe(Settings.from_env()).publish(readings(args.minutes))
    print(f"Published {count} synthetic readings with MQTT QoS 1")
