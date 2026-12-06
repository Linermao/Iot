from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone
from math import cos, pi
from random import Random

from iot.contracts import SENSORS, SIM_GATEWAY_ID

START = datetime(2026, 11, 23, tzinfo=timezone(timedelta(hours=8)))
DAY_MINUTES = 24 * 60
DEFAULT_SEED = 27

# Synthetic daily outdoor baselines for Nov 23 through Dec 6 (low, high, mean RH).
DAYS = (
    (10, 17, 86), (5, 13, 82), (3, 14, 80), (8, 19, 85),
    (8, 21, 70), (7, 18, 69), (5, 18, 67), (8, 24, 70),
    (9, 23, 74), (10, 22, 78), (12, 23, 77), (14, 24, 81),
    (15, 26, 83), (17, 26, 89),
)
MINUTES = len(DAYS) * DAY_MINUTES
ROOM_OFFSETS = {
    "kitchen": (1.0, 3.0),
    "bedroom": (-0.6, -5.0),
    "living-room": (0.0, 0.0),
}


def readings(minutes: int = MINUTES, seed: int = DEFAULT_SEED) -> Iterator[dict]:
    rng = Random(seed)
    for offset in range(minutes):
        day, minute = divmod(offset, DAY_MINUTES)
        low, high, mean_humidity = DAYS[day]
        daylight = (1 + cos(2 * pi * (minute / 60 - 15) / 24)) * 0.5
        outdoor = low + (high - low) * daylight
        observed = (START + timedelta(minutes=offset)).astimezone(UTC)
        cooking = max(0.0, 1.0 - abs(minute - 18 * 60) / 50)
        for room, node in SENSORS.items():
            temperature_offset, humidity_offset = ROOM_OFFSETS[room]
            heat = cooking if room == "kitchen" else 0.0
            yield {
                "schema_version": 1,
                "event_id": f"hz-20261123-{seed}-{offset:05d}-{room}",
                "gateway_id": SIM_GATEWAY_ID,
                "node_id": node,
                "room_id": room,
                "observed_at": observed.isoformat(timespec="seconds").replace("+00:00", "Z"),
                "temperature_c": round(12 + 0.63 * outdoor + temperature_offset
                                       + 3.5 * heat + rng.gauss(0, 0.16), 2),
                "humidity_pct": round(44 + 0.35 * mean_humidity - 9 * daylight
                                      + humidity_offset + 5 * heat + rng.gauss(0, 0.5), 2),
            }
