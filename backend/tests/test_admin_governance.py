"""Integration tests for 3-tier RBAC, token refresh, password change, media upload, soft-delete, moderation & analytics."""

from __future__ import annotations

import base64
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

TINY_PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
TINY_PNG_B64 = base64.b64encode(TINY_PNG_BYTES).decode("ascii")


@pytest.fixture(scope="module")
def gov_client(tmp_path_factory: pytest.TempPathFactory):
    tmp_dir: Path = tmp_path_factory.mktemp("gov_backend")
    db_file = tmp_dir / "test_gov.db"
    upload_dir = tmp_dir / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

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
            try:
                yield session
            finally:
                await session.close()

    async def _init_and_seed() -> None:
        import app.models.entities  # noqa: F401

        async with test_engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with test_session_factory() as session:
            await seed_database(session=session, generate_embeddings=False, seed_demo_users=True)

    orig_engine = db_module.engine
    orig_session_local = db_module.AsyncSessionLocal
    orig_upload_dir = config_module.settings.LOCAL_UPLOAD_DIR
    orig_supabase_url = config_module.settings.SUPABASE_URL
    orig_supabase_anon = config_module.settings.SUPABASE_ANON_KEY

    db_module.engine = test_engine
    db_module.AsyncSessionLocal = test_session_factory
    config_module.settings.LOCAL_UPLOAD_DIR = str(upload_dir)
    config_module.settings.SUPABASE_URL = ""
    config_module.settings.SUPABASE_ANON_KEY = ""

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
    config_module.settings.LOCAL_UPLOAD_DIR = orig_upload_dir
    config_module.settings.SUPABASE_URL = orig_supabase_url
    config_module.settings.SUPABASE_ANON_KEY = orig_supabase_anon


def _login(client: TestClient, email: str, password: str) -> dict:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_rbac_three_tiers_and_media_upload(gov_client: TestClient) -> None:
    admin_auth = _login(gov_client, "admin@smartheritage.vn", "AdminHeritage@2026")
    editor_auth = _login(gov_client, "editor@smartheritage.vn", "EditorHeritage@2026")
    user_auth = _login(gov_client, "demo@smartheritage.vn", "DemoHeritage@2026")

    assert admin_auth["profile"]["role"] == "admin"
    assert editor_auth["profile"]["role"] == "editor"
    assert user_auth["profile"]["role"] == "user"
    assert admin_auth["refresh_token"]

    # User is forbidden from editor/admin routes
    r_user_analytics = gov_client.get(
        "/api/v1/admin/analytics", headers=_auth_header(user_auth["access_token"])
    )
    assert r_user_analytics.status_code == 403

    # Editor can view analytics and upload media
    r_editor_analytics = gov_client.get(
        "/api/v1/admin/analytics", headers=_auth_header(editor_auth["access_token"])
    )
    assert r_editor_analytics.status_code == 200
    analytics = r_editor_analytics.json()
    assert analytics["users_total"] >= 3
    assert analytics["users_by_role"]["editor"] >= 1
    assert analytics["active_sites_count"] >= 50

    r_upload = gov_client.post(
        "/api/v1/admin/upload-media",
        headers=_auth_header(editor_auth["access_token"]),
        json={
            "image_base64": TINY_PNG_B64,
            "mime_type": "image/png",
            "filename": "cover.png",
            "entity_type": "site",
        },
    )
    assert r_upload.status_code == 201, r_upload.text
    upload_data = r_upload.json()
    assert upload_data["public_url"].startswith("/uploads/catalog/sites/")
    assert upload_data["provider"] == "local"

    # Invalid MIME type rejected cleanly with 400
    r_bad_mime = gov_client.post(
        "/api/v1/admin/upload-media",
        headers=_auth_header(editor_auth["access_token"]),
        json={
            "image_base64": TINY_PNG_B64,
            "mime_type": "application/pdf",
            "filename": "bad.pdf",
            "entity_type": "site",
        },
    )
    assert r_bad_mime.status_code == 400

    # Editor can create & update a site
    new_site_payload = {
        "id": "editor-test-site",
        "city": "Quận 1 · TP.HCM",
        "district": "Quận 1",
        "lat": 10.779,
        "lng": 106.698,
        "category": "monument",
        "cover_image": upload_data["public_url"],
        "translations": {
            "vi": {
                "name": "Di tích Biên tập thử nghiệm",
                "shortSummary": "Mô tả thử nghiệm",
                "historicalEra": "Thế kỷ 20",
                "openingHours": "08:00 – 17:00",
                "architecturalHighlights": ["Kiến trúc cổ"],
                "audioScript": ["Chào mừng quý khách."],
            }
        },
    }
    r_create = gov_client.post(
        "/api/v1/admin/sites",
        headers=_auth_header(editor_auth["access_token"]),
        json=new_site_payload,
    )
    assert r_create.status_code == 201, r_create.text

    # Editor CANNOT delete sites, list users, or moderate reviews
    assert (
        gov_client.delete(
            "/api/v1/admin/sites/editor-test-site",
            headers=_auth_header(editor_auth["access_token"]),
        ).status_code
        == 403
    )
    assert (
        gov_client.get(
            "/api/v1/admin/users",
            headers=_auth_header(editor_auth["access_token"]),
        ).status_code
        == 403
    )
    assert (
        gov_client.get(
            "/api/v1/admin/reviews",
            headers=_auth_header(editor_auth["access_token"]),
        ).status_code
        == 403
    )

    # Admin CAN soft-delete site -> appears in GET /sites `deleted_ids` and excluded from `items`
    r_del = gov_client.delete(
        "/api/v1/admin/sites/editor-test-site",
        headers=_auth_header(admin_auth["access_token"]),
    )
    assert r_del.status_code == 200
    assert r_del.json()["soft_deleted"] is True

    r_list = gov_client.get("/api/v1/sites")
    assert r_list.status_code == 200
    list_data = r_list.json()
    assert "editor-test-site" in list_data["deleted_ids"]
    assert all(item["id"] != "editor-test-site" for item in list_data["items"])


def test_review_moderation_and_user_role_management(gov_client: TestClient) -> None:
    admin_auth = _login(gov_client, "admin@smartheritage.vn", "AdminHeritage@2026")
    headers = _auth_header(admin_auth["access_token"])

    # List seeded reviews
    r_reviews = gov_client.get("/api/v1/admin/reviews", headers=headers)
    assert r_reviews.status_code == 200
    reviews = r_reviews.json()["items"]
    assert len(reviews) >= 1

    target_review = reviews[0]
    target_id = target_review["id"]
    target_site_id = target_review["site_id"]

    # Hide review -> excluded from public GET /sites/{site_id}/reviews
    r_hide = gov_client.patch(
        f"/api/v1/admin/reviews/{target_id}",
        headers=headers,
        json={"is_hidden": True, "verification_status": "flagged"},
    )
    assert r_hide.status_code == 200
    assert r_hide.json()["is_hidden"] is True
    assert r_hide.json()["verification_status"] == "flagged"

    r_public = gov_client.get(f"/api/v1/sites/{target_site_id}/reviews")
    assert r_public.status_code == 200
    assert all(item["id"] != target_id for item in r_public.json()["items"])

    # Restore visibility
    r_unhide = gov_client.patch(
        f"/api/v1/admin/reviews/{target_id}",
        headers=headers,
        json={"is_hidden": False, "verification_status": "verified"},
    )
    assert r_unhide.status_code == 200
    assert r_unhide.json()["is_hidden"] is False

    # User list & role protection
    r_users = gov_client.get("/api/v1/admin/users", headers=headers)
    assert r_users.status_code == 200
    users = r_users.json()["items"]
    admin_user = next(u for u in users if u["email"] == "admin@smartheritage.vn")
    demo_user = next(u for u in users if u["email"] == "demo@smartheritage.vn")

    # Cannot demote the only admin
    r_demote_last = gov_client.patch(
        f"/api/v1/admin/users/{admin_user['id']}/role",
        headers=headers,
        json={"role": "user"},
    )
    assert r_demote_last.status_code == 400

    # Promote demo -> editor -> back to user
    r_promote = gov_client.patch(
        f"/api/v1/admin/users/{demo_user['id']}/role",
        headers=headers,
        json={"role": "editor"},
    )
    assert r_promote.status_code == 200
    assert r_promote.json()["role"] == "editor"

    r_revert = gov_client.patch(
        f"/api/v1/admin/users/{demo_user['id']}/role",
        headers=headers,
        json={"role": "user"},
    )
    assert r_revert.status_code == 200
    assert r_revert.json()["role"] == "user"


def test_token_refresh_and_change_password(gov_client: TestClient) -> None:
    reg = gov_client.post(
        "/api/v1/auth/register",
        json={
            "email": "pwchange@smartheritage.vn",
            "password": "OldPassword123",
            "display_name": "Test Password User",
        },
    )
    assert reg.status_code == 201, reg.text
    reg_data = reg.json()
    assert reg_data["refresh_token"]

    # Refresh token returns new access token + profile
    r_refresh = gov_client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": reg_data["refresh_token"]},
    )
    assert r_refresh.status_code == 200, r_refresh.text
    refreshed = r_refresh.json()
    assert refreshed["access_token"]
    assert refreshed["profile"]["email"] == "pwchange@smartheritage.vn"

    # Wrong current password rejected
    r_wrong = gov_client.post(
        "/api/v1/auth/change-password",
        headers=_auth_header(refreshed["access_token"]),
        json={"current_password": "WrongPassword", "new_password": "NewPassword456"},
    )
    assert r_wrong.status_code == 400

    # Correct current password succeeds
    r_ok = gov_client.post(
        "/api/v1/auth/change-password",
        headers=_auth_header(refreshed["access_token"]),
        json={"current_password": "OldPassword123", "new_password": "NewPassword456"},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["updated"] is True

    # Login with new password works
    new_login = _login(gov_client, "pwchange@smartheritage.vn", "NewPassword456")
    assert new_login["profile"]["email"] == "pwchange@smartheritage.vn"
