"""Admin & Editor CRUD, Media Upload, Moderation, User Roles & Analytics router."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete as sa_delete
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import require_admin, require_editor_or_admin
from app.models.entities import (
    HeritageKnowledgeChunk,
    HeritageSite,
    Profile,
    Restaurant,
    VisitedJourney,
)
from app.routers.sites import _serialize_restaurant, _serialize_site, invalidate_sites_cache
from app.schemas.dto import (
    AdminAnalyticsResponse,
    AdminMediaUploadRequest,
    AdminMediaUploadResponse,
    AdminReviewItemOut,
    AdminReviewListResponse,
    AdminReviewUpdateRequest,
    AdminTopSiteStat,
    AdminTranslateSiteRequest,
    AdminTranslateSiteResponse,
    AdminUserListResponse,
    AdminUserOut,
    AdminUserRoleUpdateRequest,
    HeritageSiteCreateRequest,
    HeritageSiteOut,
    HeritageSiteUpdateRequest,
    RestaurantCreateRequest,
    RestaurantOut,
    RestaurantUpdateRequest,
    SiteReviewPhotoOut,
)
from app.services.rag_service import reindex_site_chunks
from app.services.storage_service import decode_base64_image, upload_admin_media
from app.services.translation_service import translate_site_content

router = APIRouter(
    prefix="/admin",
    tags=["Admin CRUD"],
)


def _site_vi_name(site: Optional[HeritageSite], fallback_id: str) -> str:
    if site is None:
        return fallback_id
    translations = site.translations or {}
    for code in ("vi", "en", "fr", "zh", "ja"):
        loc = translations.get(code)
        if isinstance(loc, dict) and loc.get("name"):
            return str(loc["name"])
    return site.id


async def _recalculate_site_rating(db: AsyncSession, site_id: str) -> None:
    """Recompute HeritageSite rating & review_count from visible non-hidden reviews."""
    site = await db.get(HeritageSite, site_id)
    if site is None:
        return
    visible_ratings = list(
        (
            await db.execute(
                select(VisitedJourney.user_rating).where(
                    VisitedJourney.site_id == site_id,
                    VisitedJourney.is_hidden.is_(False),
                )
            )
        )
        .scalars()
        .all()
    )
    if visible_ratings:
        avg = sum(max(1, min(5, int(r or 5))) for r in visible_ratings) / len(visible_ratings)
        site.rating = round(avg, 1)
        site.review_count = len(visible_ratings)
    else:
        site.review_count = 0
    site.updated_at = datetime.now(timezone.utc)
    db.add(site)


async def _reindex_site_knowledge_chunks(db: AsyncSession, site_id: str) -> int:
    """Rebuild multilingual RAG knowledge chunks for a site and its nearby restaurants."""
    stmt = (
        select(HeritageSite)
        .options(selectinload(HeritageSite.restaurants))
        .where(HeritageSite.id == site_id, HeritageSite.is_deleted.is_(False))
    )
    site = (await db.execute(stmt)).scalar_one_or_none()
    if site is None:
        return 0
    return await reindex_site_chunks(db, site, list(site.restaurants or []))


# ---------------------------------------------------------------------------
# Admin / Editor Heritage Sites CRUD (Editor: Create/Update; Admin: Full incl. Delete)
# ---------------------------------------------------------------------------
@router.post(
    "/sites",
    response_model=HeritageSiteOut,
    status_code=status.HTTP_201_CREATED,
    summary="[Admin/Editor] Thêm mới di tích lịch sử & tự động lập chỉ mục tri thức RAG",
)
async def create_site(
    payload: HeritageSiteCreateRequest,
    _actor: Profile = Depends(require_editor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> HeritageSiteOut:
    """Create (or restore if previously soft-deleted) a heritage site and index RAG chunks."""
    site_id = payload.id.strip()
    existing = await db.get(HeritageSite, site_id)
    if existing is not None and not existing.is_deleted:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Di tích với mã '{site_id}' đã tồn tại.",
        )

    if existing is not None and existing.is_deleted:
        site = existing
        site.is_deleted = False
    else:
        site = HeritageSite(id=site_id)

    site.city = payload.city.strip()
    site.district = payload.district.strip() if payload.district else None
    site.lat = payload.lat
    site.lng = payload.lng
    site.category = payload.category
    site.unesco_recognized = payload.unesco_recognized
    site.national_special_monument = payload.national_special_monument
    site.rating = payload.rating
    site.review_count = payload.review_count
    site.ticket_price = payload.ticket_price
    site.address = payload.address
    site.cover_image = payload.cover_image
    site.recommended_visit_minutes = payload.recommended_visit_minutes
    site.translations = dict(payload.translations or {})
    site.media_gallery = list(payload.media_gallery or [])
    site.updated_at = datetime.now(timezone.utc)

    db.add(site)
    await db.flush()
    await _reindex_site_knowledge_chunks(db, site.id)
    await db.commit()
    invalidate_sites_cache()

    refreshed = (
        await db.execute(
            select(HeritageSite)
            .options(selectinload(HeritageSite.restaurants))
            .where(HeritageSite.id == site.id)
        )
    ).scalar_one()
    return _serialize_site(refreshed)


@router.put(
    "/sites/{site_id}",
    response_model=HeritageSiteOut,
    summary="[Admin/Editor] Cập nhật thông tin di tích & tự động re-index tri thức RAG",
)
async def update_site(
    site_id: str,
    payload: HeritageSiteUpdateRequest,
    _actor: Profile = Depends(require_editor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> HeritageSiteOut:
    """Update an existing heritage site and automatically rebuild its RAG knowledge chunks."""
    stmt = (
        select(HeritageSite)
        .options(selectinload(HeritageSite.restaurants))
        .where(HeritageSite.id == site_id, HeritageSite.is_deleted.is_(False))
    )
    site = (await db.execute(stmt)).scalar_one_or_none()
    if site is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy di tích với mã '{site_id}'.",
        )

    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(site, field, value)
    site.updated_at = datetime.now(timezone.utc)

    db.add(site)
    await db.flush()
    await _reindex_site_knowledge_chunks(db, site.id)
    await db.commit()
    invalidate_sites_cache()

    refreshed = (
        await db.execute(
            select(HeritageSite)
            .options(selectinload(HeritageSite.restaurants))
            .where(HeritageSite.id == site.id)
        )
    ).scalar_one()
    return _serialize_site(refreshed)


@router.delete(
    "/sites/{site_id}",
    summary="[Admin] Xóa mềm di tích lịch sử (đồng bộ xóa đa thiết bị & xóa RAG chunks)",
)
async def delete_site(
    site_id: str,
    _admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Soft-delete a heritage site (propagated via `deleted_ids` in GET /sites) and purge RAG chunks."""
    site = await db.get(HeritageSite, site_id)
    if site is None or site.is_deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy di tích với mã '{site_id}'.",
        )
    site.is_deleted = True
    site.updated_at = datetime.now(timezone.utc)
    db.add(site)
    await db.execute(
        sa_delete(HeritageKnowledgeChunk).where(HeritageKnowledgeChunk.site_id == site_id)
    )
    await db.commit()
    invalidate_sites_cache()
    return {"deleted": True, "soft_deleted": True, "site_id": site_id}


# ---------------------------------------------------------------------------
# Admin / Editor Media Upload (Device Gallery / Camera -> Supabase Storage or Local `/uploads`)
# ---------------------------------------------------------------------------
@router.post(
    "/upload-media",
    response_model=AdminMediaUploadResponse,
    status_code=status.HTTP_201_CREATED,
    summary="[Admin/Editor] Tải ảnh trực tiếp từ thiết bị lên Storage cho Di tích / Quán ăn",
)
async def upload_media(
    payload: AdminMediaUploadRequest,
    _actor: Profile = Depends(require_editor_or_admin),
) -> AdminMediaUploadResponse:
    """Decode and store a base64 image (JPG/PNG/WebP <= 5MB) and return its public URL."""
    try:
        raw_bytes, detected_mime = decode_base64_image(
            payload.image_base64, fallback_mime=payload.mime_type or "image/jpeg"
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Dữ liệu ảnh base64 không hợp lệ: {exc}",
        ) from exc

    folder = f"catalog/{payload.entity_type}s"
    try:
        stored = await upload_admin_media(
            content=raw_bytes,
            mime_type=detected_mime,
            filename=payload.filename,
            folder=folder,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return AdminMediaUploadResponse(
        public_url=stored.public_url,
        storage_path=stored.storage_path,
        provider=stored.provider,  # type: ignore[arg-type]
        size_bytes=stored.size_bytes,
        mime_type=stored.mime_type,
    )


# ---------------------------------------------------------------------------
# Admin / Editor AI 5-Language Content Translation Helper
# ---------------------------------------------------------------------------
@router.post(
    "/translate-site",
    response_model=AdminTranslateSiteResponse,
    summary="[Admin/Editor] AI tự động dịch nội dung di tích sang đủ 5 ngôn ngữ (VI/EN/FR/ZH/JA)",
)
async def translate_site(
    payload: AdminTranslateSiteRequest,
    _actor: Profile = Depends(require_editor_or_admin),
) -> AdminTranslateSiteResponse:
    """Translate site texts (name, summary, era, hours, highlights, audio script) across VI/EN/FR/ZH/JA."""
    return await translate_site_content(payload)


# ---------------------------------------------------------------------------
# Admin / Editor Restaurants CRUD
# ---------------------------------------------------------------------------
@router.post(
    "/restaurants",
    response_model=RestaurantOut,
    status_code=status.HTTP_201_CREATED,
    summary="[Admin/Editor] Thêm mới quán ăn gần di tích & cập nhật RAG chunks",
)
async def create_restaurant(
    payload: RestaurantCreateRequest,
    _actor: Profile = Depends(require_editor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> RestaurantOut:
    """Create a nearby restaurant linked to an existing heritage site."""
    site = await db.get(HeritageSite, payload.site_id)
    if site is None or site.is_deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy di tích cha '{payload.site_id}'.",
        )

    rest_id = (payload.id or f"res-{uuid.uuid4().hex[:10]}").strip()
    if await db.get(Restaurant, rest_id) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Quán ăn với mã '{rest_id}' đã tồn tại.",
        )

    restaurant = Restaurant(
        id=rest_id,
        site_id=payload.site_id,
        name=payload.name.strip(),
        cuisine=payload.cuisine,
        specialty_dishes=list(payload.specialty_dishes or []),
        rating=payload.rating,
        review_count=payload.review_count,
        price_range=payload.price_range,
        lat=payload.lat,
        lng=payload.lng,
        address=payload.address,
        open_hours=payload.open_hours,
        meal_slots=list(payload.meal_slots or ["lunch", "dinner"]),
        image_url=payload.image_url,
    )
    db.add(restaurant)
    await db.flush()
    await _reindex_site_knowledge_chunks(db, payload.site_id)
    await db.commit()
    invalidate_sites_cache()
    await db.refresh(restaurant)
    return _serialize_restaurant(restaurant, site.lat, site.lng)


@router.put(
    "/restaurants/{restaurant_id}",
    response_model=RestaurantOut,
    summary="[Admin/Editor] Cập nhật thông tin quán ăn & cập nhật RAG chunks",
)
async def update_restaurant(
    restaurant_id: str,
    payload: RestaurantUpdateRequest,
    _actor: Profile = Depends(require_editor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> RestaurantOut:
    """Update an existing nearby restaurant and refresh its site's RAG chunks."""
    restaurant = await db.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy quán ăn với mã '{restaurant_id}'.",
        )

    old_site_id = restaurant.site_id
    update_data = payload.model_dump(exclude_unset=True)
    if "site_id" in update_data and update_data["site_id"] is not None:
        target_site = await db.get(HeritageSite, update_data["site_id"])
        if target_site is None or target_site.is_deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Không tìm thấy di tích cha '{update_data['site_id']}'.",
            )

    for field, value in update_data.items():
        setattr(restaurant, field, value)

    db.add(restaurant)
    await db.flush()
    await _reindex_site_knowledge_chunks(db, restaurant.site_id)
    if old_site_id != restaurant.site_id:
        await _reindex_site_knowledge_chunks(db, old_site_id)
    await db.commit()
    invalidate_sites_cache()
    await db.refresh(restaurant)

    parent_site = await db.get(HeritageSite, restaurant.site_id)
    ref_lat = parent_site.lat if parent_site else None
    ref_lng = parent_site.lng if parent_site else None
    return _serialize_restaurant(restaurant, ref_lat, ref_lng)


@router.delete(
    "/restaurants/{restaurant_id}",
    summary="[Admin] Xóa quán ăn khỏi di tích & cập nhật RAG chunks",
)
async def delete_restaurant(
    restaurant_id: str,
    _admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Delete a restaurant and refresh its parent site's RAG chunks."""
    restaurant = await db.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy quán ăn với mã '{restaurant_id}'.",
        )
    site_id = restaurant.site_id
    await db.delete(restaurant)
    await db.flush()
    await _reindex_site_knowledge_chunks(db, site_id)
    await db.commit()
    invalidate_sites_cache()
    return {"deleted": True, "restaurant_id": restaurant_id}


# ---------------------------------------------------------------------------
# Admin / Editor Live Operational Analytics
# ---------------------------------------------------------------------------
@router.get(
    "/analytics",
    response_model=AdminAnalyticsResponse,
    summary="[Admin/Editor] Thống kê vận hành trực tiếp (tài khoản, check-in, đánh giá, top di tích)",
)
async def get_admin_analytics(
    _actor: Profile = Depends(require_editor_or_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminAnalyticsResponse:
    """Aggregate real operational metrics from profiles, sites, restaurants, and journeys."""
    profiles = list((await db.execute(select(Profile))).scalars().all())
    users_by_role: dict[str, int] = {"admin": 0, "editor": 0, "user": 0}
    for p in profiles:
        role_key = p.role if p.role in users_by_role else "user"
        users_by_role[role_key] += 1

    all_sites = list((await db.execute(select(HeritageSite))).scalars().all())
    active_sites = [s for s in all_sites if not s.is_deleted]
    deleted_sites_count = len(all_sites) - len(active_sites)
    site_by_id = {s.id: s for s in active_sites}

    restaurants_count = int(
        (await db.execute(select(func.count(Restaurant.id)))).scalar() or 0
    )

    journeys = list((await db.execute(select(VisitedJourney))).scalars().all())
    verified_count = 0
    pending_count = 0
    flagged_count = 0
    hidden_count = 0
    checkins_per_site: dict[str, int] = {}
    visible_ratings: list[int] = []

    for j in journeys:
        if j.is_hidden:
            hidden_count += 1
        else:
            visible_ratings.append(max(1, min(5, int(j.user_rating or 5))))
        st = (j.verification_status or "verified").lower()
        if st == "verified":
            verified_count += 1
        elif st == "flagged":
            flagged_count += 1
        else:
            pending_count += 1
        checkins_per_site[j.site_id] = checkins_per_site.get(j.site_id, 0) + 1

    if visible_ratings:
        average_rating = round(sum(visible_ratings) / len(visible_ratings), 2)
    elif active_sites:
        average_rating = round(
            sum(float(s.rating or 4.5) for s in active_sites) / len(active_sites), 2
        )
    else:
        average_rating = 0.0

    ranked_sites = sorted(
        active_sites,
        key=lambda s: (
            -checkins_per_site.get(s.id, 0),
            -int(s.review_count or 0),
            -float(s.rating or 0.0),
        ),
    )[:5]

    top_sites = [
        AdminTopSiteStat(
            site_id=s.id,
            site_name=_site_vi_name(s, s.id),
            city=s.city,
            rating=float(s.rating or 0.0),
            review_count=int(s.review_count or 0),
            checkins_count=checkins_per_site.get(s.id, 0),
        )
        for s in ranked_sites
        if s.id in site_by_id
    ]

    return AdminAnalyticsResponse(
        users_total=len(profiles),
        users_by_role=users_by_role,
        active_sites_count=len(active_sites),
        deleted_sites_count=deleted_sites_count,
        restaurants_count=restaurants_count,
        journeys_total=len(journeys),
        verified_count=verified_count,
        pending_count=pending_count,
        flagged_count=flagged_count,
        hidden_reviews_count=hidden_count,
        average_rating=average_rating,
        top_sites=top_sites,
    )


# ---------------------------------------------------------------------------
# Admin Review & Check-In Moderation (`require_admin` only)
# ---------------------------------------------------------------------------
def _serialize_admin_review(journey: VisitedJourney) -> AdminReviewItemOut:
    author = journey.user
    site = journey.site
    sorted_photos = sorted(
        list(journey.photos or []),
        key=lambda p: p.taken_at,
        reverse=True,
    )
    photos = [
        SiteReviewPhotoOut(
            id=p.id,
            public_url=p.public_url,
            caption=p.caption or "",
            taken_at=p.taken_at,
        )
        for p in sorted_photos
        if p.public_url
    ]
    return AdminReviewItemOut(
        id=journey.id,
        site_id=journey.site_id,
        site_name=_site_vi_name(site, journey.site_id),
        user_id=journey.user_id,
        author_name=(
            author.display_name
            if author is not None and author.display_name
            else "Khách Du Lịch"
        ),
        author_email=author.email if author is not None else None,
        rating=max(1, min(5, int(journey.user_rating or 5))),
        comment=(journey.user_note or "").strip(),
        visited_at=journey.visited_at,
        verification_status=str(journey.verification_status or "verified"),
        verification_score=float(journey.verification_score or 0.0),
        is_hidden=bool(journey.is_hidden),
        photos=photos,
    )


@router.get(
    "/reviews",
    response_model=AdminReviewListResponse,
    summary="[Admin] Danh sách đánh giá & check-in để kiểm duyệt",
)
async def list_admin_reviews(
    status_filter: str = Query(
        default="all",
        alias="status",
        description="all | verified | pending | flagged | hidden",
    ),
    q: Optional[str] = Query(default=None, description="Tìm theo tên di tích, người dùng hoặc nội dung"),
    _admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminReviewListResponse:
    """List visitor reviews/check-ins with moderation status and keyword filter."""
    stmt = (
        select(VisitedJourney)
        .options(
            selectinload(VisitedJourney.user),
            selectinload(VisitedJourney.site),
            selectinload(VisitedJourney.photos),
        )
        .order_by(VisitedJourney.visited_at.desc())
        .limit(200)
    )
    rows = list((await db.execute(stmt)).scalars().all())
    items = [_serialize_admin_review(j) for j in rows]

    st = (status_filter or "all").strip().lower()
    if st == "hidden":
        items = [x for x in items if x.is_hidden]
    elif st == "pending":
        items = [x for x in items if x.verification_status in ("pending", "simulated")]
    elif st in ("verified", "flagged"):
        items = [x for x in items if x.verification_status == st]

    if q and q.strip():
        needle = q.strip().lower()
        items = [
            x
            for x in items
            if needle in x.site_name.lower()
            or needle in x.author_name.lower()
            or needle in (x.author_email or "").lower()
            or needle in x.comment.lower()
        ]

    return AdminReviewListResponse(total=len(items), items=items)


@router.patch(
    "/reviews/{journey_id}",
    response_model=AdminReviewItemOut,
    summary="[Admin] Duyệt, gắn cờ hoặc ẩn/hiện bài đánh giá & tự động tính lại sao di tích",
)
async def update_admin_review(
    journey_id: str,
    payload: AdminReviewUpdateRequest,
    _admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminReviewItemOut:
    """Update moderation status or visibility of a visitor review and recalculate site rating."""
    stmt = (
        select(VisitedJourney)
        .options(
            selectinload(VisitedJourney.user),
            selectinload(VisitedJourney.site),
            selectinload(VisitedJourney.photos),
        )
        .where(VisitedJourney.id == journey_id)
    )
    journey = (await db.execute(stmt)).scalar_one_or_none()
    if journey is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy đánh giá '{journey_id}'.",
        )

    if payload.verification_status is not None:
        journey.verification_status = payload.verification_status
    if payload.is_hidden is not None:
        journey.is_hidden = payload.is_hidden

    db.add(journey)
    await db.flush()
    await _recalculate_site_rating(db, journey.site_id)
    await db.commit()

    refreshed = (await db.execute(stmt)).scalar_one()
    return _serialize_admin_review(refreshed)


@router.delete(
    "/reviews/{journey_id}",
    summary="[Admin] Xóa bài đánh giá spam & tính lại sao di tích",
)
async def delete_admin_review(
    journey_id: str,
    _admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Delete a spam review/journey and recalculate the parent site's rating."""
    journey = await db.get(VisitedJourney, journey_id)
    if journey is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy đánh giá '{journey_id}'.",
        )
    site_id = journey.site_id
    await db.delete(journey)
    await db.flush()
    await _recalculate_site_rating(db, site_id)
    await db.commit()
    return {"deleted": True, "journey_id": journey_id}


# ---------------------------------------------------------------------------
# Admin User Account & Role Management (`require_admin` only)
# ---------------------------------------------------------------------------
@router.get(
    "/users",
    response_model=AdminUserListResponse,
    summary="[Admin] Danh sách tài khoản & vai trò (user / editor / admin)",
)
async def list_admin_users(
    role: str = Query(default="all", description="all | user | editor | admin"),
    q: Optional[str] = Query(default=None, description="Tìm theo tên hiển thị hoặc email"),
    _admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminUserListResponse:
    """List user profiles with journey counts, filtered by role and search query."""
    profiles = list(
        (await db.execute(select(Profile).order_by(Profile.created_at.desc())))
        .scalars()
        .all()
    )
    journey_counts_rows = (
        await db.execute(
            select(VisitedJourney.user_id, func.count(VisitedJourney.id)).group_by(
                VisitedJourney.user_id
            )
        )
    ).all()
    journey_counts = {str(uid): int(cnt) for uid, cnt in journey_counts_rows}

    role_filter = (role or "all").strip().lower()
    needle = (q or "").strip().lower()

    items: list[AdminUserOut] = []
    for p in profiles:
        if role_filter != "all" and p.role != role_filter:
            continue
        if needle and (
            needle not in (p.display_name or "").lower()
            and needle not in (p.email or "").lower()
        ):
            continue
        items.append(
            AdminUserOut(
                id=p.id,
                email=p.email,
                display_name=p.display_name,
                avatar_url=p.avatar_url,
                role=p.role,
                preferred_language=p.preferred_language,
                verified_sites_count=int(p.verified_sites_count or 0),
                total_verified_walking_meters=int(p.total_verified_walking_meters or 0),
                journeys_count=journey_counts.get(p.id, 0),
                created_at=p.created_at,
            )
        )

    return AdminUserListResponse(total=len(items), items=items)


@router.patch(
    "/users/{user_id}/role",
    response_model=AdminUserOut,
    summary="[Admin] Cập nhật vai trò tài khoản (user / editor / admin)",
)
async def update_user_role(
    user_id: str,
    payload: AdminUserRoleUpdateRequest,
    admin: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminUserOut:
    """Promote or demote a user role while preventing demotion of the last remaining admin."""
    target = await db.get(Profile, user_id)
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy tài khoản '{user_id}'.",
        )

    if target.role == "admin" and payload.role != "admin":
        admin_count = int(
            (
                await db.execute(
                    select(func.count(Profile.id)).where(Profile.role == "admin")
                )
            ).scalar()
            or 0
        )
        if admin_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Không thể hạ quyền Quản trị viên duy nhất còn lại trong hệ thống.",
            )
        if target.id == admin.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bạn không thể tự hạ quyền tài khoản Quản trị viên đang đăng nhập.",
            )

    target.role = payload.role
    db.add(target)
    await db.commit()
    await db.refresh(target)

    journeys_count = int(
        (
            await db.execute(
                select(func.count(VisitedJourney.id)).where(
                    VisitedJourney.user_id == target.id
                )
            )
        ).scalar()
        or 0
    )
    return AdminUserOut(
        id=target.id,
        email=target.email,
        display_name=target.display_name,
        avatar_url=target.avatar_url,
        role=target.role,
        preferred_language=target.preferred_language,
        verified_sites_count=int(target.verified_sites_count or 0),
        total_verified_walking_meters=int(target.total_verified_walking_meters or 0),
        journeys_count=journeys_count,
        created_at=target.created_at,
    )
