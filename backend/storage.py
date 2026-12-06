import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path

from iot.contracts import Telemetry, utc_text


class ReadingStore:
    def __init__(self, path: Path):
        self.path = path

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        return conn

    def initialize(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as conn:
            conn.executescript("""
                PRAGMA journal_mode = WAL;
                CREATE TABLE IF NOT EXISTS readings (
                    schema_version INTEGER NOT NULL,
                    event_id TEXT NOT NULL,
                    gateway_id TEXT NOT NULL,
                    node_id TEXT NOT NULL,
                    room_id TEXT NOT NULL,
                    observed_at TEXT NOT NULL,
                    temperature_c REAL NOT NULL,
                    humidity_pct REAL NOT NULL,
                    PRIMARY KEY (gateway_id, event_id)
                );
                CREATE INDEX IF NOT EXISTS readings_room_time
                    ON readings (room_id, observed_at, gateway_id, event_id);
            """)

    def insert(self, readings: list[Telemetry]) -> int:
        rows = [
            (
                r.schema_version, r.event_id, r.gateway_id, r.node_id, r.room_id,
                utc_text(r.observed_at), r.temperature_c, r.humidity_pct,
            )
            for r in readings
        ]
        with closing(self.connect()) as conn, conn:
            result = conn.executemany("""
                INSERT INTO readings (
                    schema_version, event_id, gateway_id, node_id, room_id,
                    observed_at, temperature_c, humidity_pct
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(gateway_id, event_id) DO NOTHING
            """, rows)
            return result.rowcount

    def history(
        self, room_id: str, start: datetime | None, end: datetime | None, limit: int
    ) -> list[dict]:
        conditions = ["room_id = ?"]
        params = [room_id]
        if start is not None:
            conditions.append("observed_at >= ?")
            params.append(utc_text(start))
        if end is not None:
            conditions.append("observed_at < ?")
            params.append(utc_text(end))

        with closing(self.connect()) as conn:
            rows = conn.execute(f"""
                SELECT * FROM readings WHERE {' AND '.join(conditions)}
                ORDER BY observed_at DESC, gateway_id DESC, event_id DESC LIMIT ?
            """, (*params, limit)).fetchall()
        return [dict(row) for row in rows]
