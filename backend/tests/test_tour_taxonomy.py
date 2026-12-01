"""Unit & API integration tests for Standardized Tour Taxonomy & Hierarchical Geo-Zones."""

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
from app.services.tour_taxonomy import (
    get_taxonomy_catalog,
    infer_restaurant_meal_slots,
    infer_site_tour_meta,
    parse_opening_windows,
    parse_ticket_vnd,
    resolve_geo_zone,
    zone_path_matches,
)
from scripts.seed_supabase import seed_database


def test_resolve_geo_zone_point_in_polygon_all_five_hcm_subzones() -> None:
    # 1. Trung tâm Sài Gòn (Dinh Độc Lập - Q1)
    core = resolve_geo_zone(10.7769, 106.6953, city="Quận 1 · TP.HCM", district="Quận 1")
    assert core["zone_path"] == "hcm.core"
    assert core["destination_id"] == "hcm"
    assert core["access_type"] == "mainland"

    # 2. Ngoại thành Củ Chi & Cần Giờ -> hcm.suburban
    cuchi = resolve_geo_zone(11.1425, 106.4622, city="Củ Chi · TP.HCM", district="Củ Chi")
    cangio = resolve_geo_zone(10.4114, 106.9547, city="Cần Giờ · TP.HCM", district="Cần Giờ")
    assert cuchi["zone_path"] == "hcm.suburban"
    assert cangio["zone_path"] == "hcm.suburban"

    # 3. Bình Dương (Thủ Dầu Một) -> hcm.binh_duong
    bd = resolve_geo_zone(10.9804, 106.6519, city="Thủ Dầu Một · Bình Dương", district="Thủ Dầu Một")
    assert bd["zone_path"] == "hcm.binh_duong"
    assert bd["access_type"] == "mainland"

    # 4. Bà Rịa – Vũng Tàu (Bãi Sau) -> hcm.vung_tau
    vt = resolve_geo_zone(10.3380, 107.0906, city="Vũng Tàu · TP.HCM", district="Vũng Tàu")
    assert vt["zone_path"] == "hcm.vung_tau"
    assert vt["access_type"] == "mainland"

    # 5. Côn Đảo -> hcm.con_dao (island!)
    cd = resolve_geo_zone(8.6833, 106.6075, city="Côn Đảo · TP.HCM", district="Côn Đảo")
    assert cd["zone_path"] == "hcm.con_dao"
    assert cd["access_type"] == "island"


def test_zone_path_hierarchical_prefix_matching() -> None:
    # Selecting parent `hcm` automatically includes all `hcm.*` sub-zones!
    assert zone_path_matches("hcm.core", "hcm") is True
    assert zone_path_matches("hcm.suburban", "hcm") is True
    assert zone_path_matches("hcm.binh_duong", "hcm") is True
    assert zone_path_matches("hcm.vung_tau", "hcm") is True
    assert zone_path_matches("hcm.con_dao", "hcm") is True

    # Selecting `vn` includes everything under Vietnam
    assert zone_path_matches("hcm.vung_tau", "vn") is True

    # Selecting a specific leaf only matches that leaf
    assert zone_path_matches("hcm.vung_tau", "hcm.vung_tau") is True
    assert zone_path_matches("hcm.core", "hcm.vung_tau") is False
    assert zone_path_matches("hcm.con_dao", "hcm.vung_tau") is False


def test_parse_opening_windows_and_ticket_vnd() -> None:
    preset_split, wins_split = parse_opening_windows("07:30 – 11:30 & 13:30 – 17:00")
    assert preset_split == "museum_split"
    assert wins_split == [[450, 690], [810, 1020]]

    preset_247, wins_247 = parse_opening_windows("Mở cửa tự do 24/7")
    assert preset_247 == "always_open"
    assert wins_247 == [[0, 1440]]

    vnd_free, tier_free = parse_ticket_vnd("Miễn phí tham quan")
    assert vnd_free == 0 and tier_free == "free"

    vnd_low, tier_low = parse_ticket_vnd("40.000đ")
    assert vnd_low == 40000 and tier_low == "low"

    vnd_mid, tier_mid = parse_ticket_vnd("90.000đ – 120.000đ")
    assert tier_mid == "medium" and 90000 <= vnd_mid <= 120000


def test_infer_site_tour_meta_and_restaurant_meal_slots() -> None:
    meta = infer_site_tour_meta(
        site_id="bao-tang-chung-tich-chien-tranh",
        name_vi="Bảo tàng Chứng tích Chiến tranh",
        category="museum",
        city="Quận 3 · TP.HCM",
        district="Quận 3",
        lat=10.7795,
        lng=106.6921,
        opening_hours="07:30 – 17:30",
        ticket_price="40.000đ",
    )
    assert meta["zone_path"] == "hcm.core"
    assert meta["space_type"] == "indoor"
    assert meta["budget_tier"] == "low"
    assert meta["recommended_visit_minutes"] >= 60

    cafe_slots = infer_restaurant_meal_slots(
        name="Cà Phê Vợt Cheo Leo",
        cuisine="Cà phê truyền thống",
        specialty_dishes=["Cà phê sữa đá"],
        open_hours="06:00 – 18:00",
    )
    assert "cafe" in cafe_slots

    pho_slots = infer_restaurant_meal_slots(
        name="Phở Hòa Pasteur",
        cuisine="Phở truyền thống",
        specialty_dishes=["Phở tái nạm"],
        open_hours="06:00 – 22:00",
    )
    assert "breakfast" in pho_slots and "lunch" in pho_slots and "dinner" in pho_slots


def test_taxonomy_catalog_shape() -> None:
    catalog = get_taxonomy_catalog()
    assert len(catalog["geo_zones"]) >= 7
    assert any(z["path"] == "hcm.con_dao" and z["access_type"] == "island" for z in catalog["geo_zones"])
    assert len(catalog["space_types"]) == 3
    assert len(catalog["best_time_slots"]) == 5
    assert len(catalog["experience_tags"]) >= 8
    assert len(catalog["meal_slots"]) == 4


@pytest.fixture(scope="module")
def taxonomy_api_client(tmp_path_factory: pytest.TempPathFactory):
    tmp_dir: Path = tmp_path_factory.mktemp("taxonomy_backend")
    db_file = tmp_dir / "test_taxonomy.db"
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


def test_sites_taxonomy_endpoint_and_hierarchical_zone_filtering(taxonomy_api_client: TestClient) -> None:
    tax_resp = taxonomy_api_client.get("/api/v1/sites/taxonomy")
    assert tax_resp.status_code == 200
    tax_data = tax_resp.json()
    assert len(tax_data["geo_zones"]) >= 7

    # Parent zone `hcm` returns all 97 sites across all 5 sub-zones
    all_hcm = taxonomy_api_client.get("/api/v1/sites", params={"zone_path": "hcm"})
    assert all_hcm.status_code == 200
    payload = all_hcm.json()
    assert payload["total"] == 97
    for site in payload["items"]:
        assert site["tour_meta"] is not None
        assert site["tour_meta"]["zone_path"].startswith("hcm.")
        assert "_tour_meta" not in site["translations"]

    # Leaf zone `hcm.con_dao` returns only the 4 Côn Đảo island sites
    con_dao = taxonomy_api_client.get("/api/v1/sites", params={"zone_path": "hcm.con_dao"})
    assert con_dao.status_code == 200
    cd_items = con_dao.json()["items"]
    assert len(cd_items) == 4
    assert all(it["tour_meta"]["access_type"] == "island" for it in cd_items)

    # Leaf zone `hcm.binh_duong` returns only the 8 Bình Dương sites
    bd = taxonomy_api_client.get("/api/v1/sites", params={"zone_path": "hcm.binh_duong"})
    assert bd.status_code == 200
    assert bd.json()["total"] == 8
