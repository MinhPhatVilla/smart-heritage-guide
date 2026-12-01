"""Unit & API integration tests for 3-Tier Map Hazards (Flood, Traffic, Storm, Road Closure)."""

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
from app.services.map_hazards_service import (
    CANONICAL_FLOOD_PRONE_ZONES,
    build_weather_auto_hazards,
    find_hazards_on_polyline,
)
from scripts.seed_supabase import seed_database


def test_weather_auto_hazards_hidden_when_dry_and_active_on_rain_or_storm() -> None:
    dry = build_weather_auto_hazards(weather_condition="clear", rain_mm=0.0, precipitation_prob=10)
    assert dry == []

    preview = build_weather_auto_hazards(
        weather_condition="clear",
        rain_mm=0.0,
        include_risk_preview=True,
    )
    assert len(preview) == len(CANONICAL_FLOOD_PRONE_ZONES)
    assert all(h["hazard_type"] == "flood" and h["severity"] == "low" for h in preview)

    rain = build_weather_auto_hazards(weather_condition="rain", rain_mm=8.5, precipitation_prob=85)
    assert len(rain) == len(CANONICAL_FLOOD_PRONE_ZONES)
    assert all(h["verified"] is True and h["severity"] == "medium" for h in rain)

    storm = build_weather_auto_hazards(weather_condition="storm", rain_mm=20.0, wind_kmh=55.0)
    assert any(h["hazard_type"] == "storm" and h["zone_path"] == "hcm.con_dao" for h in storm)
    assert any(h["hazard_type"] == "storm" and h["zone_path"] == "hcm.vung_tau" for h in storm)


def test_find_hazards_on_polyline_detects_flood_intersection() -> None:
    rain = build_weather_auto_hazards(weather_condition="rain", rain_mm=10.0)
    # Route passing right through Nguyen Huu Canh flood zone (10.7905, 106.7155)
    route_through_flood = [
        [10.7769, 106.6953],
        [10.7860, 106.7090],
        [10.7906, 106.7154],
        [10.7980, 106.7230],
    ]
    hits = find_hazards_on_polyline(route_through_flood, rain)
    assert any(h["id"] == "risk-flood-nguyen-huu-canh" for h in hits)


@pytest.fixture(scope="module")
def hazards_api_client(tmp_path_factory: pytest.TempPathFactory):
    tmp_dir: Path = tmp_path_factory.mktemp("hazards_backend")
    db_file = tmp_dir / "test_hazards.db"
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
            await seed_database(session=session, generate_embeddings=False, seed_demo_users=True)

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


def test_map_hazards_3_tier_end_to_end_api(hazards_api_client: TestClient) -> None:
    # 1. Dry weather -> 0 hazards initially
    r0 = hazards_api_client.get("/api/v1/map/hazards")
    assert r0.status_code == 200
    assert r0.json()["total"] == 0

    # 2. Tier-3 Community Waze-style clustering: 2 reports within 300m -> auto-verified!
    rep1 = hazards_api_client.post(
        "/api/v1/map/hazards/report",
        json={
            "hazard_type": "heavy_traffic",
            "severity": "medium",
            "center_lat": 10.7775,
            "center_lng": 106.6960,
            "description": "Kẹt xe đường Lê Duẩn",
        },
    )
    assert rep1.status_code == 201
    d1 = rep1.json()
    assert d1["verified"] is False
    assert d1["report_count"] == 1

    rep2 = hazards_api_client.post(
        "/api/v1/map/hazards/report",
        json={
            "hazard_type": "heavy_traffic",
            "severity": "high",
            "center_lat": 10.7780,
            "center_lng": 106.6965,
            "description": "Ùn ứ kéo dài",
        },
    )
    assert rep2.status_code == 201
    d2 = rep2.json()
    assert d2["id"] == d1["id"]
    assert d2["report_count"] == 2
    assert d2["verified"] is True
    assert d2["severity"] == "high"

    # 3. Tier-2 Admin official hazard pinning + RBAC check
    admin_login = hazards_api_client.post(
        "/api/v1/auth/login",
        json={"email": "admin@smartheritage.vn", "password": "AdminHeritage@2026"},
    )
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["access_token"]

    created = hazards_api_client.post(
        "/api/v1/admin/hazards",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "hazard_type": "flood",
            "severity": "critical",
            "title": "Ngập sâu ngã tư Hàng Xanh",
            "description": "Nước ngập 40cm — khuyến nghị tránh hướng Điện Biên Phủ.",
            "center_lat": 10.8012,
            "center_lng": 106.7115,
            "radius_meters": 500,
            "ttl_minutes": 180,
        },
    )
    assert created.status_code == 201
    adm_id = created.json()["id"]
    assert created.json()["verified"] is True
    assert created.json()["zone_path"] == "hcm.core"

    # 4. Combined feed returns GeoJSON + both DB hazards + Tier-1 rain risk zones when rain=true
    combined = hazards_api_client.get(
        "/api/v1/map/hazards",
        params={"zone_path": "hcm", "weather_condition": "rain", "rain_mm": 9.0},
    )
    assert combined.status_code == 200
    payload = combined.json()
    assert payload["total"] == 2 + len(CANONICAL_FLOOD_PRONE_ZONES)
    assert payload["geojson"]["type"] == "FeatureCollection"
    assert len(payload["geojson"]["features"]) == payload["total"]

    # 5. Admin deactivates hazard cleanly
    deleted = hazards_api_client.delete(
        f"/api/v1/admin/hazards/{adm_id}",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert deleted.status_code == 200
    assert deleted.json()["deactivated"] is True
