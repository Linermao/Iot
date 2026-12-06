import re
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, BeforeValidator, Field

SIM_GATEWAY_ID = "gateway-sim"
SENSORS = {
    "kitchen": "node-kitchen",
    "bedroom": "node-bedroom",
    "living-room": "node-living-room",
}
MQTT_GATEWAY_PREFIX = "iot/v1/gateways/"
MQTT_TELEMETRY_SUFFIX = "/telemetry"
MQTT_TELEMETRY_FILTER = f"{MQTT_GATEWAY_PREFIX}+{MQTT_TELEMETRY_SUFFIX}"
BATCH_LIMIT = 1000
ID_PATTERN = r"\A[A-Za-z0-9_-]{1,128}\z"
UTC_PATTERN = r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z"

Identifier = Annotated[str, Field(pattern=ID_PATTERN)]
Room = Literal["kitchen", "bedroom", "living-room"]


def require_utc(value: object) -> object:
    if not isinstance(value, str) or not re.fullmatch(UTC_PATTERN, value):
        raise ValueError("Expected an RFC 3339 UTC timestamp ending in Z")
    return value


ObservedAt = Annotated[AwareDatetime, BeforeValidator(require_utc)]


def telemetry_topic(gateway_id: str) -> str:
    return f"{MQTT_GATEWAY_PREFIX}{gateway_id}{MQTT_TELEMETRY_SUFFIX}"


def utc_text(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


class Telemetry(BaseModel):
    schema_version: Annotated[int, Field(strict=True, ge=1, le=1)]
    event_id: Identifier
    gateway_id: Identifier
    node_id: Identifier
    room_id: Room
    observed_at: ObservedAt
    temperature_c: Annotated[float, Field(strict=True, allow_inf_nan=False)]
    humidity_pct: Annotated[float, Field(strict=True, ge=0, le=100)]
