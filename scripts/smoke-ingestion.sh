#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p .lot
work=$(mktemp -d .lot/smoke.XXXXXX)
run_id=$(basename "$work")
api_port=${LOT_SMOKE_API_PORT:-18000}
export LOT_API_URL="http://127.0.0.1:$api_port"
export LOT_DB_PATH="$work/readings.sqlite3"
export LOT_CHECKPOINT="$work/checkpoint"
export LOT_TELEMETRY_TOPIC="iot.$run_id"
export LOT_MQTT_CLIENT_ID="$run_id"

wait_for() {
    local description=$1
    shift
    for ((attempt = 0; attempt < 30; attempt++)); do
        if "$@"; then return; fi
        sleep 1
    done
    printf 'Timed out waiting for %s. Logs: %s\n' "$description" "$work" >&2
    return 1
}

kafka_topic() {
    python - "$@" <<'PY'
import sys

from confluent_kafka import TopicPartition
from confluent_kafka.admin import AdminClient, NewTopic, OffsetSpec

from iot.settings import Settings

settings = Settings.from_env()
admin = AdminClient({"bootstrap.servers": settings.kafka_bootstrap})
topic = settings.kafka_telemetry_topic
if len(sys.argv) == 1:
    request = NewTopic(topic, num_partitions=1, replication_factor=1)
    admin.create_topics([request], request_timeout=15)[topic].result()
else:
    partition = TopicPartition(topic, 0)
    result = admin.list_offsets({partition: OffsetSpec.latest()}, request_timeout=2)
    sys.exit(0 if result[partition].result().offset >= int(sys.argv[1]) else 1)
PY
}

drain() {
    local name=$1
    if ! python -m spark.streaming --available-now > "$work/$name.log" 2>&1; then
        cat "$work/$name.log" >&2
        return 1
    fi
}

if [[ "${LOT_SMOKE_EXTERNAL_BROKERS:-0}" != 1 ]]; then
    docker compose up -d --wait
fi
kafka_topic

python -m uvicorn backend.main:app --host 127.0.0.1 --port "$api_port" > "$work/api.log" 2>&1 &
api_pid=$!
python -m bridge.main > "$work/bridge.log" 2>&1 &
bridge_pid=$!
trap 'kill "$api_pid" "$bridge_pid" 2>/dev/null || true; wait "$api_pid" "$bridge_pid" 2>/dev/null || true' EXIT

wait_for FastAPI grep -Fq "Uvicorn running on $LOT_API_URL" "$work/api.log"
wait_for 'MQTT subscription' grep -Fq 'Subscribed to' "$work/bridge.log"

python - <<'PY'
from iot.settings import Settings
from scripts.gateway_probe import GatewayProbe
from scripts.hangzhou_fixture import readings

valid = list(readings(10))
invalid = {**valid[0], "event_id": "bad-sensor", "node_id": "node-bedroom"}
assert GatewayProbe(Settings.from_env()).publish([*valid, invalid]) == 31
PY
wait_for '31 Kafka records' kafka_topic 31
drain first
grep -F 'received=30 inserted=30' "$work/first.log"
grep -F 'unknown room or unmapped sensor' "$work/first.log"

python -m scripts.gateway_probe --minutes 10
wait_for '61 Kafka records' kafka_topic 61
drain replay
grep -F 'received=30 inserted=0' "$work/replay.log"

python - <<'PY'
import os

import httpx

from iot.contracts import SENSORS
from scripts.hangzhou_fixture import readings

with httpx.Client(base_url=os.environ["LOT_API_URL"]) as api:
    summaries = api.get("/api/rooms").raise_for_status().json()
    assert {summary["room_id"] for summary in summaries} == set(SENSORS), summaries
    for summary in summaries:
        room = summary["room_id"]
        actual = api.get(f"/api/rooms/{room}/readings").raise_for_status().json()
        expected = [row for row in readings(10) if row["room_id"] == room][::-1]
        assert len(actual) == len(expected), (room, actual)
        assert summary["latest"] == actual[0], room
        for received, sent in zip(actual, expected, strict=True):
            assert received["simulated"], received
            assert received["observed_at"].replace(".000000", "") == sent["observed_at"], received
            assert all(received[key] == sent[key] for key in sent if key != "observed_at"), received
print("Verified 30 readings across three rooms, invalid sensor rejection, and idempotent checkpoint restart")
PY
printf 'Logs and database: %s\n' "$work"
