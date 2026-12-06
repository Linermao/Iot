from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Body, FastAPI, HTTPException, Query
from pydantic import AwareDatetime

from backend.storage import ReadingStore
from iot.contracts import BATCH_LIMIT, SENSORS, SIM_GATEWAY_ID, Room, Telemetry
from iot.settings import Settings


def labeled(reading: dict) -> dict:
    return {**reading, "simulated": reading["gateway_id"] == SIM_GATEWAY_ID}


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    store = ReadingStore(settings.db_path)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        store.initialize()
        yield

    app = FastAPI(title="Room telemetry", lifespan=lifespan)

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    @app.post("/internal/telemetry")
    def ingest(readings: Annotated[list[Telemetry], Body(max_length=BATCH_LIMIT)]) -> dict:
        for reading in readings:
            if (
                reading.gateway_id not in settings.allowed_gateways
                or SENSORS[reading.room_id] != reading.node_id
            ):
                raise HTTPException(422, f"Unmapped sensor for event {reading.event_id}")
        inserted = store.insert(readings)
        return {"received": len(readings), "inserted": inserted}

    @app.get("/api/rooms")
    def rooms() -> list[dict]:
        summaries = []
        for room_id in SENSORS:
            rows = store.history(room_id, None, None, 1)
            summaries.append({
                "room_id": room_id,
                "latest": labeled(rows[0]) if rows else None,
            })
        return summaries

    @app.get("/api/rooms/{room_id}/readings")
    def history(
        room_id: Room,
        start: AwareDatetime | None = None,
        end: AwareDatetime | None = None,
        limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    ) -> list[dict]:
        return [labeled(row) for row in store.history(room_id, start, end, limit)]

    return app


app = create_app()
