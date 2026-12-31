"""Explainable Context-Aware Recommendation Engine & 2-Opt Smart Walking Tour Planner.

Pillar 1 of Smart Heritage Guide:
1. Multi-criteria explainable scoring:
     S(i) = 0.30*S_dist + 0.25*S_novelty + 0.20*S_category + 0.15*S_rating + 0.10*S_status
   producing ranked heritage sites, nearby restaurants, and localized human-readable `reasons[]`
   in `vi | en | fr | zh | ja`.
2. Time-constrained Smart Walking Tour Planner (`plan_walking_tour`):
   - Value-density greedy selection respecting `available_minutes`
   - Nearest-Neighbor initialization + 2-Opt Local Search minimizing walking distance
   - Automatic meal-stop insertion for Breakfast (06:00-10:00), Lunch (11:00-14:00),
     and Dinner (17:30-21:00) using highest-rated matching `meal_slots` restaurant nearby.
"""

from __future__ import annotations

import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional, Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.entities import HeritageSite, Profile, Restaurant, VisitedJourney
from app.schemas.dto import (
    RecommendationRequest,
    RecommendationResponse,
    RecommendedSiteItem,
    RestaurantOut,
    ScoreBreakdown,
    SupportedLanguage,
    TourPlanRequest,
    TourPlanResponse,
    TourStopItem,
    TravelMode,
    VenueType,
    WeatherContextDTO,
    WeatherSeverity,
)
from app.services.geo_service import (
    MAX_LEG_DISTANCE_M,
    MAX_TRAVEL_TIME_RATIO,
    estimate_travel_minutes,
    estimate_walking_minutes,
    filter_and_sort_by_distance,
    haversine_meters,
    query_site_distances_postgis,
)

# 6-Factor Explainable Scoring weights (each regime sums to 1.00)
# Normal weather regime:
WEIGHT_DISTANCE = 0.24
WEIGHT_NOVELTY = 0.22
WEIGHT_SIMILARITY = 0.22
WEIGHT_CATEGORY = WEIGHT_SIMILARITY  # backward-compatible alias
WEIGHT_RATING = 0.14
WEIGHT_STATUS = 0.08
WEIGHT_WEATHER = 0.10

# Rain / Storm regime (indoor_preferred = True):
RAIN_WEIGHT_DISTANCE = 0.18
RAIN_WEIGHT_NOVELTY = 0.18
RAIN_WEIGHT_SIMILARITY = 0.18
RAIN_WEIGHT_RATING = 0.12
RAIN_WEIGHT_STATUS = 0.06
RAIN_WEIGHT_WEATHER = 0.28

_INDOOR_KEYWORDS = (
    "bảo tàng",
    "museum",
    "nhà hát",
    "opera",
    "bưu điện",
    "post office",
    "thư viện",
    "library",
    "triển lãm",
    "gallery",
    "phòng trưng bày",
    "biệt động",
    "nhà lưu niệm",
)
_OUTDOOR_KEYWORDS = (
    "công viên",
    "park",
    "tượng đài",
    "bến cảng",
    "bến bạch đằng",
    "phố đi bộ",
    "rừng",
    "sinh quyển",
    "bãi biển",
    "bãi đầm",
    "địa đạo",
    "vườn quốc gia",
    "cầu",
    "quảng trường",
    "chợ nổi",
)


def classify_site_venue_type(site: Any) -> VenueType:
    """Classify a heritage site as indoor, mixed, or outdoor consistently.

    Unified Single Source of Truth with `tour_taxonomy.extract_tour_meta_from_site`
    so the Recommendation Service and Multi-Day Itinerary Planner always agree:
    `indoor -> indoor`, `semi_indoor -> mixed`, `outdoor -> outdoor`.
    """
    explicit = getattr(site, "venue_type", None)
    if explicit in ("indoor", "outdoor", "mixed"):
        return explicit

    try:
        from app.services.tour_taxonomy import extract_tour_meta_from_site

        space_type = str(extract_tour_meta_from_site(site).get("space_type") or "")
        if space_type == "indoor":
            return "indoor"
        if space_type == "semi_indoor":
            return "mixed"
        if space_type == "outdoor":
            return "outdoor"
    except Exception:
        pass

    category = str(getattr(site, "category", "")).lower()
    name_vi = str(get_localized_site_field(site, "vi", "name", "")).lower()
    name_en = str(get_localized_site_field(site, "en", "name", "")).lower()
    text = f"{name_vi} {name_en}"

    if category == "museum" or any(kw in text for kw in _INDOOR_KEYWORDS):
        return "indoor"
    if category == "ancient_town" or any(kw in text for kw in _OUTDOOR_KEYWORDS):
        return "outdoor"
    if category in ("imperial", "temple"):
        return "mixed"
    return "outdoor" if category == "monument" else "mixed"


def _resolve_weather_severity(weather_context: Optional[WeatherContextDTO]) -> WeatherSeverity:
    if weather_context is None:
        return "normal"
    if weather_context.severity in ("normal", "rain_caution", "severe_storm"):
        return weather_context.severity
    cond = (weather_context.condition_kind or "").lower()
    rain_prob = max(
        float(weather_context.rain_probability_percent or 0.0),
        float(weather_context.next_3h_rain_max_percent or 0.0),
    )
    precip = float(weather_context.precipitation_mm or 0.0)
    wind = float(weather_context.wind_speed_kmh or 0.0)
    if cond == "storm" or precip >= 25.0 or wind >= 45.0 or (rain_prob >= 85.0 and precip >= 15.0):
        return "severe_storm"
    if cond == "rain" or weather_context.indoor_preferred or rain_prob >= 55.0 or precip >= 3.0:
        return "rain_caution"
    return "normal"


def _compute_weather_score(
    venue_type: VenueType,
    weather_context: Optional[WeatherContextDTO],
) -> tuple[float, WeatherSeverity, bool]:
    severity = _resolve_weather_severity(weather_context)
    if weather_context is None:
        return (0.90, "normal", False)

    indoor_mode = bool(weather_context.indoor_preferred) or severity in ("rain_caution", "severe_storm")
    if indoor_mode:
        if venue_type == "indoor":
            return (1.0, severity, True)
        if venue_type == "mixed":
            return (0.55, severity, True)
        return (0.08, severity, True)

    apparent_c = float(weather_context.apparent_temperature_c or weather_context.temperature_c or 30.0)
    uv = float(weather_context.uv_index or 0.0)
    if apparent_c >= 36.0 or uv >= 8.0:
        if venue_type == "indoor":
            return (0.95, severity, False)
        if venue_type == "mixed":
            return (0.70, severity, False)
        return (0.40, severity, False)

    if venue_type == "outdoor":
        return (0.95, severity, False)
    if venue_type == "mixed":
        return (0.90, severity, False)
    return (0.85, severity, False)


def _tokenize_text(text: str) -> set[str]:
    cleaned = re.sub(r"[^\w\s]", " ", (text or "").lower())
    return {tok for tok in cleaned.split() if len(tok) >= 3}


def _build_user_interest_profile(
    sites: Sequence[Any],
    visited_site_ids: set[str],
    language: SupportedLanguage,
) -> dict[str, Any]:
    """Build a journey-based interest vector from visited heritage sites."""
    cat_counts: dict[str, int] = {}
    era_tokens: set[str] = set()
    districts: set[str] = set()
    highlight_tokens: set[str] = set()
    visited_by_cat: dict[str, str] = {}
    visited_names: list[str] = []

    for s in sites:
        sid = str(getattr(s, "id", ""))
        if sid not in visited_site_ids:
            continue
        cat = str(getattr(s, "category", ""))
        name = get_localized_site_name(s, language)
        visited_names.append(name)
        if cat:
            cat_counts[cat] = cat_counts.get(cat, 0) + 1
            visited_by_cat.setdefault(cat, name)
        dist = str(getattr(s, "district", "") or getattr(s, "city", "")).strip().lower()
        if dist:
            districts.add(dist)
        era = str(get_localized_site_field(s, language, "historicalEra", ""))
        era_tokens |= _tokenize_text(era)
        highlights = get_localized_site_field(s, language, "architecturalHighlights", []) or []
        if isinstance(highlights, list):
            for hl in highlights:
                highlight_tokens |= _tokenize_text(str(hl))

    total_visited = sum(cat_counts.values())
    cat_weights = (
        {k: v / total_visited for k, v in cat_counts.items()} if total_visited > 0 else {}
    )
    return {
        "cat_weights": cat_weights,
        "era_tokens": era_tokens,
        "districts": districts,
        "highlight_tokens": highlight_tokens,
        "visited_by_cat": visited_by_cat,
        "visited_names": visited_names,
    }


def _compute_similarity_score(
    site: Any,
    *,
    preferred_categories: set[str],
    user_profile: dict[str, Any],
    language: SupportedLanguage,
) -> tuple[float, Optional[str], bool, bool]:
    """Compute S_similarity in [0, 1] combining visited journey similarity & explicit preferences."""
    site_cat = str(getattr(site, "category", ""))
    cat_weights: dict[str, float] = user_profile.get("cat_weights", {})
    visited_by_cat: dict[str, str] = user_profile.get("visited_by_cat", {})
    has_journey = bool(cat_weights)

    explicit_match = bool(preferred_categories and site_cat in preferred_categories)
    inferred_match = bool(has_journey and site_cat in cat_weights)
    similar_site_name: Optional[str] = visited_by_cat.get(site_cat)

    if has_journey:
        # 1. Category affinity (0.55)
        cat_aff = min(1.0, cat_weights.get(site_cat, 0.0) * 1.45) if site_cat in cat_weights else 0.20
        # 2. Historical era overlap (0.20)
        site_era_tokens = _tokenize_text(
            str(get_localized_site_field(site, language, "historicalEra", ""))
        )
        era_pool: set[str] = user_profile.get("era_tokens", set())
        era_sim = (
            len(site_era_tokens & era_pool) / max(1, len(site_era_tokens))
            if site_era_tokens and era_pool
            else 0.35
        )
        # 3. Architectural highlights overlap (0.15)
        hl_list = get_localized_site_field(site, language, "architecturalHighlights", []) or []
        site_hl_tokens: set[str] = set()
        if isinstance(hl_list, list):
            for hl in hl_list:
                site_hl_tokens |= _tokenize_text(str(hl))
        hl_pool: set[str] = user_profile.get("highlight_tokens", set())
        hl_sim = (
            len(site_hl_tokens & hl_pool) / max(1, min(len(site_hl_tokens), 6))
            if site_hl_tokens and hl_pool
            else 0.30
        )
        # 4. District/area affinity (0.10)
        site_dist = str(getattr(site, "district", "") or getattr(site, "city", "")).strip().lower()
        dist_sim = 1.0 if site_dist and site_dist in user_profile.get("districts", set()) else 0.35

        journey_sim = 0.55 * cat_aff + 0.20 * min(1.0, era_sim) + 0.15 * min(1.0, hl_sim) + 0.10 * dist_sim
        if preferred_categories:
            pref_val = 1.0 if explicit_match else 0.35
            score = 0.55 * journey_sim + 0.45 * pref_val
        else:
            score = journey_sim
        return (max(0.0, min(1.0, score)), similar_site_name, explicit_match, inferred_match)

    # Cold-start fallback when user has no visited sites yet
    if preferred_categories:
        score = 1.0 if explicit_match else 0.35
        return (score, None, explicit_match, False)

    unesco_bonus = 0.25 if getattr(site, "unesco_recognized", False) else (
        0.18 if getattr(site, "national_special_monument", False) else 0.0
    )
    return (min(1.0, 0.62 + unesco_bonus), None, False, False)

# Distance decay radius (meters)
DISTANCE_DECAY_RADIUS_M = 3000.0

# Bayesian rating prior
BAYESIAN_PRIOR_MEAN = 4.5
BAYESIAN_PRIOR_WEIGHT = 50.0

# Meal windows in fractional hours [start_hour, end_hour]
MEAL_WINDOWS: list[tuple[str, float, float]] = [
    ("breakfast", 6.0, 10.0),
    ("lunch", 11.0, 14.0),
    ("dinner", 17.5, 21.0),
]
DEFAULT_MEAL_STAY_MINUTES = 35
MIN_MEAL_STAY_MINUTES = 20

CATEGORY_LABELS: dict[str, dict[str, str]] = {
    "imperial": {
        "vi": "Di tích Lịch sử / Dinh thự",
        "en": "Imperial & Historic Palace",
        "fr": "Palais historique",
        "zh": "历史宫殿",
        "ja": "歴史的宮殿",
    },
    "temple": {
        "vi": "Chùa / Miếu / Nhà thờ",
        "en": "Temple & Religious Site",
        "fr": "Temple et édifice religieux",
        "zh": "寺庙与宗教建筑",
        "ja": "寺院・宗教建築",
    },
    "museum": {
        "vi": "Bảo tàng",
        "en": "Museum",
        "fr": "Musée",
        "zh": "博物馆",
        "ja": "博物館",
    },
    "monument": {
        "vi": "Tượng đài / Kiến trúc biểu tượng",
        "en": "Monument & Landmark",
        "fr": "Monument emblématique",
        "zh": "地标纪念建筑",
        "ja": "記念碑・ランドマーク",
    },
    "ancient_town": {
        "vi": "Phố cổ / Khu di sản",
        "en": "Historic Quarter",
        "fr": "Quartier historique",
        "zh": "历史古街区",
        "ja": "歴史地区",
    },
}

MEAL_SLOT_LABELS: dict[str, dict[str, str]] = {
    "breakfast": {
        "vi": "bữa sáng",
        "en": "breakfast",
        "fr": "petit-déjeuner",
        "zh": "早餐",
        "ja": "朝食",
    },
    "lunch": {
        "vi": "bữa trưa",
        "en": "lunch",
        "fr": "déjeuner",
        "zh": "午餐",
        "ja": "昼食",
    },
    "dinner": {
        "vi": "bữa tối",
        "en": "dinner",
        "fr": "dîner",
        "zh": "晚餐",
        "ja": "夕食",
    },
}


def get_localized_site_field(
    site: Any,
    language: str,
    field: str,
    default: Any = "",
) -> Any:
    """Safely extract a localized field from `site.translations` with `vi`/`en` fallback."""
    translations = getattr(site, "translations", None) or {}
    for lang_key in (language, "vi", "en"):
        entry = translations.get(lang_key)
        if isinstance(entry, dict) and entry.get(field) not in (None, "", []):
            return entry[field]
    return default


def get_localized_site_name(site: Any, language: str = "vi") -> str:
    return str(get_localized_site_field(site, language, "name", getattr(site, "id", "Heritage Site")))


def is_site_open_at_hour(opening_hours: str, hour: float) -> bool:
    """Parse common opening-hours strings (e.g. '07:30 - 17:00', '07:30–11:00, 13:00–16:00', '24/7')."""
    if not opening_hours:
        return True
    lower = opening_hours.lower()
    if any(token in lower for token in ("24/7", "24h", "cả ngày", "all day", "toujours", "全天", "終日")):
        return True

    ranges = re.findall(r"(\d{1,2})[:h](\d{2})\s*[-–—~]\s*(\d{1,2})[:h](\d{2})", opening_hours)
    if not ranges:
        # Assume standard daytime heritage hours (07:30 - 17:30) if unparseable
        return 7.5 <= hour <= 17.5

    for h1, m1, h2, m2 in ranges:
        start = int(h1) + int(m1) / 60.0
        end = int(h2) + int(m2) / 60.0
        if end < start:
            # Overnight range
            if hour >= start or hour <= end:
                return True
        elif start <= hour <= end:
            return True
    return False


def _format_distance(distance_m: float, lang: str) -> str:
    if distance_m < 1000:
        return f"{int(round(distance_m))}m"
    km = distance_m / 1000.0
    if lang == "fr":
        return f"{km:.1f} km".replace(".", ",")
    return f"{km:.1f} km"


def _build_site_reasons(
    *,
    site: Any,
    distance_m: float,
    walk_minutes: int,
    is_unvisited: bool,
    category_matched: bool,
    category_inferred: bool,
    similar_site_name: Optional[str],
    venue_type: VenueType,
    weather_indoor_mode: bool,
    is_open: bool,
    language: SupportedLanguage,
) -> list[str]:
    reasons: list[str] = []
    dist_str = _format_distance(distance_m, language)
    cat_label = CATEGORY_LABELS.get(getattr(site, "category", ""), {}).get(
        language, getattr(site, "category", "")
    )
    rating = float(getattr(site, "rating", 4.5))
    unesco = bool(getattr(site, "unesco_recognized", False))
    national = bool(getattr(site, "national_special_monument", False))

    # 0. Weather-aware reason takes priority during rain/storm
    if weather_indoor_mode and venue_type == "indoor":
        reasons.append(
            {
                "vi": "Không gian trong nhà · Lý tưởng khi trời mưa/dông",
                "en": "Indoor space · Ideal for rainy or stormy weather",
                "fr": "Espace intérieur · Idéal par temps de pluie",
                "zh": "室内展馆 · 雨天出行首选",
                "ja": "屋内施設 · 雨天時の観光に最適",
            }[language]
        )
    elif weather_indoor_mode and venue_type == "mixed":
        reasons.append(
            {
                "vi": "Có khu vực mái che phù hợp khi thời tiết thay đổi",
                "en": "Sheltered areas suitable for changing weather",
                "fr": "Zones couvertes adaptées aux averses",
                "zh": "设有室内遮蔽空间，适合多变天气",
                "ja": "屋根付きエリアがあり天候変化に対応可能",
            }[language]
        )

    # 1. Journey similarity reason
    if similar_site_name and is_unvisited:
        reasons.append(
            {
                "vi": f"Tương tự {similar_site_name} bạn đã ghé thăm",
                "en": f"Similar to {similar_site_name} from your journey",
                "fr": f"Similaire à {similar_site_name} que vous avez visité",
                "zh": f"与您去过的「{similar_site_name}」风格相近",
                "ja": f"訪れた「{similar_site_name}」に近い魅力",
            }[language]
        )

    # 2. Distance reason
    if distance_m <= 600:
        reasons.append(
            {
                "vi": f"Cách bạn chỉ {dist_str} (đi bộ ~{walk_minutes} phút)",
                "en": f"Only {dist_str} away (~{walk_minutes} min walk)",
                "fr": f"À seulement {dist_str} (~{walk_minutes} min à pied)",
                "zh": f"距离您仅 {dist_str}（步行约 {walk_minutes} 分钟）",
                "ja": f"現在地からわずか {dist_str}（徒歩約 {walk_minutes} 分）",
            }[language]
        )
    elif distance_m <= 2500:
        reasons.append(
            {
                "vi": f"Gần vị trí hiện tại ({dist_str}, ~{walk_minutes} phút đi bộ)",
                "en": f"Close to your location ({dist_str}, ~{walk_minutes} min walk)",
                "fr": f"Proche de votre position ({dist_str}, ~{walk_minutes} min à pied)",
                "zh": f"靠近当前位置（{dist_str}，步行约 {walk_minutes} 分钟）",
                "ja": f"現在地から近い立地（{dist_str}、徒歩約 {walk_minutes} 分）",
            }[language]
        )

    # 3. Novelty reason
    if is_unvisited and len(reasons) < 4:
        reasons.append(
            {
                "vi": "Bạn chưa ghé thăm di tích này",
                "en": "New heritage site you haven't visited yet",
                "fr": "Nouveau site patrimonial que vous n'avez pas encore visité",
                "zh": "您尚未造访的新景点",
                "ja": "まだ訪れていない新しい歴史スポット",
            }[language]
        )

    # 4. Category match reason
    if category_matched and len(reasons) < 4:
        reasons.append(
            {
                "vi": f"Phù hợp sở thích {cat_label}",
                "en": f"Matches your interest in {cat_label}",
                "fr": f"Correspond à votre intérêt : {cat_label}",
                "zh": f"符合您的兴趣偏好：{cat_label}",
                "ja": f"お好みのジャンル「{cat_label}」に一致",
            }[language]
        )
    elif category_inferred and not similar_site_name and len(reasons) < 4:
        reasons.append(
            {
                "vi": f"Cùng chủ đề {cat_label} bạn thường khám phá",
                "en": f"Matches {cat_label} from your visit history",
                "fr": f"Similaire aux sites ({cat_label}) que vous appréciez",
                "zh": f"与您历史偏好主题「{cat_label}」一致",
                "ja": f"これまでの訪問履歴（{cat_label}）に合致",
            }[language]
        )

    # 4. Recognition status reason
    if unesco:
        reasons.append(
            {
                "vi": "Di sản được UNESCO công nhận",
                "en": "UNESCO-recognized heritage",
                "fr": "Patrimoine reconnu par l'UNESCO",
                "zh": "联合国教科文组织认证遗产",
                "ja": "ユネスコ認定遺産",
            }[language]
        )
    elif national:
        reasons.append(
            {
                "vi": "Di tích Quốc gia Đặc biệt nổi bật",
                "en": "National Special Monument",
                "fr": "Monument National Spécial",
                "zh": "国家级特别历史遗迹",
                "ja": "国家特別記念物",
            }[language]
        )

    # 5. High rating reason
    if rating >= 4.7 and len(reasons) < 4:
        reasons.append(
            {
                "vi": f"Được du khách đánh giá cao ({rating:.1f}★)",
                "en": f"Highly rated by visitors ({rating:.1f}★)",
                "fr": f"Très bien noté par les visiteurs ({rating:.1f}★)",
                "zh": f"游客高分好评（{rating:.1f}★）",
                "ja": f"訪問者から高評価（{rating:.1f}★）",
            }[language]
        )

    # 6. Opening hours reason
    if is_open and len(reasons) < 4:
        reasons.append(
            {
                "vi": "Đang mở cửa phù hợp khung giờ hiện tại",
                "en": "Open during your planned time window",
                "fr": "Ouvert sur le créneau horaire actuel",
                "zh": "当前时段正常开放",
                "ja": "現在の時間帯に見学可能",
            }[language]
        )

    if not reasons:
        reasons.append(
            {
                "vi": f"Điểm đến tiêu biểu tại {getattr(site, 'city', 'TP.HCM')}",
                "en": f"Featured heritage destination in {getattr(site, 'city', 'HCMC')}",
                "fr": f"Site incontournable à {getattr(site, 'city', 'Hô Chi Minh-Ville')}",
                "zh": f"{getattr(site, 'city', '胡志明市')}精选历史地标",
                "ja": f"{getattr(site, 'city', 'ホーチミン市')}の定番歴史スポット",
            }[language]
        )

    return reasons[:4]


def _restaurant_to_out(rest: Any, distance_m: Optional[float] = None) -> RestaurantOut:
    return RestaurantOut(
        id=str(getattr(rest, "id")),
        site_id=str(getattr(rest, "site_id")),
        name=str(getattr(rest, "name")),
        cuisine=str(getattr(rest, "cuisine", "")),
        specialty_dishes=list(getattr(rest, "specialty_dishes", []) or []),
        rating=float(getattr(rest, "rating", 4.5)),
        review_count=int(getattr(rest, "review_count", 0)),
        price_range=str(getattr(rest, "price_range", "")),
        lat=float(getattr(rest, "lat")),
        lng=float(getattr(rest, "lng")),
        address=str(getattr(rest, "address", "")),
        open_hours=str(getattr(rest, "open_hours", "07:00 – 21:00")),
        meal_slots=list(getattr(rest, "meal_slots", []) or []),
        image_url=str(getattr(rest, "image_url", "")),
        distance_meters=round(distance_m, 2) if distance_m is not None else None,
    )


def compute_adaptive_user_weights(
    *,
    indoor_mode: bool,
    visited_count: int = 0,
    preferred_count: int = 0,
    avg_journey_distance_m: Optional[float] = None,
) -> dict[str, float]:
    """Compute per-user adaptive convex weights w^(u)(C) strictly summing to 1.00.

    - Cold-start users stay on the balanced Normal / Rain baseline.
    - Experienced explorers (visited_count >= 3) shift weight toward learned similarity & novelty.
    - Long-range travelers (avg_journey_distance_m >= 5000m) relax distance decay in favor of
      prestige/rating & taste alignment.
    """
    if indoor_mode:
        w = {
            "dist": RAIN_WEIGHT_DISTANCE,
            "nov": RAIN_WEIGHT_NOVELTY,
            "sim": RAIN_WEIGHT_SIMILARITY,
            "rat": RAIN_WEIGHT_RATING,
            "sta": RAIN_WEIGHT_STATUS,
            "wea": RAIN_WEIGHT_WEATHER,
        }
    else:
        w = {
            "dist": WEIGHT_DISTANCE,
            "nov": WEIGHT_NOVELTY,
            "sim": WEIGHT_SIMILARITY,
            "rat": WEIGHT_RATING,
            "sta": WEIGHT_STATUS,
            "wea": WEIGHT_WEATHER,
        }

    # Experienced explorer adaptation: lean more on learned taste & novelty
    if visited_count >= 3:
        boost = min(0.05, 0.015 * (visited_count - 1))
        w["sim"] += boost
        w["nov"] += boost * 0.4
        w["dist"] = max(0.08, w["dist"] - boost * 0.8)
        w["rat"] = max(0.06, w["rat"] - boost * 0.6)
    elif preferred_count >= 2:
        w["sim"] += 0.03
        w["dist"] = max(0.10, w["dist"] - 0.03)

    # Long-range traveler adaptation: willing to travel farther for higher-rated landmarks
    if avg_journey_distance_m is not None and avg_journey_distance_m >= 5000.0:
        shift = min(0.06, (avg_journey_distance_m - 4000.0) / 100000.0 + 0.03)
        w["dist"] = max(0.08, w["dist"] - shift)
        w["rat"] += shift * 0.6
        w["sim"] += shift * 0.4

    # Re-normalize strictly to convex combination sum = 1.0
    total = sum(w.values())
    if total > 0:
        w = {k: round(v / total, 4) for k, v in w.items()}
    return w


def _compute_site_hazard_penalty(
    lat: float,
    lng: float,
    active_hazards: Optional[Sequence[dict[str, Any]]] = None,
) -> tuple[float, Optional[str]]:
    """Return `(multiplier in (0, 1], hazard_title_if_hit)` if site sits inside an active hazard."""
    if not active_hazards:
        return 1.0, None
    worst_mult = 1.0
    worst_title: Optional[str] = None
    for hz in active_hazards:
        if not hz.get("active", True):
            continue
        clat = hz.get("center_lat", hz.get("centerLat"))
        clng = hz.get("center_lng", hz.get("centerLng"))
        radius = float(hz.get("radius_meters", hz.get("radiusMeters", 600)) or 600)
        if clat is None or clng is None:
            continue
        dist = haversine_meters(lat, lng, float(clat), float(clng))
        if dist <= radius:
            htype = str(hz.get("hazard_type", hz.get("hazardType", ""))).lower()
            sev = str(hz.get("severity", "medium")).lower()
            if htype in ("flood", "storm", "road_closure"):
                mult = 0.25 if sev in ("high", "critical") else (0.55 if sev == "medium" else 0.80)
            elif htype == "heavy_traffic":
                mult = 0.72 if sev in ("high", "critical") else 0.88
            else:
                mult = 0.85
            if mult < worst_mult:
                worst_mult = mult
                worst_title = str(hz.get("title") or htype)
    return worst_mult, worst_title


def mmr_rerank_sites(
    scored_items: Sequence[RecommendedSiteItem],
    *,
    max_results: int,
    lambda_rel: float = 0.78,
) -> list[RecommendedSiteItem]:
    """Maximal Marginal Relevance (MMR) diversity re-ranking for Top-K heritage sites.

    Balances individual relevance S(i) against inter-item redundancy (same category,
    same district, and tight spatial proximity) while always keeping #1 untouched.
    """
    if len(scored_items) <= 2 or max_results <= 1:
        return list(scored_items[:max_results])

    lam = max(0.5, min(1.0, float(lambda_rel)))
    pool = list(scored_items[: max(max_results * 3, 18)])
    selected: list[RecommendedSiteItem] = [pool.pop(0)]

    while pool and len(selected) < max_results:
        best_idx = 0
        best_mmr = -1e9
        for idx, cand in enumerate(pool):
            max_sim = 0.0
            for prev in selected:
                same_cat = 1.0 if cand.category == prev.category else 0.0
                same_dist = (
                    1.0
                    if cand.district and prev.district and cand.district == prev.district
                    else 0.0
                )
                d_m = haversine_meters(cand.lat, cand.lng, prev.lat, prev.lng)
                spatial_sim = math.exp(-d_m / 500.0)
                sim = 0.60 * same_cat + 0.25 * same_dist + 0.15 * spatial_sim
                if sim > max_sim:
                    max_sim = sim
            mmr_score = lam * cand.score - (1.0 - lam) * max_sim
            if mmr_score > best_mmr:
                best_mmr = mmr_score
                best_idx = idx
        selected.append(pool.pop(best_idx))
    return selected


def score_heritage_site(
    site: Any,
    *,
    distance_meters: float,
    visited_site_ids: set[str],
    preferred_categories: set[str],
    inferred_categories: set[str],
    current_hour: float,
    language: SupportedLanguage = "vi",
    nearest_restaurant: Optional[RestaurantOut] = None,
    user_profile: Optional[dict[str, Any]] = None,
    weather_context: Optional[WeatherContextDTO] = None,
    adaptive_weights: Optional[dict[str, float]] = None,
    active_hazards: Optional[Sequence[dict[str, Any]]] = None,
) -> RecommendedSiteItem:
    """Compute explainable 6-factor context-aware score S(i) in [0, 1] for a single heritage site."""
    # 1. Distance decay S_dist = exp(-d / R)
    safe_dist = max(0.0, float(distance_meters) if math.isfinite(distance_meters) else 5000.0)
    s_dist = math.exp(-safe_dist / DISTANCE_DECAY_RADIUS_M)

    # 2. Novelty S_novelty
    is_unvisited = getattr(site, "id") not in visited_site_ids
    s_novelty = 1.0 if is_unvisited else 0.25

    # 3. Journey Similarity & Category Preference S_similarity
    site_category = str(getattr(site, "category", ""))
    effective_profile = user_profile or {
        "cat_weights": {c: 1.0 / max(1, len(inferred_categories)) for c in inferred_categories},
        "era_tokens": set(),
        "districts": set(),
        "highlight_tokens": set(),
        "visited_by_cat": {},
        "visited_names": [],
    }
    s_similarity, similar_site_name, category_matched, category_inferred = _compute_similarity_score(
        site,
        preferred_categories=preferred_categories,
        user_profile=effective_profile,
        language=language,
    )

    # 4. Bayesian rating S_rating (NaN-safe)
    raw_val = getattr(site, "rating", 4.5)
    raw_rating = float(raw_val) if raw_val is not None and math.isfinite(float(raw_val)) else 4.5
    reviews = max(0, int(getattr(site, "review_count", 0) or 0))
    bayesian_rating = (
        BAYESIAN_PRIOR_WEIGHT * BAYESIAN_PRIOR_MEAN + reviews * raw_rating
    ) / (BAYESIAN_PRIOR_WEIGHT + reviews)
    s_rating = max(0.0, min(1.0, (bayesian_rating - 3.0) / 2.0))

    # 5. Status & Opening Hours S_status
    opening_hours = str(get_localized_site_field(site, language, "openingHours", ""))
    is_open = is_site_open_at_hour(opening_hours, current_hour)
    s_status = 0.40
    if getattr(site, "unesco_recognized", False):
        s_status += 0.35
    elif getattr(site, "national_special_monument", False):
        s_status += 0.30
    if is_open:
        s_status += 0.25
    s_status = max(0.0, min(1.0, s_status))

    # 6. Weather Suitability S_weather (dynamic weight regime)
    venue_type = classify_site_venue_type(site)
    s_weather, _, indoor_mode = _compute_weather_score(venue_type, weather_context)

    w = adaptive_weights or compute_adaptive_user_weights(
        indoor_mode=indoor_mode,
        visited_count=len(visited_site_ids),
        preferred_count=len(preferred_categories),
    )
    total_score = (
        w["dist"] * s_dist
        + w["nov"] * s_novelty
        + w["sim"] * s_similarity
        + w["rat"] * s_rating
        + w["sta"] * s_status
        + w["wea"] * s_weather
    )
    hazard_mult, hazard_title = _compute_site_hazard_penalty(
        float(getattr(site, "lat")),
        float(getattr(site, "lng")),
        active_hazards,
    )
    total_score = round(max(0.0, min(1.0, total_score * hazard_mult)), 4)

    walk_minutes = estimate_walking_minutes(safe_dist)
    reasons = _build_site_reasons(
        site=site,
        distance_m=safe_dist,
        walk_minutes=walk_minutes,
        is_unvisited=is_unvisited,
        category_matched=category_matched,
        category_inferred=category_inferred,
        similar_site_name=similar_site_name,
        venue_type=venue_type,
        weather_indoor_mode=indoor_mode,
        is_open=is_open,
        language=language,
    )
    if hazard_title and hazard_mult < 1.0:
        warn_text = (
            f"Cảnh báo khu vực: {hazard_title} (đã hạ điểm ưu tiên an toàn)"
            if language == "vi"
            else f"Area alert: {hazard_title} (safety-penalized)"
        )
        reasons = [warn_text, *reasons][:4]

    return RecommendedSiteItem(
        site_id=str(getattr(site, "id")),
        site_name=get_localized_site_name(site, language),
        city=str(getattr(site, "city", "")),
        district=getattr(site, "district", None),
        category=site_category,
        venue_type=venue_type,
        lat=float(getattr(site, "lat")),
        lng=float(getattr(site, "lng")),
        cover_image=str(getattr(site, "cover_image", "")),
        rating=raw_rating,
        review_count=reviews,
        distance_meters=round(safe_dist, 2),
        estimated_walk_minutes=walk_minutes,
        recommended_visit_minutes=int(getattr(site, "recommended_visit_minutes", 45) or 45),
        score=total_score,
        score_breakdown=ScoreBreakdown(
            distance_score=round(s_dist, 4),
            novelty_score=round(s_novelty, 4),
            category_score=round(s_similarity, 4),
            similarity_score=round(s_similarity, 4),
            rating_score=round(s_rating, 4),
            status_score=round(s_status, 4),
            weather_score=round(s_weather, 4),
        ),
        reasons=reasons,
        nearest_restaurant=nearest_restaurant,
    )


def rank_heritage_sites(
    sites: Sequence[Any],
    restaurants: Sequence[Any],
    *,
    lat: float,
    lng: float,
    language: SupportedLanguage = "vi",
    preferred_categories: Sequence[str] = (),
    visited_site_ids: Sequence[str] = (),
    max_results: int = 6,
    current_hour: Optional[float] = None,
    radius_m: Optional[float] = None,
    postgis_distances: Optional[dict[str, float]] = None,
    weather_context: Optional[WeatherContextDTO] = None,
    active_hazards: Optional[Sequence[dict[str, Any]]] = None,
    avg_journey_distance_m: Optional[float] = None,
    use_mmr_diversity: bool = True,
) -> RecommendationResponse:
    """Pure-Python 6-factor ranking & explanation pipeline operating over loaded sites & restaurants."""
    if current_hour is None:
        vn_now = datetime.now(timezone(timedelta(hours=7)))
        hour_val = vn_now.hour + vn_now.minute / 60.0
    else:
        hour_val = float(current_hour)

    visited_set = set(visited_site_ids)
    pref_set = set(preferred_categories)
    user_profile = _build_user_interest_profile(sites, visited_set, language)
    inferred_cats: set[str] = set(user_profile.get("cat_weights", {}).keys())

    rests_by_site: dict[str, list[Any]] = {}
    for rest in restaurants:
        sid = str(getattr(rest, "site_id", ""))
        rests_by_site.setdefault(sid, []).append(rest)

    site_dist_pairs = filter_and_sort_by_distance(
        sites,
        lat=lat,
        lng=lng,
        radius_m=radius_m,
        postgis_distances=postgis_distances,
    )

    severity = _resolve_weather_severity(weather_context)
    indoor_mode_global = severity in ("rain_caution", "severe_storm") or bool(
        weather_context and weather_context.indoor_preferred
    )
    adaptive_w = compute_adaptive_user_weights(
        indoor_mode=indoor_mode_global,
        visited_count=len(visited_set),
        preferred_count=len(pref_set),
        avg_journey_distance_m=avg_journey_distance_m,
    )

    scored_items: list[RecommendedSiteItem] = []
    for site, dist_m in site_dist_pairs:
        sid = str(getattr(site, "id"))
        site_rests = rests_by_site.get(sid, [])
        nearest_rest_out: Optional[RestaurantOut] = None
        if site_rests:
            best_rest = min(
                site_rests,
                key=lambda r: (
                    haversine_meters(float(getattr(site, "lat")), float(getattr(site, "lng")), float(r.lat), float(r.lng))
                    - float(getattr(r, "rating", 4.5)) * 60.0
                ),
            )
            r_dist = haversine_meters(lat, lng, float(best_rest.lat), float(best_rest.lng))
            nearest_rest_out = _restaurant_to_out(best_rest, r_dist)

        item = score_heritage_site(
            site,
            distance_meters=dist_m,
            visited_site_ids=visited_set,
            preferred_categories=pref_set,
            inferred_categories=inferred_cats,
            current_hour=hour_val,
            language=language,
            nearest_restaurant=nearest_rest_out,
            user_profile=user_profile,
            weather_context=weather_context,
            adaptive_weights=adaptive_w,
            active_hazards=active_hazards,
        )
        scored_items.append(item)

    scored_items.sort(key=lambda x: (-x.score, x.distance_meters))
    top_items = (
        mmr_rerank_sites(scored_items, max_results=max_results, lambda_rel=0.78)
        if use_mmr_diversity
        else scored_items[:max_results]
    )

    top_site_ids = {item.site_id for item in top_items}
    candidate_rests: list[tuple[float, RestaurantOut]] = []
    seen_rest_ids: set[str] = set()
    for rest in restaurants:
        rid = str(getattr(rest, "id"))
        if rid in seen_rest_ids:
            continue
        r_dist = haversine_meters(lat, lng, float(rest.lat), float(rest.lng))
        if getattr(rest, "site_id") in top_site_ids or r_dist <= 2000.0:
            seen_rest_ids.add(rid)
            r_score = float(getattr(rest, "rating", 4.5)) * 0.65 + math.exp(-r_dist / 2000.0) * 1.5
            candidate_rests.append((r_score, _restaurant_to_out(rest, r_dist)))
    candidate_rests.sort(key=lambda pair: -pair[0])
    recommended_restaurants = [pair[1] for pair in candidate_rests[:5]]

    severity = _resolve_weather_severity(weather_context)
    weather_adapted = severity in ("rain_caution", "severe_storm") or bool(
        weather_context and weather_context.indoor_preferred
    )
    weather_advisory: Optional[str] = None
    if severity == "severe_storm":
        weather_advisory = "Cảnh báo mưa dông / thời tiết khắc nghiệt — Đã ưu tiên tối đa các công trình trong nhà an toàn."
    elif weather_adapted:
        weather_advisory = "Dự báo có mưa — Đã tự động ưu tiên các bảo tàng và di tích trong nhà."

    context_summary = _build_recommendation_summary(
        count=len(top_items),
        preferred_categories=list(pref_set),
        hour_val=hour_val,
        language=language,
    )

    return RecommendationResponse(
        items=top_items,
        recommended_restaurants=recommended_restaurants,
        context_summary=context_summary,
        weather_adapted=weather_adapted,
        weather_severity=severity,
        weather_advisory=weather_advisory,
    )


def _build_recommendation_summary(
    *,
    count: int,
    preferred_categories: list[str],
    hour_val: float,
    language: SupportedLanguage,
) -> str:
    hh = int(hour_val) % 24
    mm = int(round((hour_val - int(hour_val)) * 60)) % 60
    time_str = f"{hh:02d}:{mm:02d}"
    if preferred_categories:
        cats = ", ".join(
            CATEGORY_LABELS.get(c, {}).get(language, c) for c in preferred_categories
        )
        return {
            "vi": f"Đã xếp hạng {count} di tích phù hợp nhất lúc {time_str} ưu tiên nhóm {cats}.",
            "en": f"Ranked {count} top heritage sites for {time_str}, prioritizing {cats}.",
            "fr": f"Classement des {count} meilleurs sites à {time_str} selon vos thèmes ({cats}).",
            "zh": f"已根据 {time_str} 与偏好类型（{cats}）为您智能推荐 {count} 个景点。",
            "ja": f"{time_str} 時点で好みのジャンル（{cats}）を優先し {count} 件を推薦しました。",
        }[language]

    return {
        "vi": f"Đã chấm điểm ngữ cảnh {count} di tích gần bạn nhất lúc {time_str} (ưu tiên điểm chưa đi & đang mở cửa).",
        "en": f"Context-scored {count} nearby heritage sites for {time_str} (prioritizing unvisited & open sites).",
        "fr": f"Sélection contextuelle de {count} sites proches à {time_str} (priorité aux sites non visités et ouverts).",
        "zh": f"已结合 {time_str} 的位置与开放状态智能排序 {count} 个附近遗产景点。",
        "ja": f"{time_str} の現在地と開館状況に基づき {count} 件のスポットをランキングしました。",
    }[language]


# ---------------------------------------------------------------------------
# Smart Walking Tour Planner: Nearest-Neighbor + 2-Opt Local Search + Meal Stop
# ---------------------------------------------------------------------------
def _open_path_distance(origin: tuple[float, float], ordered_points: Sequence[tuple[float, float]]) -> float:
    """Total open walking path distance from fixed origin through ordered stops."""
    if not ordered_points:
        return 0.0
    total = haversine_meters(origin[0], origin[1], ordered_points[0][0], ordered_points[0][1])
    for idx in range(1, len(ordered_points)):
        total += haversine_meters(
            ordered_points[idx - 1][0],
            ordered_points[idx - 1][1],
            ordered_points[idx][0],
            ordered_points[idx][1],
        )
    return total


def nearest_neighbor_order(
    origin: tuple[float, float],
    items: Sequence[Any],
) -> list[Any]:
    """Build an initial open walking tour ordering via Greedy Nearest-Neighbor from `origin`."""
    remaining = list(items)
    ordered: list[Any] = []
    curr_lat, curr_lng = origin
    while remaining:
        best_idx = min(
            range(len(remaining)),
            key=lambda i: haversine_meters(
                curr_lat, curr_lng, float(remaining[i].lat), float(remaining[i].lng)
            ),
        )
        chosen = remaining.pop(best_idx)
        ordered.append(chosen)
        curr_lat, curr_lng = float(chosen.lat), float(chosen.lng)
    return ordered


def two_opt_optimize(
    origin: tuple[float, float],
    ordered_items: Sequence[Any],
    max_iterations: int = 200,
) -> tuple[list[Any], float]:
    """Improve an open walking tour ordering using iterative 2-Opt Local Search.

    Reverses sub-segments `route[i : j+1]` whenever doing so strictly reduces the total
    open-path distance from `origin` through every stop.
    """
    route = list(ordered_items)
    n = len(route)
    if n <= 1:
        pts = [(float(x.lat), float(x.lng)) for x in route]
        return route, round(_open_path_distance(origin, pts), 2)

    def _dist(seq: Sequence[Any]) -> float:
        return _open_path_distance(origin, [(float(x.lat), float(x.lng)) for x in seq])

    best_distance = _dist(route)
    improved = True
    iterations = 0

    while improved and iterations < max_iterations:
        improved = False
        iterations += 1
        for i in range(0, n - 1):
            for j in range(i + 1, n):
                candidate = route[:i] + list(reversed(route[i : j + 1])) + route[j + 1 :]
                cand_dist = _dist(candidate)
                if cand_dist + 1e-6 < best_distance:
                    route = candidate
                    best_distance = cand_dist
                    improved = True
                    break
            if improved:
                break

    return route, round(best_distance, 2)


def _detect_overlapping_meal_slot(start_min: float, end_min: float) -> Optional[str]:
    """Return the first meal slot (`breakfast` | `lunch` | `dinner`) overlapping [start_min, end_min]."""
    start_h = start_min / 60.0
    end_h = end_min / 60.0
    for slot, win_start, win_end in MEAL_WINDOWS:
        if start_h <= win_end and end_h >= win_start:
            return slot
    return None


def _hour_in_meal_slot(hour_val: float) -> Optional[str]:
    for slot, win_start, win_end in MEAL_WINDOWS:
        if win_start <= hour_val <= win_end:
            return slot
    return None


def _restaurant_matches_slot(rest: Any, meal_slot: str) -> bool:
    slots = [str(s).lower() for s in (getattr(rest, "meal_slots", None) or [])]
    if slots:
        return meal_slot in slots
    # Fallback heuristic from open_hours when meal_slots is unspecified
    open_hours = str(getattr(rest, "open_hours", ""))
    mid_hours = {"breakfast": 8.0, "lunch": 12.0, "dinner": 19.0}
    return is_site_open_at_hour(open_hours, mid_hours.get(meal_slot, 12.0))


def _format_clock(total_minutes: float) -> str:
    mins = int(round(total_minutes)) % (24 * 60)
    return f"{mins // 60:02d}:{mins % 60:02d}"


def _simulate_tour_minutes(
    origin: tuple[float, float],
    stops: Sequence[Any],
    stay_overrides: Optional[dict[str, int]] = None,
    travel_mode: TravelMode = "walking",
) -> tuple[int, int, float]:
    """Return `(total_travel_minutes, total_visit_minutes, total_travel_meters)` for a stop sequence."""
    curr_lat, curr_lng = origin
    walk_m_total = 0.0
    walk_min_total = 0
    visit_min_total = 0
    overrides = stay_overrides or {}
    for stop in stops:
        d = haversine_meters(curr_lat, curr_lng, float(stop.lat), float(stop.lng))
        walk_m_total += d
        walk_min_total += estimate_travel_minutes(d, travel_mode)
        sid = str(getattr(stop, "site_id", getattr(stop, "id", "")))
        visit_min_total += overrides.get(sid, int(getattr(stop, "recommended_visit_minutes", 45) or 45))
        curr_lat, curr_lng = float(stop.lat), float(stop.lng)
    return walk_min_total, visit_min_total, walk_m_total


def _pick_best_meal_restaurant(
    restaurants: Sequence[Any],
    *,
    anchor_site_id: str,
    anchor_lat: float,
    anchor_lng: float,
    meal_slot: str,
    max_distance_m: float = 1500.0,
) -> Optional[Any]:
    """Choose the highest-rated matching `meal_slots` restaurant near the anchor heritage stop."""
    matching: list[tuple[float, Any]] = []
    for rest in restaurants:
        if not _restaurant_matches_slot(rest, meal_slot):
            continue
        dist = haversine_meters(anchor_lat, anchor_lng, float(rest.lat), float(rest.lng))
        if dist > max_distance_m and getattr(rest, "site_id", None) != anchor_site_id:
            continue
        same_site_bonus = 0.35 if getattr(rest, "site_id", None) == anchor_site_id else 0.0
        # Prioritize high rating while keeping walking detour short
        rank_val = float(getattr(rest, "rating", 4.5)) + same_site_bonus - (dist / 1000.0) * 0.45
        matching.append((rank_val, rest))

    if not matching:
        return None
    matching.sort(key=lambda pair: -pair[0])
    return matching[0][1]


def build_walking_tour(
    sites: Sequence[Any],
    restaurants: Sequence[Any],
    req: TourPlanRequest,
    *,
    postgis_distances: Optional[dict[str, float]] = None,
) -> TourPlanResponse:
    """Pure-Python Smart Walking Tour Planner:
    1. Context-score all sites.
    2. Time-constrained greedy selection (`walking + visit <= available_minutes`).
    3. Nearest-Neighbor + 2-Opt Local Search optimization minimizing total walking distance.
    4. Automatic meal-stop insertion when overlapping Breakfast/Lunch/Dinner.
    """
    origin = (float(req.lat), float(req.lng))
    language: SupportedLanguage = req.language
    travel_mode: TravelMode = req.travel_mode or "walking"
    budget = int(req.available_minutes)
    start_min = float(req.start_hour * 60)

    # Step 1: Score all sites using Pillar 1 6-factor explainable scorer (with weather awareness)
    rec_resp = rank_heritage_sites(
        sites,
        restaurants,
        lat=req.lat,
        lng=req.lng,
        language=language,
        preferred_categories=req.preferred_categories,
        visited_site_ids=req.visited_site_ids,
        max_results=max(20, len(sites)),
        current_hour=float(req.start_hour),
        postgis_distances=postgis_distances,
        weather_context=req.weather_context,
    )
    scored_candidates = rec_resp.items
    weather_severity = rec_resp.weather_severity
    weather_adapted = rec_resp.weather_adapted
    weather_advisory = rec_resp.weather_advisory

    # Strictly filter to user's explicitly selected categories when provided
    if req.preferred_categories and scored_candidates:
        pref_set = set(req.preferred_categories)
        matched_cats = [c for c in scored_candidates if c.category in pref_set]
        if matched_cats:
            scored_candidates = matched_cats

    # When rain/storm is forecasted, filter candidates to prefer indoor & mixed venues first
    if weather_adapted and scored_candidates:
        sheltered = [c for c in scored_candidates if c.venue_type in ("indoor", "mixed")]
        if len(sheltered) >= 2:
            scored_candidates = sheltered

    if not scored_candidates:
        return TourPlanResponse(
            stops=[],
            total_sites=0,
            total_walking_meters=0.0,
            total_walking_minutes=0,
            total_visit_minutes=0,
            total_duration_minutes=0,
            distance_saved_meters=0.0,
            initial_distance_meters=0.0,
            optimized_distance_meters=0.0,
            optimization_method="nearest_neighbor_2opt",
            route_polyline=[[req.lat, req.lng]],
            meal_stop_included=False,
            travel_mode=travel_mode,
            summary=_build_tour_summary(0, 0, 0.0, 0.0, False, language, travel_mode),
        )

    # Check if meal stop is requested AND time window overlaps a meal window with matching restaurants
    overlap_slot = _detect_overlapping_meal_slot(start_min, start_min + budget)
    can_have_meal = (
        req.include_meal_stop
        and overlap_slot is not None
        and budget >= 75
        and any(_restaurant_matches_slot(r, overlap_slot) for r in restaurants)
    )
    reserved_meal_budget = DEFAULT_MEAL_STAY_MINUTES + 6 if can_have_meal else 0
    heritage_budget = max(30, budget - reserved_meal_budget)

    # Step 2: Time & distance-constrained greedy selection of realistic nearby candidates
    selected: list[RecommendedSiteItem] = []
    remaining = list(scored_candidates)
    stay_overrides: dict[str, int] = {}

    max_leg_m = MAX_LEG_DISTANCE_M.get(travel_mode, 3500.0)
    max_travel_budget = max(20, int(round(budget * MAX_TRAVEL_TIME_RATIO)))

    curr_lat, curr_lng = origin
    used_minutes = 0
    used_travel_minutes = 0

    while remaining and len(selected) < req.max_stops:
        best_choice: Optional[tuple[float, RecommendedSiteItem, int, int]] = None
        for cand in remaining:
            d = haversine_meters(curr_lat, curr_lng, cand.lat, cand.lng)
            if d > max_leg_m:
                continue
            w_min = estimate_travel_minutes(d, travel_mode)
            v_min = cand.recommended_visit_minutes
            step_cost = w_min + v_min
            if used_minutes + step_cost > heritage_budget:
                continue
            if used_travel_minutes + w_min > max_travel_budget and len(selected) > 0:
                continue
            # Value-density utility balancing explainable score and time compactness
            utility = cand.score / ((max(10, step_cost) / 30.0) ** 0.45)
            if best_choice is None or utility > best_choice[0]:
                best_choice = (utility, cand, step_cost, w_min)

        if best_choice is None:
            break
        _, chosen, step_cost, chosen_w_min = best_choice
        selected.append(chosen)
        remaining.remove(chosen)
        used_minutes += step_cost
        used_travel_minutes += chosen_w_min
        curr_lat, curr_lng = chosen.lat, chosen.lng

    # If budget is very tight and nothing fit with default visit time (e.g. 30-40 min),
    # select the closest high-scoring site within the realistic leg limit.
    if not selected:
        closest = min(scored_candidates, key=lambda c: (c.distance_meters, -c.score))
        walk_m = closest.distance_meters
        walk_min = estimate_travel_minutes(walk_m, travel_mode)
        if walk_m <= max_leg_m and walk_min < budget:
            stay_overrides[closest.site_id] = max(10, min(closest.recommended_visit_minutes, budget - walk_min))
            selected.append(closest)

    # Step 3: Nearest-Neighbor initial tour + 2-Opt Local Search optimization
    score_ranked_order = sorted(selected, key=lambda x: -x.score)
    score_order_dist = round(
        _open_path_distance(origin, [(s.lat, s.lng) for s in score_ranked_order]), 2
    )

    nn_route = nearest_neighbor_order(origin, selected)
    nn_dist = round(_open_path_distance(origin, [(s.lat, s.lng) for s in nn_route]), 2)

    opt_route, opt_dist = two_opt_optimize(origin, nn_route)

    # Ensure optimized heritage route strictly fits within total `budget`
    while len(opt_route) > 1:
        w_min, v_min, _ = _simulate_tour_minutes(origin, opt_route, stay_overrides, travel_mode)
        if w_min + v_min <= budget:
            break
        opt_route.pop()
        opt_route, opt_dist = two_opt_optimize(origin, opt_route)

    # Recompute baseline initial distance for the final set of stops (score-ranked order vs optimized)
    final_ids = {s.site_id for s in opt_route}
    final_score_order = [s for s in score_ranked_order if s.site_id in final_ids]
    initial_dist = round(
        max(
            _open_path_distance(origin, [(s.lat, s.lng) for s in final_score_order]),
            nn_dist if len(final_ids) == len(selected) else opt_dist,
            opt_dist,
        ),
        2,
    )
    distance_saved = round(max(0.0, initial_dist - opt_dist), 2)

    # Step 4: Build stop timeline & optionally insert meal stop
    # Represent mixed stops as tuples: ("heritage", RecommendedSiteItem, stay_min) or ("meal", Restaurant, stay_min, meal_slot)
    mixed_plan: list[tuple[str, Any, int, Optional[str]]] = [
        ("heritage", s, stay_overrides.get(s.site_id, s.recommended_visit_minutes), None)
        for s in opt_route
    ]

    meal_included = False
    if req.include_meal_stop and mixed_plan and restaurants:
        # Walk timeline to find where the tour overlaps a meal window
        curr_clock = start_min
        prev_lat, prev_lng = origin
        insert_idx: Optional[int] = None
        chosen_slot: Optional[str] = None
        anchor_site: Optional[RecommendedSiteItem] = None

        for idx, (_, site_obj, stay_min, _) in enumerate(mixed_plan):
            leg_d = haversine_meters(prev_lat, prev_lng, site_obj.lat, site_obj.lng)
            arrival = curr_clock + estimate_travel_minutes(leg_d, travel_mode)
            departure = arrival + stay_min

            # Check if arrival or departure lands inside a meal window
            slot_here = _hour_in_meal_slot(departure / 60.0) or _hour_in_meal_slot(arrival / 60.0)
            if slot_here is None:
                slot_here = _detect_overlapping_meal_slot(arrival, departure)

            if slot_here is not None:
                insert_idx = idx + 1
                chosen_slot = slot_here
                anchor_site = site_obj
                break

            curr_clock = departure
            prev_lat, prev_lng = site_obj.lat, site_obj.lng

        if insert_idx is not None and chosen_slot is not None and anchor_site is not None:
            meal_rest = _pick_best_meal_restaurant(
                restaurants,
                anchor_site_id=anchor_site.site_id,
                anchor_lat=anchor_site.lat,
                anchor_lng=anchor_site.lng,
                meal_slot=chosen_slot,
            )
            if meal_rest is not None:
                # Try inserting meal stop while strictly respecting `budget`
                for meal_stay in (DEFAULT_MEAL_STAY_MINUTES, 25, MIN_MEAL_STAY_MINUTES):
                    trial_plan = (
                        mixed_plan[:insert_idx]
                        + [("meal", meal_rest, meal_stay, chosen_slot)]
                        + mixed_plan[insert_idx:]
                    )
                    trial_dur = _compute_mixed_plan_duration(origin, trial_plan, travel_mode)
                    if trial_dur <= budget:
                        mixed_plan = trial_plan
                        meal_included = True
                        break

    # Step 5: Emit structured TourStopItem list & polyline
    stops_out: list[TourStopItem] = []
    polyline: list[list[float]] = [[round(req.lat, 6), round(req.lng, 6)]]
    curr_clock = start_min
    prev_lat, prev_lng = origin
    total_walk_m = 0.0
    total_walk_min = 0
    total_visit_min = 0
    total_heritage_sites = 0

    for order_idx, (stop_type, obj, stay_min, slot_name) in enumerate(mixed_plan, start=1):
        stop_lat = float(obj.lat)
        stop_lng = float(obj.lng)
        leg_m = round(haversine_meters(prev_lat, prev_lng, stop_lat, stop_lng), 2)
        leg_min = estimate_travel_minutes(leg_m, travel_mode)

        arrival_min = curr_clock + leg_min
        departure_min = arrival_min + stay_min

        total_walk_m += leg_m
        total_walk_min += leg_min
        total_visit_min += stay_min
        polyline.append([round(stop_lat, 6), round(stop_lng, 6)])

        if stop_type == "heritage":
            total_heritage_sites += 1
            stops_out.append(
                TourStopItem(
                    order=order_idx,
                    stop_type="heritage",
                    site_id=obj.site_id,
                    name=obj.site_name,
                    category=obj.category,
                    venue_type=obj.venue_type,
                    lat=stop_lat,
                    lng=stop_lng,
                    cover_image=obj.cover_image,
                    arrival_time=_format_clock(arrival_min),
                    departure_time=_format_clock(departure_min),
                    stay_minutes=stay_min,
                    walk_from_prev_meters=leg_m,
                    walk_from_prev_minutes=leg_min,
                    score=obj.score,
                    reasons=obj.reasons,
                    meal_slot=None,
                    specialty_dishes=[],
                )
            )
        else:
            slot_label = MEAL_SLOT_LABELS.get(slot_name or "lunch", {}).get(language, slot_name or "lunch")
            meal_reason = {
                "vi": f"Tự động chèn điểm dừng {slot_label} đánh giá cao ({float(obj.rating):.1f}★) ngay gần lộ trình",
                "en": f"Auto-inserted top-rated {slot_label} stop ({float(obj.rating):.1f}★) along your route",
                "fr": f"Pause {slot_label} insérée automatiquement ({float(obj.rating):.1f}★) sur votre parcours",
                "zh": f"沿途自动安排高评分{slot_label}站点（{float(obj.rating):.1f}★）",
                "ja": f"ルート上の高評価{slot_label}スポット（{float(obj.rating):.1f}★）を自動組み込み",
            }[language]
            stops_out.append(
                TourStopItem(
                    order=order_idx,
                    stop_type="meal",
                    site_id=str(obj.id),
                    name=str(obj.name),
                    category=str(getattr(obj, "cuisine", "cuisine")),
                    venue_type="indoor",
                    lat=stop_lat,
                    lng=stop_lng,
                    cover_image=str(getattr(obj, "image_url", "")),
                    arrival_time=_format_clock(arrival_min),
                    departure_time=_format_clock(departure_min),
                    stay_minutes=stay_min,
                    walk_from_prev_meters=leg_m,
                    walk_from_prev_minutes=leg_min,
                    score=round(min(1.0, float(getattr(obj, "rating", 4.5)) / 5.0), 4),
                    reasons=[meal_reason],
                    meal_slot=slot_name,
                    specialty_dishes=list(getattr(obj, "specialty_dishes", []) or []),
                )
            )

        curr_clock = departure_min
        prev_lat, prev_lng = stop_lat, stop_lng

    total_walk_m = round(total_walk_m, 2)
    total_duration = total_walk_min + total_visit_min
    summary = _build_tour_summary(
        total_heritage_sites,
        total_duration,
        total_walk_m,
        distance_saved,
        meal_included,
        language,
        travel_mode,
    )

    return TourPlanResponse(
        stops=stops_out,
        total_sites=total_heritage_sites,
        total_walking_meters=total_walk_m,
        total_walking_minutes=total_walk_min,
        total_visit_minutes=total_visit_min,
        total_duration_minutes=total_duration,
        distance_saved_meters=distance_saved,
        initial_distance_meters=initial_dist,
        optimized_distance_meters=opt_dist,
        optimization_method="nearest_neighbor_2opt",
        route_polyline=polyline,
        meal_stop_included=meal_included,
        travel_mode=travel_mode,
        target_date=req.target_date,
        weather_adapted=weather_adapted,
        weather_severity=weather_severity,
        weather_advisory=weather_advisory,
        summary=summary,
    )


def _compute_mixed_plan_duration(
    origin: tuple[float, float],
    mixed_plan: Sequence[tuple[str, Any, int, Optional[str]]],
    travel_mode: TravelMode = "walking",
) -> int:
    prev_lat, prev_lng = origin
    total_min = 0
    for _, obj, stay_min, _ in mixed_plan:
        d = haversine_meters(prev_lat, prev_lng, float(obj.lat), float(obj.lng))
        total_min += estimate_travel_minutes(d, travel_mode) + stay_min
        prev_lat, prev_lng = float(obj.lat), float(obj.lng)
    return total_min


def _build_tour_summary(
    site_count: int,
    duration_min: int,
    walk_m: float,
    saved_m: float,
    meal_included: bool,
    language: SupportedLanguage,
    travel_mode: TravelMode = "walking",
) -> str:
    if site_count == 0:
        return {
            "vi": "Chưa tìm thấy điểm di tích phù hợp trong quỹ thời gian này.",
            "en": "No heritage stops fit within the requested time budget.",
            "fr": "Aucun site patrimonial ne correspond au temps disponible.",
            "zh": "在所选时间预算内未找到合适的遗产景点。",
            "ja": "指定された所要時間内に収まるスポットが見つかりませんでした。",
        }[language]

    dist_str = _format_distance(walk_m, language)
    saved_str = _format_distance(saved_m, language)
    if language == "vi":
        mode_vi = {"walking": "đi bộ", "motorbike": "xe máy", "car": "ô tô"}.get(travel_mode, "đi bộ")
        meal_txt = " (đã chèn điểm dừng ẩm thực)" if meal_included else ""
        save_txt = f", thuật toán 2-Opt giúp rút ngắn {saved_str}" if saved_m >= 10 else ""
        return f"Lịch trình {site_count} di tích trong {duration_min} phút{meal_txt} — tổng {mode_vi} {dist_str}{save_txt}."
    if language == "en":
        mode_en = {"walking": "walking", "motorbike": "motorbike", "car": "driving"}.get(travel_mode, "walking")
        meal_txt = " including a curated meal stop" if meal_included else ""
        save_txt = f" (2-Opt saved {saved_str})" if saved_m >= 10 else ""
        return f"Optimized {site_count}-site {mode_en} tour ({duration_min} min{meal_txt}) — {dist_str} {mode_en}{save_txt}."
    if language == "fr":
        meal_txt = " avec pause gourmande" if meal_included else ""
        save_txt = f" (2-Opt économise {saved_str})" if saved_m >= 10 else ""
        return f"Circuit optimisé de {site_count} sites en {duration_min} min{meal_txt} — {dist_str} à pied{save_txt}."
    if language == "zh":
        meal_txt = "（含美食停靠站）" if meal_included else ""
        save_txt = f"，2-Opt 优化节省 {saved_str}" if saved_m >= 10 else ""
        return f"已规划 {site_count} 个景点的 {duration_min} 分钟步行路线{meal_txt}，总步行 {dist_str}{save_txt}。"
    meal_txt = "（グルメ休憩付き）" if meal_included else ""
    save_txt = f"（2-Optで {saved_str} 短縮）" if saved_m >= 10 else ""
    return f"{site_count} か所の歴史スポットを巡る {duration_min} 分の最適徒歩ルート{meal_txt}（徒歩 {dist_str}{save_txt}）。"


# ---------------------------------------------------------------------------
# Async DB-backed Service Entry Points
# ---------------------------------------------------------------------------
async def _load_sites_and_restaurants(
    db: AsyncSession,
) -> tuple[list[HeritageSite], list[Restaurant]]:
    sites_res = await db.execute(select(HeritageSite).options(selectinload(HeritageSite.restaurants)))
    sites = list(sites_res.scalars().all())
    rests_res = await db.execute(select(Restaurant))
    restaurants = list(rests_res.scalars().all())
    return sites, restaurants


async def _merge_user_context(
    db: AsyncSession,
    user: Optional[Profile],
    preferred_categories: list[str],
    visited_site_ids: list[str],
) -> tuple[list[str], list[str]]:
    merged_cats = list(preferred_categories)
    merged_visited = list(visited_site_ids)
    if user is None:
        return merged_cats, merged_visited

    if not merged_cats and user.preferred_categories:
        merged_cats = list(user.preferred_categories)

    if not merged_visited:
        j_res = await db.execute(
            select(VisitedJourney.site_id).where(VisitedJourney.user_id == user.id)
        )
        merged_visited = list({str(row[0]) for row in j_res.fetchall()})
    return merged_cats, merged_visited


async def get_recommendations(
    db: AsyncSession,
    req: RecommendationRequest,
    user: Optional[Profile] = None,
) -> RecommendationResponse:
    """Async DB service for `POST /api/v1/ai/recommendations`."""
    sites, restaurants = await _load_sites_and_restaurants(db)
    preferred_cats, visited_ids = await _merge_user_context(
        db, user, list(req.preferred_categories), list(req.visited_site_ids)
    )
    postgis_dists = await query_site_distances_postgis(db, req.lat, req.lng, req.radius_m)

    # Load user's mean walking journey distance for adaptive weight relaxation (long-range explorers)
    avg_journey_distance_m: Optional[float] = None
    if user is not None:
        dist_rows = (
            await db.execute(
                select(VisitedJourney.walking_distance_meters).where(
                    VisitedJourney.user_id == user.id,
                    VisitedJourney.walking_distance_meters > 0,
                )
            )
        ).scalars().all()
        if dist_rows:
            avg_journey_distance_m = sum(float(d) for d in dist_rows) / len(dist_rows)

    # Load cached/DB active hazards (non-blocking, live_sync=False) for real-time safety penalty
    from app.services.demo_sim_service import build_demo_weather_context, get_demo_injected_hazards

    effective_weather = req.weather_context
    demo_wx_dict = build_demo_weather_context()
    if demo_wx_dict is not None:
        effective_weather = WeatherContextDTO(**demo_wx_dict)

    active_hazards: list[dict[str, Any]] = []
    try:
        from app.services.map_hazards_service import list_active_hazards

        weather_cond = None
        if effective_weather is not None:
            cond = (effective_weather.condition_kind or "").lower()
            if cond in ("rain", "storm"):
                weather_cond = cond
        active_hazards, _, _ = await list_active_hazards(
            db,
            weather_condition=weather_cond,
            live_sync=False,
        )
    except Exception:
        active_hazards = []
    demo_hazards = get_demo_injected_hazards()
    if demo_hazards:
        active_hazards = list(demo_hazards) + list(active_hazards)

    return rank_heritage_sites(
        sites,
        restaurants,
        lat=req.lat,
        lng=req.lng,
        language=req.language,
        preferred_categories=preferred_cats,
        visited_site_ids=visited_ids,
        max_results=req.max_results,
        current_hour=req.current_hour,
        radius_m=req.radius_m,
        postgis_distances=postgis_dists,
        weather_context=effective_weather,
        active_hazards=active_hazards,
        avg_journey_distance_m=avg_journey_distance_m,
        use_mmr_diversity=True,
    )


async def plan_walking_tour(
    db: AsyncSession,
    req: TourPlanRequest,
    user: Optional[Profile] = None,
) -> TourPlanResponse:
    """Async DB service for `POST /api/v1/ai/tour-plan`."""
    sites, restaurants = await _load_sites_and_restaurants(db)
    preferred_cats, visited_ids = await _merge_user_context(
        db, user, list(req.preferred_categories), list(req.visited_site_ids)
    )
    effective_req = req.model_copy(
        update={
            "preferred_categories": preferred_cats,
            "visited_site_ids": visited_ids,
        }
    )
    postgis_dists = await query_site_distances_postgis(db, req.lat, req.lng, None)
    return build_walking_tour(
        sites,
        restaurants,
        effective_req,
        postgis_distances=postgis_dists,
    )
