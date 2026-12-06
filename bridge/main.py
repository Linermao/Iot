import logging

from confluent_kafka import Producer
from paho.mqtt import client as mqtt

from iot.contracts import MQTT_TELEMETRY_FILTER
from iot.settings import Settings

logger = logging.getLogger(__name__)


class TelemetryBridge:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.producer = Producer({
            "bootstrap.servers": settings.kafka_bootstrap,
            "enable.idempotence": True,
            "delivery.timeout.ms": 30000,
        })
        self.mqtt = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=settings.mqtt_client_id,
            clean_session=False,
            protocol=mqtt.MQTTv311,
            manual_ack=True,
        )
        self.mqtt.on_connect = self.on_connect
        self.mqtt.on_subscribe = self.on_subscribe
        self.mqtt.on_message = self.on_message
        self.pending: set[int] = set()

    def on_connect(self, client, userdata, flags, reason, properties):
        if reason.is_failure:
            raise RuntimeError(f"MQTT connection rejected: {reason}")
        result, _ = client.subscribe(MQTT_TELEMETRY_FILTER, qos=1)
        if result != mqtt.MQTT_ERR_SUCCESS:
            raise RuntimeError(f"MQTT subscribe failed: {mqtt.error_string(result)}")

    def on_subscribe(self, client, userdata, mid, reasons, properties):
        if [reason.value for reason in reasons] != [1]:
            raise RuntimeError(f"MQTT QoS 1 subscription rejected: {reasons}")
        logger.info("Subscribed to %s", MQTT_TELEMETRY_FILTER)

    def on_message(self, client, userdata, message):
        if message.qos != 1:
            logger.warning("Dropped telemetry published without QoS 1 on %s", message.topic)
            return
        if message.mid in self.pending:
            return

        def delivered(error, record):
            if error is not None:
                raise RuntimeError(f"Kafka delivery failed: {error}")
            self.pending.remove(message.mid)
            result = client.ack(message.mid, message.qos)
            if result != mqtt.MQTT_ERR_SUCCESS:
                raise RuntimeError(f"MQTT acknowledgment failed: {mqtt.error_string(result)}")

        self.producer.produce(
            self.settings.kafka_telemetry_topic,
            key=message.topic,
            value=message.payload,
            on_delivery=delivered,
        )
        self.pending.add(message.mid)

    def run(self):
        self.mqtt.connect(self.settings.mqtt_host, self.settings.mqtt_port)
        try:
            while True:
                result = self.mqtt.loop(timeout=0.1)
                if result != mqtt.MQTT_ERR_SUCCESS:
                    raise RuntimeError(f"MQTT connection lost: {mqtt.error_string(result)}")
                self.producer.poll(0)
        finally:
            self.mqtt.disconnect()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    try:
        TelemetryBridge(Settings.from_env()).run()
    except KeyboardInterrupt:
        pass
