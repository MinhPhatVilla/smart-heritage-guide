"""Unit & API tests for Strictly Automated Real-Time Map Hazards (Open-Meteo · GDACS · TomTom · Admin)."""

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
    parse_gdacs_geojson,
    parse_tomtom_incidents,
    reset_live_hazards_cache,
)
from scripts.seed_supabase import seed_database


def test_weather_and_glofas_auto_hazards() -> None:
    dry = build_weather_auto_hazards(weather_condition="clear", rain_mm=0.0, precipitation_prob=10)
    assert dry == []

    # Moderate rain (< 10 mm/h & 3h < 25 mm) should NOT trigger false flood warnings
    light_rain = build_weather_auto_hazards(weather_condition="rain", rain_mm=8.0, rain_3h_mm=12.0, precipitation_prob=70)
    assert light_rain == []

    preview = build_weather_auto_hazards(weather_condition="clear", include_risk_preview=True)
    assert len(preview) == len(CANONICAL_FLOOD_PRONE_ZONES)
    assert all(h["source"] == "open_meteo_live" and h["severity"] == "low" for h in preview)

    glofas_flood = build_weather_auto_hazards(weather_condition="clear", river_flood_elevated=True)
    assert len(glofas_flood) == len(CANONICAL_FLOOD_PRONE_ZONES)
    assert all(h["severity"] in ("medium", "high") and "GloFAS" in h["description"] for h in glofas_flood)
    assert any(h["severity"] == "high" for h in glofas_flood)

    storm = build_weather_auto_hazards(weather_condition="storm", rain_mm=20.0, wind_kmh=55.0)
    assert any(h["hazard_type"] == "storm" and h["zone_path"] == "hcm.con_dao" for h in storm)
    assert any(h["hazard_type"] == "storm" and h["zone_path"] == "hcm.vung_tau" for h in storm)


def test_parse_gdacs_geojson_filters_southern_vietnam_events() -> None:
    sample = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [107.12, 10.35]},
                "properties": {
                    "eventid": "9001",
                    "eventtype": "TC",
                    "alertlevel": "Red",
                    "country": "Viet Nam",
                    "name": "Bão số 8 áp sát Vũng Tàu",
                    "description": "Gió mạnh cấp 10",
                },
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [139.7, 35.6]},
                "properties": {
                    "eventid": "9999",
                    "eventtype": "TC",
                    "alertlevel": "Red",
                    "country": "Japan",
                    "name": "Distant Typhoon",
                },
            },
        ],
    }
    parsed = parse_gdacs_geojson(sample)
    assert len(parsed) == 1
    assert parsed[0]["source"] == "gdacs_live"
    assert parsed[0]["hazard_type"] == "storm"
    assert parsed[0]["severity"] == "critical"
    assert parsed[0]["zone_path"] == "hcm.vung_tau"


def test_parse_tomtom_incidents_maps_jam_closure_and_flood() -> None:
    sample = {
        "incidents": [
            {
                "geometry": {"type": "LineString", "coordinates": [[106.695, 10.777], [106.700, 10.780]]},
                "properties": {
                    "id": "inc-jam-1",
                    "iconCategory": 6,
                    "magnitudeOfDelay": 3,
                    "delay": 1140,
                    "from": "Lê Duẩn",
                    "to": "Nam Kỳ Khởi Nghĩa",
                    "events": [{"description": "Kẹt xe kéo dài"}],
                },
            },
            {
                "geometry": {"type": "Point", "coordinates": [106.7155, 10.7905]},
                "properties": {
                    "id": "inc-flood-2",
                    "iconCategory": 11,
                    "magnitudeOfDelay": 4,
                    "from": "Nguyễn Hữu Cảnh",
                    "events": [{"description": "Ngập nước sâu"}],
                },
            },
            {
                "geometry": {"type": "Point", "coordinates": [106.702, 10.775]},
                "properties": {
                    "id": "inc-closed-3",
                    "iconCategory": 8,
                    "magnitudeOfDelay": 2,
                    "from": "Nguyễn Huệ",
                    "events": [{"description": "Cấm đường tổ chức lễ hội"}],
                },
            },
        ]
    }
    parsed = parse_tomtom_incidents(sample)
    assert len(parsed) == 3
    by_id = {p["id"]: p for p in parsed}
    assert by_id["tomtom-inc-jam-1"]["hazard_type"] == "heavy_traffic"
    assert by_id["tomtom-inc-jam-1"]["severity"] == "high"
    assert by_id["tomtom-inc-jam-1"]["source"] == "tomtom_live"
    assert by_id["tomtom-inc-flood-2"]["hazard_type"] == "flood"
    assert by_id["tomtom-inc-flood-2"]["severity"] == "critical"
    assert by_id["tomtom-inc-closed-3"]["hazard_type"] == "road_closure"


def test_find_hazards_on_polyline_detects_flood_intersection() -> None:
    rain = build_weather_auto_hazards(weather_condition="rain", rain_mm=10.0)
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
    tmp_dir: Path = tmp_path_factory.mktemp("hazards_realtime_backend")
    db_file = tmp_dir / "test_hazards_rt.db"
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
    reset_live_hazards_cache()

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


def test_no_user_self_reporting_and_admin_realtime_feed_flow(hazards_api_client: TestClient) -> None:
    # 1. User self-reporting endpoint MUST NOT EXIST (strictly realtime + Admin only)
    forbidden_report = hazards_api_client.post(
        "/api/v1/map/hazards/report",
        json={"hazard_type": "flood", "center_lat": 10.77, "center_lng": 106.69},
    )
    assert forbidden_report.status_code == 404

    # 2. Live sync disabled + dry weather -> 0 hazards initially
    r0 = hazards_api_client.get("/api/v1/map/hazards", params={"live_sync": False})
    assert r0.status_code == 200
    assert r0.json()["total"] == 0

    # 3. Admin official hazard pinning works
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
            "description": "Khuyến nghị tránh hướng Điện Biên Phủ.",
            "center_lat": 10.8012,
            "center_lng": 106.7115,
            "radius_meters": 500,
            "ttl_minutes": 180,
        },
    )
    assert created.status_code == 201
    adm_id = created.json()["id"]
    assert created.json()["source"] == "admin"

    # 4. Combined realtime feed merges mocked live feeds + Admin cleanly
    mock_live = (
        parse_tomtom_incidents(
            {
                "incidents": [
                    {
                        "geometry": {"type": "Point", "coordinates": [106.698, 10.778]},
                        "properties": {
                            "id": "mock-tt-1",
                            "iconCategory": 6,
                            "magnitudeOfDelay": 3,
                            "from": "Pasteur",
                        },
                    }
                ]
            }
        ),
        {"open_meteo_live": "ok", "gdacs_live": "ok (0 events)", "tomtom_live": "ok (1 incidents)"},
        "2026-12-01T14:00:00+00:00",
    )
    with patch("app.services.map_hazards_service._collect_all_live_feeds", new=AsyncMock(return_value=mock_live)):
        combined = hazards_api_client.get(
            "/api/v1/map/hazards",
            params={"zone_path": "hcm", "weather_condition": "rain", "rain_mm": 16.0},
        )
    assert combined.status_code == 200
    payload = combined.json()
    assert payload["total"] == 2 + len(CANONICAL_FLOOD_PRONE_ZONES)
    assert payload["sources_status"]["tomtom_live"] == "ok (1 incidents)"
    assert payload["geojson"]["type"] == "FeatureCollection"

    # 5. Admin deactivates hazard
    deleted = hazards_api_client.delete(
        f"/api/v1/admin/hazards/{adm_id}",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert deleted.status_code == 200
    assert deleted.json()["deactivated"] is True
