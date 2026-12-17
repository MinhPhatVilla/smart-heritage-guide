"""Community Leaderboard & Achievement Badges router (`/api/v1/leaderboard/*`, `/api/v1/badges`)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import time
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user, get_optional_user
from app.models.entities import (
    HeritageSite,
    Profile,
    UserBadge,
    VisitedJourney,
)
from app.schemas.dto import (
    BadgeOut,
    GlobalLeaderboardResponse,
    LeaderboardEntryOut,
    LeaderboardPeriod,
    LeaderboardSortMetric,
    MyLeaderboardResponse,
    ProfileOut,
)
from app.services.badge_service import list_badges_for_user

router = APIRouter(tags=["Leaderboard & Badges"])

SortMetric = LeaderboardSortMetric

_LEADERBOARD_CACHE: dict[tuple[str, str, int], tuple[float, GlobalLeaderboardResponse]] = {}
_LEADERBOARD_CACHE_TTL_SECONDS = 30.0


def _compute_effort_score(walking_seconds: int, walking_meters: int, sites_count: int) -> int:
    return int(round((walking_seconds / 10.0) + (walking_meters / 20.0) + (sites_count * 100)))


def _compute_heritage_score(
    *,
    sites_count: int,
    unique_categories: int,
    badges_count: int,
    walking_meters: int,
    reviews_count: int,
) -> int:
    return int(
        (sites_count * 120)
        + (unique_categories * 80)
        + (badges_count * 100)
        + (walking_meters // 25)
        + (reviews_count * 30)
    )


def _compute_tier_title(heritage_score: int, sites_count: int) -> str:
    if heritage_score >= 1500 or sites_count >= 10:
        return "Đại Sứ Di Sản"
    if heritage_score >= 800 or sites_count >= 5:
        return "Học Giả Di Sản"
    if heritage_score >= 300 or sites_count >= 2:
        return "Nhà Thám Hiểm"
    return "Người Khởi Hành"


async def _build_ranked_entries(
    db: AsyncSession,
    sort_by: SortMetric,
    period: LeaderboardPeriod = "all",
) -> list[LeaderboardEntryOut]:
    """Build verified-only global leaderboard sorted by the requested metric & time period."""
    badge_counts_rows = (
        await db.execute(
            select(UserBadge.user_id, func.count(UserBadge.id)).group_by(UserBadge.user_id)
        )
    ).all()
    badge_counts = {str(uid): int(cnt) for uid, cnt in badge_counts_rows}

    # Count verified reviews & aggregate unique categories visited + period-scoped journeys per user
    cutoff: Optional[datetime] = None
    if period == "week":
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
    elif period == "month":
        cutoff = datetime.now(timezone.utc) - timedelta(days=30)

    journey_stmt = (
        select(
            VisitedJourney.user_id,
            VisitedJourney.site_id,
            VisitedJourney.walking_duration_seconds,
            VisitedJourney.walking_distance_meters,
            VisitedJourney.user_note,
            VisitedJourney.is_hidden,
            HeritageSite.category,
        )
        .join(HeritageSite, HeritageSite.id == VisitedJourney.site_id, isouter=True)
    )
    if cutoff is not None:
        journey_stmt = journey_stmt.where(VisitedJourney.visited_at >= cutoff)
    journey_rows = (await db.execute(journey_stmt)).all()

    user_cats: dict[str, set[str]] = {}
    review_counts: dict[str, int] = {}
    period_stats: dict[str, dict[str, object]] = {}
    for uid, sid, walk_sec, walk_m, note, is_hidden, cat in journey_rows:
        uid_s = str(uid)
        if cat:
            user_cats.setdefault(uid_s, set()).add(str(cat))
        if note and str(note).strip() and not bool(is_hidden):
            review_counts[uid_s] = review_counts.get(uid_s, 0) + 1
        st = period_stats.setdefault(
            uid_s, {"sites": set(), "seconds": 0, "meters": 0}
        )
        st["sites"].add(str(sid))  # type: ignore[union-attr]
        st["seconds"] = int(st["seconds"]) + int(walk_sec or 0)  # type: ignore[arg-type]
        st["meters"] = int(st["meters"]) + int(walk_m or 0)  # type: ignore[arg-type]

    if cutoff is not None:
        active_uids = list(period_stats.keys())
        if not active_uids:
            return []
        profiles = (
            await db.execute(
                select(Profile).where(
                    Profile.id.in_(active_uids),
                    Profile.role == "user",
                )
            )
        ).scalars().all()
    else:
        profiles = (
            await db.execute(
                select(Profile).where(
                    Profile.role == "user",
                    or_(
                        Profile.verified_sites_count > 0,
                        Profile.total_verified_walking_seconds > 0,
                        Profile.total_verified_walking_meters > 0,
                    ),
                )
            )
        ).scalars().all()

    raw_rows: list[dict[str, object]] = []
    for p in profiles:
        uid_s = str(p.id)
        if cutoff is not None:
            st = period_stats.get(uid_s, {})
            sites_cnt = len(st.get("sites", set()))  # type: ignore[arg-type]
            walk_sec = int(st.get("seconds", 0))  # type: ignore[arg-type]
            walk_m = int(st.get("meters", 0))  # type: ignore[arg-type]
        else:
            sites_cnt = int(p.verified_sites_count)
            walk_sec = int(p.total_verified_walking_seconds)
            walk_m = int(p.total_verified_walking_meters)

        uniq_cats = len(user_cats.get(uid_s, set()))
        if uniq_cats == 0 and sites_cnt > 0:
            uniq_cats = min(sites_cnt, 1)
        b_cnt = badge_counts.get(uid_s, 0)
        r_cnt = review_counts.get(uid_s, 0)
        effort = _compute_effort_score(walk_sec, walk_m, sites_cnt)
        h_score = _compute_heritage_score(
            sites_count=sites_cnt,
            unique_categories=uniq_cats,
            badges_count=b_cnt,
            walking_meters=walk_m,
            reviews_count=r_cnt,
        )
        raw_rows.append(
            {
                "profile": p,
                "sites_cnt": sites_cnt,
                "walk_sec": walk_sec,
                "walk_m": walk_m,
                "uniq_cats": uniq_cats,
                "b_cnt": b_cnt,
                "r_cnt": r_cnt,
                "effort": effort,
                "h_score": h_score,
            }
        )

    def _sort_key(row: dict[str, object]) -> tuple[int, int, int, str]:
        p = row["profile"]
        pid = str(getattr(p, "id"))
        if sort_by == "sites_count":
            return (int(row["sites_cnt"]), int(row["b_cnt"]), int(row["walk_m"]), pid)  # type: ignore[arg-type]
        if sort_by == "heritage_score":
            return (int(row["h_score"]), int(row["sites_cnt"]), int(row["walk_m"]), pid)  # type: ignore[arg-type]
        if sort_by == "walking_distance":
            return (int(row["walk_m"]), int(row["sites_cnt"]), int(row["walk_sec"]), pid)  # type: ignore[arg-type]
        return (int(row["walk_sec"]), int(row["walk_m"]), int(row["sites_cnt"]), pid)  # type: ignore[arg-type]

    raw_rows.sort(key=_sort_key, reverse=True)

    entries: list[LeaderboardEntryOut] = []
    for idx, row in enumerate(raw_rows, start=1):
        profile: Profile = row["profile"]  # type: ignore[assignment]
        sites_cnt = int(row["sites_cnt"])  # type: ignore[arg-type]
        h_score = int(row["h_score"])  # type: ignore[arg-type]
        entries.append(
            LeaderboardEntryOut(
                rank=idx,
                user_id=profile.id,
                display_name=profile.display_name,
                avatar_url=profile.avatar_url,
                total_verified_walking_seconds=int(row["walk_sec"]),  # type: ignore[arg-type]
                total_verified_walking_meters=int(row["walk_m"]),  # type: ignore[arg-type]
                verified_sites_count=sites_cnt,
                unique_categories_visited=int(row["uniq_cats"]),  # type: ignore[arg-type]
                verified_reviews_count=int(row["r_cnt"]),  # type: ignore[arg-type]
                badges_count=int(row["b_cnt"]),  # type: ignore[arg-type]
                effort_score=int(row["effort"]),  # type: ignore[arg-type]
                heritage_score=h_score,
                tier_title=_compute_tier_title(h_score, sites_cnt),
            )
        )
    return entries


@router.get(
    "/leaderboard/global",
    response_model=GlobalLeaderboardResponse,
    summary="Bảng xếp hạng Cộng đồng (4 tiêu chí + bộ lọc thời gian)",
)
async def get_global_leaderboard(
    sort_by: SortMetric = Query(
        default="sites_count",
        description="Tiêu chí xếp hạng: sites_count | heritage_score | walking_distance | walking_time",
    ),
    period: LeaderboardPeriod = Query(
        default="all",
        description="Khoảng thời gian: all | month | week",
    ),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> GlobalLeaderboardResponse:
    """Return global community leaderboard strictly aggregated from verified journeys."""
    cache_key = (str(sort_by), str(period), int(limit))
    now_mono = time.monotonic()
    if settings.is_postgres and cache_key in _LEADERBOARD_CACHE:
        exp, cached_resp = _LEADERBOARD_CACHE[cache_key]
        if now_mono < exp:
            return cached_resp

    entries = await _build_ranked_entries(db, sort_by, period)
    resp = GlobalLeaderboardResponse(
        sort_by=sort_by,
        period=period,
        total_users=len(entries),
        entries=entries[:limit],
    )
    if settings.is_postgres:
        _LEADERBOARD_CACHE[cache_key] = (now_mono + _LEADERBOARD_CACHE_TTL_SECONDS, resp)
    return resp


@router.get(
    "/leaderboard/me",
    response_model=MyLeaderboardResponse,
    summary="Xếp hạng cá nhân & danh sách Huy hiệu đã mở khóa / sắp đạt",
)
async def get_my_leaderboard(
    sort_by: SortMetric = Query(default="sites_count"),
    period: LeaderboardPeriod = Query(default="all"),
    current_user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MyLeaderboardResponse:
    """Return the current user's global rank and unlocked vs upcoming badges."""
    entries = await _build_ranked_entries(db, sort_by, period)
    my_rank: Optional[int] = None
    for entry in entries:
        if entry.user_id == current_user.id:
            my_rank = entry.rank
            break

    all_badges = await list_badges_for_user(db, current_user.id)
    unlocked_badges = [b for b in all_badges if b.unlocked]
    upcoming_badges = sorted(
        [b for b in all_badges if not b.unlocked],
        key=lambda b: b.progress_percent,
        reverse=True,
    )

    return MyLeaderboardResponse(
        profile=ProfileOut.model_validate(current_user),
        rank=my_rank,
        total_users=len(entries),
        unlocked_badges=unlocked_badges,
        upcoming_badges=upcoming_badges,
    )


@router.get(
    "/badges",
    response_model=list[BadgeOut],
    summary="Danh mục toàn bộ 6 huy hiệu thành tựu của hệ thống",
)
async def list_badges(
    current_user: Optional[Profile] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[BadgeOut]:
    """Return all achievement badge definitions (with progress if authenticated)."""
    return await list_badges_for_user(db, current_user.id if current_user else None)
