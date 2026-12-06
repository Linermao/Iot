import os
from dataclasses import dataclass
from pathlib import Path

from iot.contracts import SIM_GATEWAY_ID


@dataclass(frozen=True)
class Settings:
    mqtt_host: str
    mqtt_port: int
    mqtt_client_id: str
    kafka_bootstrap: str
    kafka_telemetry_topic: str
    api_url: str
    db_path: Path
    checkpoint: Path
    gateway_id: str

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            mqtt_host=os.getenv("LOT_MQTT_HOST", "127.0.0.1"),
            mqtt_port=int(os.getenv("LOT_MQTT_PORT", "1883")),
            mqtt_client_id=os.getenv("LOT_MQTT_CLIENT_ID", "lot-ingestion-bridge"),
            kafka_bootstrap=os.getenv("LOT_KAFKA_BOOTSTRAP", "127.0.0.1:9092"),
            kafka_telemetry_topic=os.getenv("LOT_TELEMETRY_TOPIC", "iot.telemetry.v1"),
            api_url=os.getenv("LOT_API_URL", "http://127.0.0.1:8000"),
            db_path=Path(os.getenv("LOT_DB_PATH", ".lot/lot.sqlite3")),
            checkpoint=Path(os.getenv("LOT_CHECKPOINT", ".lot/spark/telemetry")),
            gateway_id=os.getenv("LOT_GATEWAY_ID", SIM_GATEWAY_ID),
        )

    @property
    def allowed_gateways(self) -> tuple[str, ...]:
        return tuple(dict.fromkeys((SIM_GATEWAY_ID, self.gateway_id)))
