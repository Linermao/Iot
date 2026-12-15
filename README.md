# Multi-room IoT telemetry

Replay a seeded Hangzhou-inspired indoor dataset through MQTT, EMQX, Kafka, Spark Structured Streaming, FastAPI, and SQLite. The fixture generates 60,480 synthetic readings for November 23 through December 6, 2026, with one reading per room per minute. The outdoor baseline follows the late-November cool spell and early-December warm spell. Relative humidity, indoor conditions, and the kitchen cooking peak are generated for the demo. [Hangzhou weather outlook](https://hznews.hangzhou.com.cn/chengshi/content/2026-11/29/content_9378126.htm) · [November 23 weather snapshot](https://www.tianqibao.com/hangzhou/lishi/20261123.html)

## How a reading reaches the API

1. The ESP32 gateway will receive room readings over ESP-NOW and publish them to EMQX over MQTT. The optional gateway probe publishes synthetic readings at that same MQTT entry point.
2. The bridge subscribes to the gateway telemetry topics and forwards each message to Kafka with its original MQTT topic. It acknowledges the MQTT message after Kafka confirms delivery.
3. Spark Structured Streaming consumes Kafka in micro-batches, checks the schema and sensor mapping, and sends accepted readings to FastAPI. A persistent checkpoint records Kafka offsets across restarts.
4. FastAPI writes accepted readings to SQLite. A gateway ID and event ID together identify a reading, so replays leave a single stored row. The room API serves the latest reading and history from SQLite.

## Start the telemetry pipeline

From the project root, enter the Nix shell and start the two brokers. Docker must be available to the current user. The first Spark run resolves the version-matched Kafka connector from Maven.

```sh
nix develop
docker compose up -d --wait
docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server kafka:19092 --create --if-not-exists \
  --topic iot.telemetry.v1 --partitions 1 --replication-factor 1
```

Run each of these commands in an open Nix shell. Wait for `Subscribed to` in the bridge output before publishing diagnostic telemetry.

```sh
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
python -m bridge.main
python -m spark.streaming
```

Run the gateway probe when you need to troubleshoot the software path from EMQX onward. Replay ten minutes for a quick check or omit `--minutes 10` to replay the two-week dataset. Replaying the same period preserves event IDs.

```sh
python -m scripts.gateway_probe --minutes 10
curl -fsS http://127.0.0.1:8000/api/rooms
curl -fsS 'http://127.0.0.1:8000/api/rooms/kitchen/readings?limit=10'
```

The history endpoint returns newest first and supports timezone-aware `start` (inclusive) and `end` (exclusive). Probe readings carry `simulated: true`. The API creates the SQLite schema on startup. Keep the database and Spark checkpoint together when restarting the pipeline. Relaunch a failed bridge with the same client ID to resume its MQTT session.

| Setting | Default |
| --- | --- |
| `LOT_MQTT_HOST` and `LOT_MQTT_PORT` | `127.0.0.1` and `1883` |
| `LOT_KAFKA_BOOTSTRAP` | `127.0.0.1:9092` |
| `LOT_TELEMETRY_TOPIC` | `iot.telemetry.v1` |
| `LOT_MQTT_CLIENT_ID` | `lot-ingestion-bridge` |
| `LOT_API_URL` | `http://127.0.0.1:8000` |
| `LOT_DB_PATH` | `.lot/lot.sqlite3` |
| `LOT_CHECKPOINT` | `.lot/spark/telemetry` |
| `LOT_GATEWAY_ID` | `gateway-sim`. Set a hardware gateway ID to accept it as well. |
| `LOT_SPARK_MASTER` | `local[2]` |

The telemetry publisher uses MQTT 3.1.1 QoS 1. The probe uses gateway ID `gateway-sim` and node IDs `node-kitchen`, `node-bedroom`, and `node-living-room`. The default broker and API listeners are for local development. [MQTT contract](AGENTS.md#mqtt-contract)

## Start the frontend

Start FastAPI in one terminal inside the Nix shell. Check that it can return the room list.

```sh
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In another terminal, run `curl -fsS http://127.0.0.1:8000/api/rooms` to verify the API, then install the locked frontend dependencies and start Vite from the project root.

```sh
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open `http://localhost:5173` and keep both terminals running. For access from another device on the LAN, start Vite with the following command and open `http://<host-lan-ip>:5173` on that device.

```sh
npm --prefix frontend run dev -- --host 0.0.0.0 --port 5173 --strictPort
```

Keep FastAPI on `127.0.0.1:8000`. Vite forwards `/api` to it for both local and LAN clients. Use `LOT_API_URL` to point Vite at a different backend. The built static frontend expects `/api` on the same origin. If room readings are empty, verify that the telemetry pipeline has written data to the same SQLite database opened by FastAPI. Browser verification uses a separate SQLite file and stops its temporary Vite and FastAPI processes when it finishes.

Drag the apartment to orbit horizontally. Double-click empty space to reset the view. Click a room label for its current readings and history, or click an appliance in the model to open its switch. Switches affect the local scene until the device command API is implemented. If FastAPI is unavailable, unread rooms show dashes and the dashboard reports the connection loss.

Run `npm --prefix frontend run build` for TypeScript checks and a production bundle in `frontend/dist/`.

## End-to-end smoke check

Inside the Nix shell, run:

```sh
bash scripts/smoke-ingestion.sh
```

The check starts EMQX and Kafka or reuses the running Compose brokers, then launches a temporary FastAPI and bridge. It writes 30 valid readings and one invalid sensor mapping, drains Spark, and replays the valid records using the same Spark checkpoint. It compares the three API histories against the fixture and checks that Spark reports zero inserts on the repeated batch. Each run uses an isolated Kafka topic, SQLite file, and checkpoint. Logs and the database are saved under `.lot/`. Set `LOT_SMOKE_API_PORT` if port 18000 is already in use.

To use already running brokers, set their addresses with `LOT_MQTT_HOST`, `LOT_MQTT_PORT`, and `LOT_KAFKA_BOOTSTRAP` and run `LOT_SMOKE_EXTERNAL_BROKERS=1 bash scripts/smoke-ingestion.sh`. The Kafka broker must allow the test client to create an isolated topic.
