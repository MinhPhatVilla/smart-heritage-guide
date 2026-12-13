"""Integration tests for Saved User Itineraries CRUD (`/api/v1/itineraries`)."""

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
from scripts.seed_supabase import seed_database


@pytest.fixture(scope="module")
def saved_itinerary_client(tmp_path_factory: pytest.TempPathFactory):
    tmp_dir: Path = tmp_path_factory.mktemp("saved_itineraries_backend")
    db_file = tmp_dir / "test_saved_itins.db"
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


def test_saved_itineraries_crud_and_active_switching(saved_itinerary_client: TestClient) -> None:
    # Unauthenticated -> 401
    assert saved_itinerary_client.get("/api/v1/itineraries").status_code == 401

    login = saved_itinerary_client.post(
        "/api/v1/auth/login",
        json={"email": "demo@smartheritage.vn", "password": "DemoHeritage@2026"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Create #1 (active)
    c1 = saved_itinerary_client.post(
        "/api/v1/itineraries",
        headers=headers,
        json={
            "title": "Sài Gòn 2 Ngày Cuối Tuần",
            "zone_path": "hcm",
            "num_days": 2,
            "transport_mode": "motorbike",
            "pace": "balanced",
            "is_active": True,
            "plan_payload": {"summary": {"total_sites": 8}},
            "completed_site_ids": ["dinh-doc-lap"],
            "planned_weather_by_day": ["clear", "clear"],
        },
    )
    assert c1.status_code == 201, c1.text
    id1 = c1.json()["id"]
    assert c1.json()["is_active"] is True
    assert c1.json()["completed_site_ids"] == ["dinh-doc-lap"]

    # Create #2 (active) -> automatically deactivates #1
    c2 = saved_itinerary_client.post(
        "/api/v1/itineraries",
        headers=headers,
        json={
            "title": "Vũng Tàu 2 Ngày Biển Đẹp",
            "zone_path": "hcm.vung_tau",
            "num_days": 2,
            "transport_mode": "car",
            "pace": "relaxed",
            "preset_id": "preset-vungtau-weekend-2d",
            "is_active": True,
            "plan_payload": {"summary": {"total_sites": 6}},
        },
    )
    assert c2.status_code == 201
    id2 = c2.json()["id"]

    listing = saved_itinerary_client.get("/api/v1/itineraries", headers=headers)
    assert listing.status_code == 200
    items = listing.json()["items"]
    assert listing.json()["total"] == 2
    by_id = {it["id"]: it for it in items}
    assert by_id[id2]["is_active"] is True
    assert by_id[id1]["is_active"] is False

    # Patch progress & transition #1 to `completed`
    patched = saved_itinerary_client.patch(
        f"/api/v1/itineraries/{id1}",
        headers=headers,
        json={
            "status": "completed",
            "completed_site_ids": ["dinh-doc-lap", "buu-dien-trung-tam"],
            "locked_site_ids": ["bao-tang-chung-tich-chien-tranh"],
        },
    )
    assert patched.status_code == 200
    assert patched.json()["status"] == "completed"
    assert patched.json()["is_active"] is False
    assert patched.json()["completed_at"] is not None
    assert len(patched.json()["completed_site_ids"]) == 2
    assert patched.json()["locked_site_ids"] == ["bao-tang-chung-tich-chien-tranh"]

    # Delete #2
    deleted = saved_itinerary_client.delete(f"/api/v1/itineraries/{id2}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

    after = saved_itinerary_client.get("/api/v1/itineraries", headers=headers)
    assert after.json()["total"] == 1
