import argparse
import logging
import os
from itertools import batched

import httpx
import pyspark
from pyspark.sql import DataFrame, SparkSession, functions as F

from iot.contracts import (
    BATCH_LIMIT,
    ID_PATTERN,
    MQTT_GATEWAY_PREFIX,
    MQTT_TELEMETRY_SUFFIX,
    SENSORS,
    UTC_PATTERN,
)
from iot.settings import Settings

logger = logging.getLogger(__name__)

TELEMETRY_SCHEMA = """
    schema_version INT, event_id STRING, gateway_id STRING, node_id STRING,
    room_id STRING, observed_at STRING, temperature_c DOUBLE, humidity_pct DOUBLE
"""
FIELDS = tuple(field.strip().split()[0] for field in TELEMETRY_SCHEMA.split(","))


def validate_telemetry(records: DataFrame, allowed_gateways: tuple[str, ...]) -> DataFrame:
    parsed = records.select(
        "topic", "partition", "offset",
        F.col("key").cast("string").alias("mqtt_topic"),
        F.from_json(
            F.col("value").cast("string"), TELEMETRY_SCHEMA,
            {"allowNonNumericNumbers": "false", "allowSingleQuotes": "false"},
        ).alias("reading"),
    ).select("topic", "partition", "offset", "mqtt_topic", "reading.*")
    sensor_mapping = F.create_map(
        *[F.lit(value) for entry in SENSORS.items() for value in entry]
    )
    expected_topic = F.concat(
        F.lit(MQTT_GATEWAY_PREFIX), F.col("gateway_id"), F.lit(MQTT_TELEMETRY_SUFFIX)
    )
    checks = (
        (F.col("schema_version") == 1, "unsupported or missing schema version"),
        (F.col("event_id").rlike(ID_PATTERN), "invalid event ID"),
        (
            F.col("gateway_id").rlike(ID_PATTERN) & F.col("gateway_id").isin(*allowed_gateways),
            "unknown or invalid gateway",
        ),
        (F.col("mqtt_topic") == expected_topic, "topic and gateway ID mismatch"),
        (F.element_at(sensor_mapping, F.col("room_id")) == F.col("node_id"),
         "unknown room or unmapped sensor"),
        (
            F.col("observed_at").rlike(rf"\A{UTC_PATTERN}\z")
            & ~F.col("observed_at").startswith("0000")
            & F.try_to_timestamp("observed_at").isNotNull(),
            "invalid UTC timestamp",
        ),
        (F.abs(F.col("temperature_c")) < float("inf"), "invalid temperature"),
        (F.col("humidity_pct").between(0, 100), "invalid relative humidity"),
    )
    reasons = [
        F.when(~F.coalesce(condition, F.lit(False)), F.lit(reason))
        for condition, reason in checks
    ]
    return parsed.withColumn("rejection", F.coalesce(*reasons))


class TelemetrySink:
    def __init__(self, api: httpx.Client, settings: Settings):
        self.api = api
        self.settings = settings

    def write(self, batch: DataFrame, batch_id: int) -> None:
        readings = []
        for row in validate_telemetry(batch, self.settings.allowed_gateways).collect():
            if row.rejection:
                logger.warning(
                    "Rejected %s partition=%s offset=%s: %s",
                    row.topic, row.partition, row.offset, row.rejection,
                )
            else:
                readings.append({field: row[field] for field in FIELDS})
        for chunk in batched(readings, BATCH_LIMIT):
            result = self.api.post("/internal/telemetry", json=chunk).raise_for_status().json()
            logger.info(
                "Batch %s received=%d inserted=%d",
                batch_id, result["received"], result["inserted"],
            )


def run(settings: Settings, available_now: bool) -> None:
    connector = f"org.apache.spark:spark-sql-kafka-0-10_2.13:{pyspark.__version__}"
    session = (
        SparkSession.builder.appName("lot-telemetry")
        .master(os.getenv("LOT_SPARK_MASTER", "local[2]"))
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.jars.packages", os.getenv("SPARK_KAFKA_PACKAGE", connector))
        .getOrCreate()
    )
    session.sparkContext.setLogLevel("WARN")
    trigger = {"availableNow": True} if available_now else {"processingTime": "2 seconds"}
    try:
        with httpx.Client(base_url=settings.api_url, timeout=15) as api:
            sink = TelemetrySink(api, settings)
            records = (
                session.readStream.format("kafka")
                .option("kafka.bootstrap.servers", settings.kafka_bootstrap)
                .option("subscribe", settings.kafka_telemetry_topic)
                .option("startingOffsets", "earliest")
                .option("maxOffsetsPerTrigger", BATCH_LIMIT)
                .load()
            )
            query = (
                records.writeStream
                .option("checkpointLocation", str(settings.checkpoint.resolve()))
                .foreachBatch(sink.write)
                .trigger(**trigger)
                .start()
            )
            query.awaitTermination()
    finally:
        session.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ingest telemetry from Kafka into FastAPI")
    parser.add_argument("--available-now", action="store_true", help="Drain the Kafka backlog and exit")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    run(Settings.from_env(), args.available_now)
