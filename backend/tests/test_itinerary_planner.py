"""Unit, KPI & FastAPI Integration Tests for Multi-Day Context-Aware TOPTW + ILS & Mid-Trip Re-Plan."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core import config as config_module
from app.core import database as db_module
from app.core.database import Base, get_db
from app.main import create_app
from app.services.itinerary_planner import (
    find_feasible_start_minute,
    plan_multi_day_itinerary,
    replan_multi_day_itinerary,
)
from scripts.seed_supabase import seed_database


def test_split_museum_opening_windows_enforced_strictly() -> None:
    split_windows = [[450, 690], [810, 1020]]  # 07:30-11:30 & 13:30-17:00
    # Arriving at 11:10 needing 60m -> finishes 12:10 > 11:30, wait to 13:30 is 140m > 20m -> infeasible!
    assert find_feasible_start_minute(670, 60, split_windows, day_end_min=1200) is None
    # Arriving at 13:15 needing 60m -> waits 15m (<=20m), starts 13:30 (810), ends 14:30 <= 17:00 -> feasible!
    assert find_feasible_start_minute(795, 60, split_windows, day_end_min=1200) == 810
    # Arriving at 16:30 needing 60m -> ends 17:30 > 17:00 -> infeasible!
    assert find_feasible_start_minute(990, 60, split_windows, day_end_min=1200) is None


@pytest.fixture(scope="module")
def itinerary_api_client(tmp_path_factory: pytest.TempPathFactory):
    tmp_dir: Path = tmp_path_factory.mktemp("itinerary_backend")
    db_file = tmp_dir / "test_itinerary.db"
    test_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        future=True,
        connect_args={"check_same_thread": False},
    )
    test_session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async def _override_get_db():
        async with test_session_factory() as session:
            yield session

    async def _init_and_seed() -> None:
        import app.models.entities  # noqa: F401

        async with test_engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with test_session_factory() as session:
            await seed_database(session=session, generate_embeddings=False, seed_demo_users=False)

    orig_engine = db_module.engine
    orig_session_local = db_module.AsyncSessionLocal
    orig_gemini_key = config_module.settings.GEMINI_API_KEY
    db_module.engine = test_engine
    db_module.AsyncSessionLocal = test_session_factory
    config_module.settings.GEMINI_API_KEY = ""

    test_app = create_app()
    test_app.dependency_overrides[get_db] = _override_get_db

    with (
        patch("app.main.init_db", side_effect=_init_and_seed),
        patch("app.main.ensure_seeded_if_empty", new=AsyncMock(return_value={"skipped": 1})),
        patch("app.main.close_db", side_effect=test_engine.dispose),
    ):
        with TestClient(test_app) as client:
            yield client

    db_module.engine = orig_engine
    db_module.AsyncSessionLocal = orig_session_local
    config_module.settings.GEMINI_API_KEY = orig_gemini_key


def test_multi_day_plan_zero_duplicates_island_isolation_and_fast_runtime(
    itinerary_api_client: TestClient,
) -> None:
    resp = itinerary_api_client.post(
        "/api/v1/ai/itinerary/plan",
        json={
            "num_days": 3,
            "zone_path": "hcm",
            "start_lat": 10.7769,
            "start_lng": 106.6953,
            "transport_mode": "motorbike",
            "pace": "balanced",
            "preferred_tags": ["history", "architecture", "beach_island"],
            "include_meals": True,
            "live_hazard_sync": False,
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["num_days"] == 3
    assert len(data["days"]) == 3
    assert data["summary"]["total_sites"] >= 8
    assert data["summary"]["total_meals"] >= 3
    assert data["summary"]["solver_runtime_ms"] < 500.0

    seen_sites: set[str] = set()
    seen_restaurants: set[str] = set()
    for day in data["days"]:
        for item in day["timeline"]:
            if item["item_type"] == "site":
                assert item["site_id"] not in seen_sites, "Duplicate site across days!"
                seen_sites.add(item["site_id"])
                # Hard Constraint: Côn Đảo island must NOT mix into mainland `hcm` trip
                assert item["zone_path"] != "hcm.con_dao"
            else:
                assert item["restaurant_id"] not in seen_restaurants, "Duplicate restaurant across days!"
                seen_restaurants.add(item["restaurant_id"])

    # Direct Côn Đảo island selection works cleanly
    cd_resp = itinerary_api_client.post(
        "/api/v1/ai/itinerary/plan",
        json={
            "num_days": 1,
            "zone_path": "hcm.con_dao",
            "start_lat": 8.6833,
            "start_lng": 106.6075,
            "transport_mode": "motorbike",
            "pace": "balanced",
            "live_hazard_sync": False,
        },
    )
    assert cd_resp.status_code == 200
    cd_sites = [
        it for it in cd_resp.json()["days"][0]["timeline"] if it["item_type"] == "site"
    ]
    assert len(cd_sites) >= 2
    assert all(it["zone_path"] == "hcm.con_dao" for it in cd_sites)


def test_replan_handles_two_way_weather_shift_storm_flood_traffic_and_frozen_history(
    itinerary_api_client: TestClient,
) -> None:
    # 1. Start with a 2-day sunny plan
    base_resp = itinerary_api_client.post(
        "/api/v1/ai/itinerary/plan",
        json={
            "num_days": 2,
            "zone_path": "hcm",
            "start_lat": 10.7769,
            "start_lng": 106.6953,
            "transport_mode": "motorbike",
            "pace": "balanced",
            "weather_by_day": ["clear", "clear"],
            "live_hazard_sync": False,
        },
    )
    assert base_resp.status_code == 200
    base_plan = base_resp.json()
    day1_sites = [it["site_id"] for it in base_plan["days"][0]["timeline"] if it["item_type"] == "site"]
    assert len(day1_sites) >= 2

    completed_id = day1_sites[0]
    remaining_ids = [
        it["site_id"]
        for d in base_plan["days"]
        for it in d["timeline"]
        if it["item_type"] == "site" and it["site_id"] != completed_id
    ]

    # 2. Forecast was clear, live reality turns RAINY + heavy traffic!
    rain_replan = itinerary_api_client.post(
        "/api/v1/ai/itinerary/replan",
        json={
            "itinerary_id": base_plan["itinerary_id"],
            "zone_path": "hcm",
            "num_days": 2,
            "current_day_index": 1,
            "current_time": "10:30",
            "current_lat": 10.7769,
            "current_lng": 106.6953,
            "transport_mode": "motorbike",
            "pace": "balanced",
            "completed_site_ids": [completed_id],
            "locked_site_ids": [],
            "dropped_site_ids": [],
            "planned_weather_by_day": ["clear", "clear"],
            "live_weather_by_day": ["rain", "clear"],
            "precipitation_prob": 85,
            "traffic_delay_factor": 1.9,
            "original_remaining_site_ids": remaining_ids,
            "original_indoor_ratio": 0.3,
            "live_hazard_sync": False,
        },
    )
    assert rain_replan.status_code == 200, rain_replan.text
    r_data = rain_replan.json()
    trigger_types = {t["type"] for t in r_data["triggers"]}
    assert "weather_clear_to_rain" in trigger_types
    assert "heavy_traffic" in trigger_types
    assert "flood_alert" in trigger_types
    assert r_data["should_notify_user"] is True
    # Cross-Day Weather Swap alternative generated because Day 2 is sunny!
    assert any(a["strategy_id"] == "cross_day_weather_swap" for a in r_data["alternatives"])
    # Frozen completed stop is NEVER re-scheduled
    new_site_ids = [
        it["site_id"]
        for d in r_data["recommended_plan"]["days"]
        for it in d["timeline"]
        if it["item_type"] == "site"
    ]
    assert completed_id not in new_site_ids

    # 3. Reverse shift: forecast was RAIN, reality turns SUNNY (`rain -> clear`) -> opportunity!
    sunny_replan = itinerary_api_client.post(
        "/api/v1/ai/itinerary/replan",
        json={
            "itinerary_id": base_plan["itinerary_id"],
            "zone_path": "hcm.core",
            "num_days": 1,
            "current_day_index": 1,
            "current_time": "10:00",
            "current_lat": 10.7769,
            "current_lng": 106.6953,
            "transport_mode": "motorbike",
            "pace": "balanced",
            "completed_site_ids": [completed_id],
            "planned_weather_by_day": ["rain"],
            "live_weather_by_day": ["clear"],
            "original_remaining_site_ids": remaining_ids,
            "live_hazard_sync": False,
        },
    )
    assert sunny_replan.status_code == 200
    s_data = sunny_replan.json()
    assert s_data["severity"] == "opportunity"
    assert any(t["type"] == "weather_rain_to_clear" for t in s_data["triggers"])

    # 4. Critical Storm Safety Guard: 100% indoor stops!
    storm_replan = itinerary_api_client.post(
        "/api/v1/ai/itinerary/replan",
        json={
            "itinerary_id": base_plan["itinerary_id"],
            "zone_path": "hcm",
            "num_days": 1,
            "current_day_index": 1,
            "current_time": "09:30",
            "current_lat": 10.7769,
            "current_lng": 106.6953,
            "transport_mode": "car",
            "pace": "balanced",
            "completed_site_ids": [],
            "planned_weather_by_day": ["clear"],
            "live_weather_by_day": ["storm"],
            "wind_kmh": 58.0,
            "original_remaining_site_ids": remaining_ids,
            "live_hazard_sync": False,
        },
    )
    assert storm_replan.status_code == 200
    st_data = storm_replan.json()
    assert st_data["severity"] == "critical"
    assert any(t["type"] == "storm_alert" for t in st_data["triggers"])
    storm_stops = [
        it
        for it in st_data["recommended_plan"]["days"][0]["timeline"]
        if it["item_type"] == "site"
    ]
    assert len(storm_stops) >= 1
    assert all(it["space_type"] == "indoor" for it in storm_stops)
