# Development Guide for the Multi-Room IoT Environment Monitoring and Control Project

## Project goal and scope

Build the software for a course project that collects temperature and relative humidity from ESP32 sensor nodes, analyzes readings with Apache Spark, and controls room devices through an ESP32 gateway. Start with the kitchen, bedroom, and living room. The course design uses two device classes (sensor nodes and relay-controlled actuators), two protocols (ESP-NOW and MQTT), persistent sensing and control records, and two Spark MLlib algorithms (K-means and linear regression).

The first release must show temperature and humidity for all three rooms and demonstrate predictive ON/OFF control for a kitchen fan. The bedroom and living room run in monitoring mode initially. After the fan loop works, implement the bedroom humidifier scenario from the proposal using sustained low humidity and a separate recovery threshold. Firmware and wiring are outside the software implementation scope. Agree on the gateway's MQTT contract with the hardware team and exercise it with the optional gateway probe in `scripts/` during development.

## Technology decisions

| Component | Default technology and responsibility |
| --- | --- |
| MQTT broker | Single-node EMQX for the course deployment. Use MQTT 3.1.1 with QoS 1 for telemetry, commands, and device acknowledgments. |
| Ingestion bridge | Python 3.12, Eclipse Paho MQTT 2.x, and the Confluent Kafka Python client. Forward telemetry and acknowledgments from EMQX into Kafka. |
| Stream buffer | Single-node Apache Kafka in KRaft mode. Use separate Kafka topics for telemetry and acknowledgments. |
| Stream processing and ML | Python 3.12, PySpark 4.1.x, and Java 17. Use Structured Streaming for validation and micro-batch delivery, and DataFrame-based Spark MLlib for both models. Pin the same Spark patch version in PySpark and the Kafka connector. |
| API, database, and control | Python 3.12, FastAPI, Pydantic, SQLite, and Paho MQTT. FastAPI owns database writes and control decisions. Use one backend process for the initial SQLite deployment and a persistent database volume. |
| Dashboard | Vue 3, TypeScript, Vite, and Apache ECharts. Poll the FastAPI REST API for room status, trends, predictions, and control history. |
| Development and demo | Docker Compose for services, a Python gateway probe with repeatable seeded data replay. Use local Spark for development and submit PySpark in client mode to a Spark standalone master with two workers for the distributed demo. |

Use Python for the software services because the required algorithms and stream processing are directly available through PySpark, and the bridge, backend, and gateway probe can share one language. Scala or Java are viable Spark alternatives if the course requires a JVM-language implementation. Rust could serve the API or bridge, but it would introduce a second toolchain alongside the Spark jobs with little benefit at this scale. If the hardware team asks for a firmware default, use ESP-IDF with C or C++.

Use the independent bridge so deployment is independent of the broker's native Kafka integration. EMQX 5.9 and later adopted the Business Source License. Its documented terms permit course development and testing on a single node. If the course explicitly requires an OSI-approved MQTT broker, use Eclipse Mosquitto with the same MQTT contract. Apache Spark fulfills the open-source distributed framework requirement. [EMQX licensing FAQ](https://www.emqx.com/en/content/license-faq) · [EMQX Kafka integration](https://docs.emqx.com/en/emqx/latest/develop/data-integration/data-bridge-kafka.html) · [Eclipse Mosquitto](https://mosquitto.org/)

## Data flow and ownership

1. ESP32 room nodes send temperature and humidity to the gateway over ESP-NOW. The gateway connects to Wi-Fi and publishes to EMQX. Confirm that the ESP-NOW peers and the gateway's Wi-Fi access point use the same radio channel. [Espressif ESP-NOW FAQ](https://docs.espressif.com/projects/esp-faq/en/latest/esp-faq-en-master.pdf#page=74)
2. The Python bridge subscribes to telemetry and device acknowledgments. Use a stable MQTT client ID, a persistent session, and manual acknowledgments after Kafka confirms delivery. Keep the MQTT network loop responsive while Kafka delivery is pending. Preserve event IDs on retries. [Paho MQTT client documentation](https://eclipse.dev/paho/files/paho.mqtt.python/html/client.html)
3. Spark reads Kafka using its Structured Streaming connector. Use explicit schemas, validate records, and log rejected messages with their Kafka coordinates and rejection reason. Use persistent checkpoint storage and deliver bounded batches to internal FastAPI endpoints via `foreachBatch`. Propagate transient API failures so Spark can retry. Keep the callback safe to rerun. For example, the connector for Spark 4.1.1 is `org.apache.spark:spark-sql-kafka-0-10_2.13:4.1.1`. [Spark Kafka integration guide](https://spark.apache.org/docs/4.1.1/streaming/structured-streaming-kafka-integration.html) · [Structured Streaming programming guide](https://spark.apache.org/docs/4.1.1/streaming/apis-on-dataframes-and-datasets.html)
4. FastAPI is the sole owner of the SQLite database. Store readings, cluster results, forecasts, commands, and device acknowledgments with their source IDs and timestamps. Index history by room and time. Use WAL mode and idempotent writes keyed by stable IDs. The dashboard queries only the API. [SQLite WAL documentation](https://sqlite.org/wal.html)
5. FastAPI persists a command before publishing it to EMQX. The gateway executes it or forwards it to the addressed actuator and publishes a correlated application-level acknowledgment. Display the actual device state only when an acknowledgment reports it. Treat broker delivery and device execution as separate events.

## MQTT contract

Use versioned JSON on the following topics. The literals `{gateway_id}` and `{device_id}` are topic parameters.

| Direction | Topic | Required payload |
| --- | --- | --- |
| Gateway to software | `iot/v1/gateways/{gateway_id}/telemetry` | `schema_version`, `event_id`, `gateway_id`, `node_id`, `room_id`, `observed_at`, `temperature_c`, `humidity_pct` |
| Software to gateway | `iot/v1/gateways/{gateway_id}/devices/{device_id}/commands` | `schema_version`, `command_id`, `gateway_id`, `device_id`, `desired_state`, `issued_at`, `expires_at`, `reason` |
| Gateway to software | `iot/v1/gateways/{gateway_id}/devices/{device_id}/acks` | `schema_version`, `ack_id`, `command_id`, `gateway_id`, `device_id`, `status`, `executed_at`; include `actual_state` on success and an error reason on failure. |

Use RFC 3339 UTC timestamps and explicit units. If a node lacks a usable clock, synchronize the gateway clock and use its receive time as `observed_at`. Assign one stable event ID per reading and reuse it on retransmission. Validate topic and payload IDs against configured room, sensor, and actuator mappings. Require finite measurements and humidity in the 0–100 percent range. Use `on` and `off` for explicit desired states, and publish commands without the MQTT retain flag. The gateway must reject expired commands and handle repeats of the same command ID without toggling the relay. Confirm these behaviors with gateway diagnostics before physical integration.

## Spark analytics and room assessment

Keep training on bounded historical data. Use separate Spark jobs for training and save versioned model pipelines, feature definitions, and metrics. Load the approved regression pipeline for live scoring. Use the same time alignment and feature construction for training and scoring. Store predictions with the room, source reading time and ID, target time, and model version. [PySpark MLlib API](https://spark.apache.org/docs/4.1.1/api/python/reference/pyspark.ml.html)

- **K-means** uses complete 15-minute windows grouped by room. Compute mean temperature, mean relative humidity, and last temperature minus first temperature in event-time order. Filter windows with insufficient coverage, scale the features with Spark MLlib, and start with `k = 3` for the seeded demo. Inspect centroids in the original units before labeling clusters. Store and display cluster assignments, counts, and total duration by room. Publish cluster labels and recent trends as context for the room assessment.
- **Linear regression** predicts temperature five minutes after the latest usable reading for the same room. Start with one configured sensor per room sampled at a regular cadence. Build features from recent temperature readings, temperature trend, and current humidity. Align training targets to five minutes ahead within a documented tolerance and skip rows with missing history or labels. Split training and evaluation chronologically and keep training target times before the evaluation period. Report held-out MAE in degrees Celsius alongside a baseline that uses the most recent measured temperature. Enable forecast-driven actuation only for an evaluated model that improves on that baseline. Report synthetic and hardware-data results separately.
- **Live scoring** reads a bounded lookback through the backend and combines it with validated readings from the current micro-batch. Score the latest fresh reading per affected room when it has enough history. Submit validated readings and their available forecasts together so the backend can store them and evaluate control in one transaction. Display forecast availability and freshness. Use a separate diagnostic deployment for replay with actuation enabled. Imported or replayed data in the hardware deployment is for analytics only.
- **Room assessment** shows current temperature and humidity against configured room bounds, the latest interpreted cluster when available, and predicted heat risk when a fresh forecast exists. Treat cluster labels as descriptive context. Apply explicit, configurable thresholds to the measurements and forecast to decide actuation.

## Control rules and dashboard

- **Kitchen fan.** Turn it on when a fresh reading meets or exceeds the configured temperature ceiling or an eligible five-minute forecast exceeds it. Start the demo ceiling at 29.0 °C. Turn it off after the measured temperature falls below a lower recovery threshold and any eligible forecast stays below the configured ceiling. Use configurable hysteresis and a minimum switching interval to avoid rapid toggling. If forecasting is unavailable, evaluate fresh measured temperatures. Skip automatic transitions when telemetry is stale.
- **Command lifecycle.** Evaluate only fresh, newer room observations for control. Atomically persist accepted control inputs and any resulting command. Use a persistent outbox and retry an unexpired command with the same ID. Prevent competing pending commands for one actuator. Record pending, published, applied, failed, and timed-out outcomes. Deduplicate acknowledgment events and correlate them by command ID. Keep confirmed device state separate from pending intent.
- **Dashboard.** Show current temperature, relative humidity, reading freshness, and room assessment for all three rooms. Plot measured and forecast temperatures with distinct styles and a threshold line. Show historical cluster summaries, command reasons, and confirmed device state. Mark synthetic data clearly.

## Implementation order and completion criteria

1. **Agree on the contract.** Align topic names, IDs, clocks, units, command expiry, and acknowledgment behavior with the hardware team. Use the seeded gateway probe to publish independent readings for all three rooms. Extend gateway diagnostics to exercise fan commands when the control loop is implemented.
2. **Complete ingestion.** Wire EMQX, the bridge, Kafka, Spark, FastAPI, and SQLite. Verify telemetry appears in the correct room, QoS 1 duplicates produce a single stored reading, and restarting the stream with its checkpoint preserves correct results.
3. **Complete analytics.** Replay enough seeded history to produce complete 15-minute windows and a chronological regression evaluation. Verify that both algorithms run through Spark MLlib. Record metrics and demonstrate both jobs on the Spark standalone deployment.
4. **Complete the fan loop and dashboard.** Demonstrate a fresh kitchen reading below the ceiling with a five-minute forecast above it, one ON command, and a matching device acknowledgment. Verify recovery sends OFF, retries cause no duplicate transition, stale input causes no automatic transition, and a missing acknowledgment appears as a timeout. Verify all three rooms display independent histories.
5. **Integrate hardware and document the demo.** Run the same contract against the ESP32 gateway, record whether the relay state matches the acknowledgment, and document reproducible launch, replay, and verification commands. After the fan loop works, add bedroom humidifier control through the same command and acknowledgment flow.
