"""Multi-Day Context-Aware TOPTW + ILS Itinerary Planner & Real-Time Mid-Trip Re-Plan Engine.

Implements the full 5-phase architecture documented in `docs/itinerary-algorithm.md`:
  Phase 1 — Hierarchical Geo-Zone Filtering (`zone_path`), Island Isolation (`access_type`),
            Real-Time Hazard Avoidance (flood/storm/closure) & Mode-Based Travel Matrix.
  Phase 2 — Multi-Day Zone Allocation & Weighted K-Medoids Spatial Clustering.
  Phase 3 — Context-Aware Dynamic Utility Scoring + Constructive Greedy Ratio Insertion
            + Iterated Local Search (ILS: 2-Opt, Relocate, Swap-Out-In, Shake-Repair)
            with strict Multi-Window Opening Hours feasibility (`opening_windows`).
  Phase 4 — Dynamic Meal-Slot Anchoring (`breakfast`, `lunch`, `cafe`, `dinner`) by
            Detour Distance minimization, rating, budget & zero cross-day repetition.
  Phase 5 — Multilingual Explainable AI (XAI) Reasons + Mid-Trip Partial Re-Planning
            (2-way weather shift `clear<->rain`, extreme heat, storm, heavy traffic,
            flood avoidance, user edits & Cross-Day Weather Swap alternatives).
"""

from __future__ import annotations

import math
import random
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal, Optional, Sequence

from app.services.geo_service import haversine_meters
from app.services.tour_taxonomy import (
    GEO_ZONES_BY_ID,
    extract_tour_meta_from_site,
    infer_restaurant_meal_slots,
    infer_restaurant_price_vnd,
    resolve_geo_zone,
    zone_path_matches,
)

PaceMode = Literal["relaxed", "balanced", "packed"]
ItineraryTransportMode = Literal["walking", "motorbike", "car", "transit"]
WeatherKind = Literal["clear", "cloudy", "rain", "storm", "extreme_heat"]
LanguageCode = Literal["vi", "en", "fr", "zh", "ja"]

MAX_WAIT_BEFORE_OPEN_MINUTES = 20
ROAD_DETOUR_FACTOR = 1.32

PACE_CONFIG: dict[PaceMode, dict[str, Any]] = {
    "relaxed": {"visit_scale": 1.20, "max_stops": 4, "include_cafe": True},
    "balanced": {"visit_scale": 1.00, "max_stops": 6, "include_cafe": True},
    "packed": {"visit_scale": 0.85, "max_stops": 8, "include_cafe": False},
}

TRANSPORT_CONFIG: dict[ItineraryTransportMode, dict[str, float]] = {
    "walking": {"urban_kmh": 4.5, "inter_kmh": 4.5, "wait_min": 0.0, "max_leg_m": 3800.0},
    "motorbike": {"urban_kmh": 26.0, "inter_kmh": 42.0, "wait_min": 2.0, "max_leg_m": 45000.0},
    "car": {"urban_kmh": 24.0, "inter_kmh": 50.0, "wait_min": 4.0, "max_leg_m": 75000.0},
    "transit": {"urban_kmh": 18.0, "inter_kmh": 28.0, "wait_min": 10.0, "max_leg_m": 30000.0},
}

TAG_LABELS_VI: dict[str, str] = {
    "history": "Lịch sử",
    "architecture": "Kiến trúc",
    "museum": "Bảo tàng",
    "spiritual": "Tâm linh",
    "beach_island": "Biển đảo",
    "nature_eco": "Sinh thái",
    "photo_checkin": "Check-in đẹp",
    "local_life": "Chợ & Đời sống",
    "nightlife": "Về đêm",
}

MEAL_SLOTS_SPEC: list[dict[str, Any]] = [
    {"slot": "breakfast", "window": (420, 540), "target": 480, "duration": 35, "label_vi": "Bữa sáng", "label_en": "Breakfast"},
    {"slot": "lunch", "window": (690, 810), "target": 725, "duration": 55, "label_vi": "Bữa trưa", "label_en": "Lunch"},
    {"slot": "cafe", "window": (870, 990), "target": 915, "duration": 35, "label_vi": "Cà phê nghỉ chân", "label_en": "Coffee break"},
    {"slot": "dinner", "window": (1080, 1230), "target": 1125, "duration": 60, "label_vi": "Bữa tối", "label_en": "Dinner"},
]


# ---------------------------------------------------------------------------
# Lightweight Internal Nodes (ORM-agnostic & fast for ILS inner loop)
# ---------------------------------------------------------------------------
@dataclass
class SiteNode:
    id: str
    name: str
    city: str
    district: str
    lat: float
    lng: float
    category: str
    rating: float
    review_count: int
    unesco: bool
    national_special: bool
    cover_image: str
    zone_path: str
    destination_id: str
    zone_label_vi: str
    access_type: str
    space_type: str
    best_time_slots: list[str]
    experience_tags: list[str]
    opening_windows: list[list[int]]
    recommended_visit_minutes: int
    ticket_vnd: int
    budget_tier: str


@dataclass
class RestaurantNode:
    id: str
    site_id: str
    name: str
    cuisine: str
    rating: float
    review_count: int
    price_range: str
    avg_price_vnd: int
    lat: float
    lng: float
    address: str
    open_hours: str
    meal_slots: list[str]
    image_url: str


@dataclass
class ScheduledStop:
    site: SiteNode
    arrival_min: int
    start_min: int
    end_min: int
    visit_minutes: int
    travel_minutes: int
    travel_meters: float
    utility_score: float
    reasons: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Utility Helpers (Time Formatting, Conversion, Travel & Hazard Checks)
# ---------------------------------------------------------------------------
def parse_hhmm(value: str, default_min: int) -> int:
    try:
        parts = value.strip().split(":")
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
        return max(0, min(1439, h * 60 + m))
    except Exception:
        return default_min


def format_hhmm(total_minutes: int) -> str:
    clamped = max(0, min(1439, int(round(total_minutes))))
    return f"{clamped // 60:02d}:{clamped % 60:02d}"


def time_slot_for_minute(minute: int) -> str:
    if minute < 660:
        return "morning"
    if minute < 840:
        return "midday"
    if minute < 990:
        return "afternoon"
    if minute < 1095:
        return "sunset"
    return "evening"


def _localized_site_name(site: Any, language: str) -> str:
    tr = getattr(site, "translations", None) or {}
    if isinstance(tr, dict):
        lang_obj = tr.get(language) or tr.get("vi") or tr.get("en") or {}
        if isinstance(lang_obj, dict) and lang_obj.get("name"):
            return str(lang_obj["name"])
    return str(getattr(site, "id", "Di tích"))


def adapt_site_node(site: Any, language: str = "vi") -> SiteNode:
    meta = extract_tour_meta_from_site(site)
    return SiteNode(
        id=str(getattr(site, "id")),
        name=_localized_site_name(site, language),
        city=str(getattr(site, "city", "")),
        district=str(getattr(site, "district", "") or ""),
        lat=float(getattr(site, "lat")),
        lng=float(getattr(site, "lng")),
        category=str(getattr(site, "category", "monument")),
        rating=float(getattr(site, "rating", 4.5)),
        review_count=int(getattr(site, "review_count", 0) or 0),
        unesco=bool(getattr(site, "unesco_recognized", False)),
        national_special=bool(getattr(site, "national_special_monument", False)),
        cover_image=str(getattr(site, "cover_image", "") or ""),
        zone_path=str(meta.get("zone_path", "hcm.core")),
        destination_id=str(meta.get("destination_id", "hcm")),
        zone_label_vi=str(meta.get("zone_label_vi", "Trung tâm Sài Gòn")),
        access_type=str(meta.get("access_type", "mainland")),
        space_type=str(meta.get("space_type", "outdoor")),
        best_time_slots=list(meta.get("best_time_slots") or ["morning", "afternoon"]),
        experience_tags=list(meta.get("experience_tags") or ["history"]),
        opening_windows=[
            [int(w[0]), int(w[1])]
            for w in (meta.get("opening_windows") or [[450, 1050]])
            if len(w) >= 2
        ],
        recommended_visit_minutes=int(
            meta.get("recommended_visit_minutes")
            or getattr(site, "recommended_visit_minutes", 45)
            or 45
        ),
        ticket_vnd=int(meta.get("ticket_vnd") or 0),
        budget_tier=str(meta.get("budget_tier") or "free"),
    )


def adapt_restaurant_node(rest: Any) -> RestaurantNode:
    price_range = str(getattr(rest, "price_range", "") or "")
    avg_vnd, _ = infer_restaurant_price_vnd(price_range)
    raw_slots = getattr(rest, "meal_slots", None)
    slots = (
        list(raw_slots)
        if isinstance(raw_slots, list) and raw_slots
        else infer_restaurant_meal_slots(
            name=str(getattr(rest, "name", "")),
            cuisine=str(getattr(rest, "cuisine", "")),
            open_hours=str(getattr(rest, "open_hours", "")),
            specialty_dishes=list(getattr(rest, "specialty_dishes", None) or []),
        )
    )
    return RestaurantNode(
        id=str(getattr(rest, "id")),
        site_id=str(getattr(rest, "site_id", "")),
        name=str(getattr(rest, "name", "")),
        cuisine=str(getattr(rest, "cuisine", "")),
        rating=float(getattr(rest, "rating", 4.5)),
        review_count=int(getattr(rest, "review_count", 0) or 0),
        price_range=price_range,
        avg_price_vnd=int(avg_vnd or 80000),
        lat=float(getattr(rest, "lat")),
        lng=float(getattr(rest, "lng")),
        address=str(getattr(rest, "address", "")),
        open_hours=str(getattr(rest, "open_hours", "07:00 – 21:00")),
        meal_slots=slots,
        image_url=str(getattr(rest, "image_url", "") or ""),
    )


def estimate_travel(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    transport_mode: ItineraryTransportMode,
    traffic_delay_factor: float = 1.0,
) -> tuple[int, float]:
    """Return `(travel_minutes, road_distance_meters)` between two WGS84 points."""
    air_m = haversine_meters(lat1, lng1, lat2, lng2)
    if air_m < 25.0:
        return 0, 0.0
    road_m = air_m * ROAD_DETOUR_FACTOR
    cfg = TRANSPORT_CONFIG.get(transport_mode, TRANSPORT_CONFIG["motorbike"])
    speed_kmh = cfg["urban_kmh"] if road_m <= 12000.0 else cfg["inter_kmh"]
    raw_min = (road_m / 1000.0) / max(1.0, speed_kmh) * 60.0
    delay_mult = 1.0 if transport_mode == "walking" else max(1.0, float(traffic_delay_factor))
    total_min = max(1, int(round(raw_min * delay_mult + cfg["wait_min"])))
    return total_min, round(road_m, 1)


def is_point_inside_hazards(
    lat: float,
    lng: float,
    hazards: Sequence[dict[str, Any]],
    *,
    blocking_types: tuple[str, ...] = ("flood", "storm", "road_closure"),
) -> Optional[dict[str, Any]]:
    for haz in hazards:
        htype = str(haz.get("hazard_type") or haz.get("hazardType") or "")
        if htype not in blocking_types:
            continue
        sev = str(haz.get("severity") or "medium")
        if htype == "flood" and sev == "low":
            # Low-severity reference risk previews do not hard-block dry trips
            continue
        h_lat = float(haz.get("center_lat") if haz.get("center_lat") is not None else haz.get("centerLat", 0.0))
        h_lng = float(haz.get("center_lng") if haz.get("center_lng") is not None else haz.get("centerLng", 0.0))
        h_rad = float(haz.get("radius_meters") if haz.get("radius_meters") is not None else haz.get("radiusMeters", 350))
        if haversine_meters(lat, lng, h_lat, h_lng) <= h_rad:
            return haz
    return None


def find_feasible_start_minute(
    arrival_min: int,
    visit_minutes: int,
    opening_windows: Sequence[Sequence[int]],
    day_end_min: int,
    max_wait_min: int = MAX_WAIT_BEFORE_OPEN_MINUTES,
) -> Optional[int]:
    """Check if a site can be visited within one of its opening windows without excessive wait."""
    windows = opening_windows or [[0, 1440]]
    for win in windows:
        open_m, close_m = int(win[0]), int(win[1])
        if arrival_min > close_m:
            continue
        wait = max(0, open_m - arrival_min)
        if wait > max_wait_min:
            continue
        start_m = max(arrival_min, open_m)
        if start_m + visit_minutes <= close_m and start_m + visit_minutes <= day_end_min + 10:
            return start_m
    return None


# ---------------------------------------------------------------------------
# Phase 3: Context-Aware Dynamic Utility Scoring S(i, t, w, H_d)
# ---------------------------------------------------------------------------
def compute_site_utility(
    site: SiteNode,
    *,
    visit_minute: int,
    weather: WeatherKind,
    preferred_tags: set[str],
    visited_site_ids: set[str],
    day_categories_so_far: Sequence[str],
    must_include_ids: set[str],
    continuity_site_ids: set[str],
    language: str = "vi",
    include_reasons: bool = True,
) -> tuple[float, list[str]]:
    reasons: list[str] = []

    # 1. Preference match (strong priority when user explicitly picks tags)
    pref_matched = False
    if preferred_tags:
        site_tags = set(site.experience_tags)
        overlap = site_tags & preferred_tags
        denom = max(1, min(len(preferred_tags), max(1, len(site_tags))))
        if overlap:
            pref_matched = True
            f_pref = 0.55 + 0.45 * (len(overlap) / denom)
            if include_reasons:
                labels = ", ".join(TAG_LABELS_VI.get(t, t) for t in sorted(overlap)[:2])
                reasons.append(f"Khớp sở thích {labels}" if language == "vi" else f"Matches interests: {labels}")
        else:
            f_pref = 0.04
    else:
        f_pref = 0.72

    # 2. Heritage Quality & Prestige (0.20)
    rating_norm = max(0.0, min(1.0, (site.rating - 3.5) / 1.5))
    pop_norm = min(1.0, math.log(1.0 + max(0, site.review_count)) / math.log(5001.0))
    f_qual = min(
        1.0,
        0.65 * rating_norm
        + 0.15 * pop_norm
        + (0.12 if site.unesco else 0.0)
        + (0.08 if site.national_special else 0.0),
    )
    if include_reasons:
        if site.unesco:
            reasons.append("Di sản / Khu Dự trữ Sinh quyển UNESCO" if language == "vi" else "UNESCO recognized heritage")
        elif site.national_special:
            reasons.append("Di tích Quốc gia Đặc biệt" if language == "vi" else "National Special Monument")

    # 3. Novelty (0.15)
    f_novel = 0.20 if site.id in visited_site_ids else 1.0

    # 4. Best Time-Slot Alignment (0.15)
    cur_slot = time_slot_for_minute(visit_minute)
    adjacent_slots = {
        "morning": {"midday"},
        "midday": {"morning", "afternoon"},
        "afternoon": {"midday", "sunset"},
        "sunset": {"afternoon", "evening"},
        "evening": {"sunset"},
    }
    if cur_slot in site.best_time_slots:
        f_slot = 1.0
        if include_reasons:
            slot_vi = {
                "morning": "buổi sáng",
                "midday": "buổi trưa",
                "afternoon": "buổi chiều",
                "sunset": "hoàng hôn",
                "evening": "buổi tối",
            }.get(cur_slot, cur_slot)
            reasons.append(
                f"Khung giờ {slot_vi} lý tưởng ({format_hhmm(visit_minute)})"
                if language == "vi"
                else f"Ideal {cur_slot} slot ({format_hhmm(visit_minute)})"
            )
    elif set(site.best_time_slots) & adjacent_slots.get(cur_slot, set()):
        f_slot = 0.65
    else:
        f_slot = 0.22

    # 5. Weather & Midday Heat Adaptation (0.12)
    is_midday_heat = 690 <= visit_minute <= 855
    if weather in ("rain", "storm"):
        if site.space_type == "indoor":
            f_weather = 1.0
            if include_reasons:
                reasons.append(
                    "Không gian trong nhà — thích hợp khi trời mưa"
                    if language == "vi"
                    else "Indoor venue — ideal during rain"
                )
        elif site.space_type == "semi_indoor":
            f_weather = 0.55
        else:
            f_weather = 0.08
    elif weather == "extreme_heat" or is_midday_heat:
        if site.space_type == "indoor":
            f_weather = 1.0
            if include_reasons:
                reasons.append(
                    "Trong nhà mát mẻ — tránh nắng gắt giữa trưa"
                    if language == "vi"
                    else "Air-conditioned indoor stop during midday heat"
                )
        elif site.space_type == "semi_indoor":
            f_weather = 0.70
        else:
            f_weather = 0.28
    else:
        if site.space_type == "outdoor":
            f_weather = 1.0
            if include_reasons:
                reasons.append(
                    "Thời tiết đẹp — lý tưởng tham quan ngoài trời"
                    if language == "vi"
                    else "Great weather for outdoor exploration"
                )
        elif site.space_type == "semi_indoor":
            f_weather = 0.90
        else:
            f_weather = 0.78

    # 6. Topic Diversity (0.08)
    same_cat_count = sum(1 for c in day_categories_so_far if c == site.category)
    if day_categories_so_far and day_categories_so_far[-1] == site.category:
        f_div = 0.45 if same_cat_count == 1 else 0.20
    elif same_cat_count >= 2:
        f_div = 0.25
    else:
        f_div = 1.0

    base = (
        0.34 * f_pref
        + 0.18 * f_qual
        + 0.14 * f_novel
        + 0.14 * f_slot
        + 0.12 * f_weather
        + 0.08 * f_div
    )
    if preferred_tags and site.id not in must_include_ids:
        base *= 1.25 if pref_matched else 0.48
    if site.id in must_include_ids:
        base *= 2.5
        if include_reasons:
            reasons.insert(
                0,
                "Điểm bạn đã ghim bắt buộc" if language == "vi" else "Pinned must-visit landmark",
            )
    if site.id in continuity_site_ids:
        base += 0.12

    if include_reasons and not reasons:
        reasons.append(
            f"Đánh giá cao ({site.rating:.1f}★) trong cùng cụm {site.zone_label_vi}"
            if language == "vi"
            else f"Top rated ({site.rating:.1f}★) in {site.zone_label_vi}"
        )

    return round(base, 4), reasons[:3]


# ---------------------------------------------------------------------------
# Phase 2: Multi-Day Zone Allocation & Weighted K-Medoids Spatial Clustering
# ---------------------------------------------------------------------------
def _k_medoids_partition(sites: Sequence[SiteNode], k: int) -> list[list[SiteNode]]:
    """Deterministic farthest-first Weighted K-Medoids spatial clustering into `k` groups."""
    if k <= 1 or len(sites) <= k:
        buckets: list[list[SiteNode]] = [[] for _ in range(max(1, k))]
        for idx, s in enumerate(sites):
            buckets[idx % len(buckets)].append(s)
        return buckets

    # Sort deterministically by quality so medoid seeds are iconic anchors
    ordered = sorted(sites, key=lambda s: (-s.rating, -s.review_count, s.id))
    medoids: list[SiteNode] = [ordered[0]]
    while len(medoids) < k:
        best_cand = max(
            ordered,
            key=lambda s: min(haversine_meters(s.lat, s.lng, m.lat, m.lng) for m in medoids),
        )
        medoids.append(best_cand)

    clusters: list[list[SiteNode]] = [[] for _ in range(k)]
    for _ in range(8):
        clusters = [[] for _ in range(k)]
        for s in sites:
            nearest_idx = min(
                range(k),
                key=lambda idx: haversine_meters(s.lat, s.lng, medoids[idx].lat, medoids[idx].lng),
            )
            clusters[nearest_idx].append(s)

        changed = False
        for idx in range(k):
            group = clusters[idx]
            if not group:
                continue
            new_medoid = min(
                group,
                key=lambda cand: sum(haversine_meters(cand.lat, cand.lng, o.lat, o.lng) for o in group),
            )
            if new_medoid.id != medoids[idx].id:
                medoids[idx] = new_medoid
                changed = True
        if not changed:
            break

    # Ensure no empty cluster
    return [c for c in clusters if c] or [list(sites)]


def allocate_days_pools(
    candidates: Sequence[SiteNode],
    *,
    num_days: int,
    zone_path: str,
    start_lat: float,
    start_lng: float,
    transport_mode: ItineraryTransportMode,
    preferred_tags: set[str],
    weather_by_day: Sequence[WeatherKind],
) -> list[tuple[str, list[SiteNode]]]:
    """Assign each day `(primary_zone_path, candidate_pool)` cleanly without cross-zone zigzags."""
    if not candidates:
        return [(zone_path or "hcm.core", []) for _ in range(num_days)]

    by_zone: dict[str, list[SiteNode]] = {}
    for s in candidates:
        by_zone.setdefault(s.zone_path, []).append(s)

    # Specific leaf zone requested (or only 1 zone exists in candidates)
    if len(by_zone) == 1 or "." in (zone_path or ""):
        only_zone = next(iter(by_zone.keys()))
        if num_days == 1:
            return [(only_zone, list(candidates))]
        clusters = _k_medoids_partition(candidates, num_days)
        while len(clusters) < num_days:
            clusters.append(list(candidates))
        return [(only_zone, clusters[d]) for d in range(num_days)]

    # Parent zone (e.g., `hcm` with multiple sub-zones!)
    start_zone = resolve_geo_zone(start_lat, start_lng)["zone_path"]
    if start_zone not in by_zone:
        start_zone = "hcm.core" if "hcm.core" in by_zone else next(iter(by_zone.keys()))

    # 1-day trip on parent `hcm`: keep strictly within the cohesive starting sub-zone!
    if num_days == 1:
        return [(start_zone, list(by_zone[start_zone]))]

    # Walking multi-day trip: keep inside dense core/start zone partitioned spatially
    if transport_mode == "walking":
        pool = list(by_zone[start_zone])
        clusters = _k_medoids_partition(pool, num_days)
        while len(clusters) < num_days:
            clusters.append(pool)
        return [(start_zone, clusters[d]) for d in range(num_days)]

    # Motorized multi-day trip on parent `hcm`: curate distinct sub-zone day themes!
    # Rank secondary zones by user interest alignment & site richness
    other_zones = [z for z in by_zone.keys() if z != start_zone]

    def _zone_interest_score(zp: str) -> float:
        grp = by_zone[zp]
        tag_hits = sum(len(set(s.experience_tags) & preferred_tags) for s in grp) if preferred_tags else 0
        # Slight bonus for beach_island -> hcm.vung_tau, spiritual/local_life -> hcm.binh_duong
        bonus = 0.0
        if "beach_island" in preferred_tags and zp == "hcm.vung_tau":
            bonus += 15.0
        if "nature_eco" in preferred_tags and zp in ("hcm.suburban", "hcm.vung_tau"):
            bonus += 8.0
        return tag_hits * 2.5 + min(12.0, len(grp) * 0.4) + bonus

    other_zones.sort(key=_zone_interest_score, reverse=True)

    # Decide zone sequence across D days
    day_zone_seq: list[str] = [start_zone]
    for d in range(1, num_days):
        # If this day has a storm, keep it inside `hcm.core` (highest indoor density!)
        day_w = weather_by_day[d] if d < len(weather_by_day) else "clear"
        if day_w == "storm" and "hcm.core" in by_zone:
            day_zone_seq.append("hcm.core")
        elif d - 1 < len(other_zones) and len(by_zone[other_zones[d - 1]]) >= 2:
            day_zone_seq.append(other_zones[d - 1])
        else:
            day_zone_seq.append(start_zone)

    # Partition any zone that appears on multiple days via Weighted K-Medoids
    zone_day_indices: dict[str, list[int]] = {}
    for idx, zp in enumerate(day_zone_seq):
        zone_day_indices.setdefault(zp, []).append(idx)

    result: list[tuple[str, list[SiteNode]]] = [("", []) for _ in range(num_days)]
    for zp, day_indices in zone_day_indices.items():
        pool = list(by_zone[zp])
        if len(day_indices) == 1:
            result[day_indices[0]] = (zp, pool)
        else:
            clusters = _k_medoids_partition(pool, len(day_indices))
            for k_i, day_idx in enumerate(day_indices):
                cluster_pool = clusters[k_i] if k_i < len(clusters) else pool
                result[day_idx] = (zp, cluster_pool)

    return result


# ---------------------------------------------------------------------------
# Phase 3: Single-Day Route Evaluator + Greedy Ratio Insertion + ILS
# ---------------------------------------------------------------------------
def evaluate_day_sequence(
    seq: Sequence[SiteNode],
    *,
    anchor_lat: float,
    anchor_lng: float,
    day_start_min: int,
    day_end_min: int,
    transport_mode: ItineraryTransportMode,
    pace: PaceMode,
    weather: WeatherKind,
    preferred_tags: set[str],
    visited_site_ids: set[str],
    must_include_ids: set[str],
    continuity_site_ids: set[str],
    traffic_delay_factor: float = 1.0,
    language: str = "vi",
    include_reasons: bool = True,
    travel_cache: Optional[dict[tuple[str, str], tuple[int, float]]] = None,
) -> Optional[tuple[float, list[ScheduledStop], int, float]]:
    """Simulate a candidate stop order strictly validating opening_windows & day end time.

    Returns `(objective_score, scheduled_stops, total_travel_min, total_distance_m)` or `None` if infeasible.
    """
    if not seq:
        return 0.0, [], 0, 0.0

    visit_scale = PACE_CONFIG[pace]["visit_scale"]
    max_leg_m = TRANSPORT_CONFIG[transport_mode]["max_leg_m"]

    cur_id = "__anchor__"
    cur_lat, cur_lng = anchor_lat, anchor_lng
    cur_min = day_start_min
    total_util = 0.0
    total_travel_min = 0
    total_dist_m = 0.0
    cats_so_far: list[str] = []
    stops: list[ScheduledStop] = []
    zone_switches = 0
    prev_zone: Optional[str] = None
    first_access_type: Optional[str] = None

    for idx, site in enumerate(seq):
        if first_access_type is None:
            first_access_type = site.access_type
        elif site.access_type != first_access_type:
            return None

        cache_key = (cur_id, site.id)
        if travel_cache is not None and cache_key in travel_cache:
            t_min, d_m = travel_cache[cache_key]
        else:
            t_min, d_m = estimate_travel(
                cur_lat, cur_lng, site.lat, site.lng, transport_mode, traffic_delay_factor
            )
            if travel_cache is not None:
                travel_cache[cache_key] = (t_min, d_m)

        if idx > 0 and d_m > max_leg_m:
            return None

        arrival_m = cur_min + t_min
        visit_m = max(20, int(round(site.recommended_visit_minutes * visit_scale)))
        start_m = find_feasible_start_minute(
            arrival_m, visit_m, site.opening_windows, day_end_min
        )
        if start_m is None:
            return None

        end_m = start_m + visit_m
        util, reasons = compute_site_utility(
            site,
            visit_minute=start_m,
            weather=weather,
            preferred_tags=preferred_tags,
            visited_site_ids=visited_site_ids,
            day_categories_so_far=cats_so_far,
            must_include_ids=must_include_ids,
            continuity_site_ids=continuity_site_ids,
            language=language,
            include_reasons=include_reasons,
        )
        if include_reasons and idx > 0 and d_m <= 900:
            reasons.append(
                f"Chỉ cách điểm trước {int(round(d_m))}m (~{t_min} phút)"
                if language == "vi"
                else f"Only {int(round(d_m))}m (~{t_min}m) from previous stop"
            )

        if prev_zone is not None and site.zone_path != prev_zone:
            zone_switches += 1
        prev_zone = site.zone_path

        total_util += util
        total_travel_min += t_min
        total_dist_m += d_m
        cats_so_far.append(site.category)
        stops.append(
            ScheduledStop(
                site=site,
                arrival_min=arrival_m,
                start_min=start_m,
                end_min=end_m,
                visit_minutes=visit_m,
                travel_minutes=t_min,
                travel_meters=d_m,
                utility_score=util,
                reasons=reasons[:3],
            )
        )
        cur_id = site.id
        cur_lat, cur_lng = site.lat, site.lng
        cur_min = end_m

    objective = total_util - 0.18 * (total_travel_min / 60.0) - 0.45 * zone_switches
    return round(objective, 4), stops, total_travel_min, round(total_dist_m, 1)


def solve_day_toptw_ils(
    candidates: Sequence[SiteNode],
    *,
    anchor_lat: float,
    anchor_lng: float,
    day_start_min: int,
    day_end_min: int,
    transport_mode: ItineraryTransportMode,
    pace: PaceMode,
    weather: WeatherKind,
    preferred_tags: set[str],
    visited_site_ids: set[str],
    must_include_ids: set[str],
    continuity_site_ids: set[str],
    traffic_delay_factor: float = 1.0,
    language: str = "vi",
    ils_iterations: int = 8,
    seed: int = 42,
) -> tuple[float, list[ScheduledStop], int, float]:
    """Solve single-day TOPTW using Greedy Ratio Insertion + Local Search + ILS."""
    max_stops = int(PACE_CONFIG[pace]["max_stops"])
    if not candidates or day_end_min - day_start_min < 35:
        return 0.0, [], 0, 0.0

    travel_cache: dict[tuple[str, str], tuple[int, float]] = {}

    eval_kwargs_fast = dict(
        anchor_lat=anchor_lat,
        anchor_lng=anchor_lng,
        day_start_min=day_start_min,
        day_end_min=day_end_min,
        transport_mode=transport_mode,
        pace=pace,
        weather=weather,
        preferred_tags=preferred_tags,
        visited_site_ids=visited_site_ids,
        must_include_ids=must_include_ids,
        continuity_site_ids=continuity_site_ids,
        traffic_delay_factor=traffic_delay_factor,
        language=language,
        include_reasons=False,
        travel_cache=travel_cache,
    )

    # Pre-rank top 16 candidates for ultra-fast ILS (< 25ms/day!)
    def _static_rank(s: SiteNode) -> float:
        u, _ = compute_site_utility(
            s,
            visit_minute=(day_start_min + day_end_min) // 2,
            weather=weather,
            preferred_tags=preferred_tags,
            visited_site_ids=visited_site_ids,
            day_categories_so_far=[],
            must_include_ids=must_include_ids,
            continuity_site_ids=continuity_site_ids,
            language=language,
            include_reasons=False,
        )
        dist_km = haversine_meters(anchor_lat, anchor_lng, s.lat, s.lng) / 1000.0
        return u - 0.012 * min(dist_km, 40.0)

    pool = sorted(candidates, key=_static_rank, reverse=True)[:16]

    def _greedy_fill(current: list[SiteNode]) -> list[SiteNode]:
        seq = list(current)
        used = {s.id for s in seq}
        ordered_pool = sorted(
            pool,
            key=lambda s: (0 if s.id in must_include_ids else 1, -_static_rank(s)),
        )
        while len(seq) < max_stops:
            cur_eval = evaluate_day_sequence(seq, **eval_kwargs_fast)
            cur_obj = cur_eval[0] if cur_eval else -1e9
            cur_end = cur_eval[1][-1].end_min if (cur_eval and cur_eval[1]) else day_start_min

            best_ratio = -1e9
            best_next_seq: Optional[list[SiteNode]] = None

            for cand in ordered_pool:
                if cand.id in used:
                    continue
                for pos in range(len(seq) + 1):
                    trial = seq[:pos] + [cand] + seq[pos:]
                    res = evaluate_day_sequence(trial, **eval_kwargs_fast)
                    if res is None:
                        continue
                    delta_obj = res[0] - cur_obj
                    new_end = res[1][-1].end_min if res[1] else cur_end
                    delta_time = max(20, new_end - cur_end)
                    ratio = (delta_obj + (5.0 if cand.id in must_include_ids else 0.0)) / (delta_time ** 0.65)
                    if ratio > best_ratio:
                        best_ratio = ratio
                        best_next_seq = trial

            if best_next_seq is None:
                break
            seq = best_next_seq
            used = {s.id for s in seq}
        return seq

    def _local_search(seq: list[SiteNode]) -> tuple[list[SiteNode], tuple[float, list[ScheduledStop], int, float]]:
        best_seq = list(seq)
        best_res = evaluate_day_sequence(best_seq, **eval_kwargs_fast)
        if best_res is None:
            return [], (0.0, [], 0, 0.0)

        improved = True
        passes = 0
        while improved and passes < 3:
            improved = False
            passes += 1

            # 1. 2-Opt segment reversal
            n = len(best_seq)
            for i in range(n - 1):
                for j in range(i + 1, n):
                    trial = best_seq[:i] + list(reversed(best_seq[i : j + 1])) + best_seq[j + 1 :]
                    res = evaluate_day_sequence(trial, **eval_kwargs_fast)
                    if res is not None and res[0] > best_res[0] + 1e-4:
                        best_seq = trial
                        best_res = res
                        improved = True

            # 2. Relocate single stop to better time slot / position
            n = len(best_seq)
            for i in range(n):
                item = best_seq[i]
                rem = best_seq[:i] + best_seq[i + 1 :]
                for j in range(n):
                    if i == j:
                        continue
                    trial = rem[:j] + [item] + rem[j:]
                    res = evaluate_day_sequence(trial, **eval_kwargs_fast)
                    if res is not None and res[0] > best_res[0] + 1e-4:
                        best_seq = trial
                        best_res = res
                        improved = True

            # 3. Swap-Out-In (replace 1 non-pinned stop with better unused candidate)
            used_ids = {s.id for s in best_seq}
            unused = [c for c in pool if c.id not in used_ids][:6]
            for i in range(len(best_seq)):
                if best_seq[i].id in must_include_ids:
                    continue
                for cand in unused:
                    trial = best_seq[:i] + [cand] + best_seq[i + 1 :]
                    res = evaluate_day_sequence(trial, **eval_kwargs_fast)
                    if res is not None and res[0] > best_res[0] + 1e-4:
                        best_seq = trial
                        best_res = res
                        used_ids = {s.id for s in best_seq}
                        improved = True
                        break
                if improved:
                    break

        return best_seq, best_res

    cur_seq = _greedy_fill([])
    cur_seq, cur_res = _local_search(cur_seq)
    best_seq, best_res = list(cur_seq), cur_res

    rng = random.Random(seed)
    for _ in range(ils_iterations):
        removable = [i for i, s in enumerate(cur_seq) if s.id not in must_include_ids]
        if not removable:
            break
        k_rm = min(len(removable), 2 if len(cur_seq) >= 4 else 1)
        rm_indices = set(rng.sample(removable, k_rm))
        shaken = [s for idx, s in enumerate(cur_seq) if idx not in rm_indices]
        repaired = _greedy_fill(shaken)
        cand_seq, cand_res = _local_search(repaired)
        if cand_res[0] > best_res[0] + 1e-4:
            best_seq, best_res = list(cand_seq), cand_res
            cur_seq, cur_res = cand_seq, cand_res
        elif cand_res[0] >= cur_res[0] - 0.04:
            cur_seq, cur_res = cand_seq, cand_res

    # Final pass WITH rich XAI reasons strictly once on the winning route!
    final_eval = evaluate_day_sequence(
        best_seq,
        **{**eval_kwargs_fast, "include_reasons": True},
    )
    return final_eval if final_eval is not None else best_res


# ---------------------------------------------------------------------------
# Phase 4: Dynamic Meal-Slot Anchoring (Detour Distance + Rating + Budget)
# ---------------------------------------------------------------------------
def build_day_timeline_with_meals(
    stops: Sequence[ScheduledStop],
    restaurants: Sequence[RestaurantNode],
    *,
    used_restaurant_ids: set[str],
    day_start_min: int,
    day_end_min: int,
    pace: PaceMode,
    include_meals: bool,
    transport_mode: ItineraryTransportMode,
    traffic_delay_factor: float,
    budget_per_meal_vnd: Optional[int],
    language: str = "vi",
) -> tuple[list[dict[str, Any]], int, int]:
    """Merge scheduled heritage stops with optimal meal stops without repeating restaurants."""
    timeline: list[dict[str, Any]] = []
    if not stops:
        return timeline, 0, 0

    if not include_meals or not restaurants:
        for idx, st in enumerate(stops, start=1):
            timeline.append(_stop_to_timeline_item(st, idx))
        return timeline, 0, 0

    # Determine desired meal slots for this day's time span
    active_slots: list[dict[str, Any]] = []
    for spec in MEAL_SLOTS_SPEC:
        slot = spec["slot"]
        if slot == "breakfast" and day_start_min <= 510:
            active_slots.append(spec)
        elif slot == "lunch" and day_start_min <= 780 and day_end_min >= 750:
            active_slots.append(spec)
        elif slot == "cafe" and PACE_CONFIG[pace]["include_cafe"] and day_start_min <= 930 and day_end_min >= 990:
            active_slots.append(spec)
        elif slot == "dinner" and day_end_min >= 1110:
            active_slots.append(spec)

    # Pick the best gap after stop index `i` (or before first stop for breakfast) for each meal slot
    inserted_meals: dict[int, list[dict[str, Any]]] = {}  # key = after_stop_idx (-1 means before stop 0)
    total_meals = 0
    total_food_vnd = 0
    max_detour_ref = 1500.0 if transport_mode == "walking" else 4500.0

    for spec in active_slots:
        slot = spec["slot"]
        win_start, win_end = spec["window"]
        target_m = spec["target"]
        meal_dur = spec["duration"]

        # Choose anchor gap closest to target meal time
        best_gap_idx = -1
        best_gap_diff = 10_000
        meal_time = target_m
        anchor_a: tuple[float, float] = (stops[0].site.lat, stops[0].site.lng)
        anchor_b: tuple[float, float] = (stops[0].site.lat, stops[0].site.lng)

        if slot == "breakfast":
            best_gap_idx = -1
            meal_time = max(win_start, min(win_end, stops[0].start_min - meal_dur - 5))
            if meal_time < day_start_min:
                meal_time = day_start_min
            anchor_a = (stops[0].site.lat, stops[0].site.lng)
            anchor_b = anchor_a
        else:
            for idx, st in enumerate(stops):
                cand_time = st.end_min + 5
                if win_start - 35 <= cand_time <= win_end + 30:
                    diff = abs(cand_time - target_m)
                    if diff < best_gap_diff:
                        best_gap_diff = diff
                        best_gap_idx = idx
                        meal_time = max(win_start - 20, cand_time)
                        anchor_a = (st.site.lat, st.site.lng)
                        if idx + 1 < len(stops):
                            anchor_b = (stops[idx + 1].site.lat, stops[idx + 1].site.lng)
                        else:
                            anchor_b = anchor_a
            if best_gap_idx == -1:
                # Fallback: place after last stop if dinner/cafe fits before day_end_min
                if slot == "dinner" and stops[-1].end_min <= day_end_min - 35:
                    best_gap_idx = len(stops) - 1
                    meal_time = max(win_start, stops[-1].end_min + 10)
                    anchor_a = (stops[-1].site.lat, stops[-1].site.lng)
                    anchor_b = anchor_a
                else:
                    continue

        # Score candidate restaurants matching `slot`
        direct_ab = haversine_meters(anchor_a[0], anchor_a[1], anchor_b[0], anchor_b[1])
        best_rest: Optional[RestaurantNode] = None
        best_rest_score = -1.0
        best_detour = 0.0

        for r in restaurants:
            if r.id in used_restaurant_ids:
                continue
            if slot not in r.meal_slots:
                continue
            d_ar = haversine_meters(anchor_a[0], anchor_a[1], r.lat, r.lng)
            d_rb = haversine_meters(r.lat, r.lng, anchor_b[0], anchor_b[1])
            detour = max(0.0, d_ar + d_rb - direct_ab)
            if d_ar > max_detour_ref * 2.2:
                continue
            detour_score = math.exp(-detour / max_detour_ref)
            rating_score = max(0.0, min(1.0, (r.rating - 3.5) / 1.5))
            budget_score = (
                1.0
                if not budget_per_meal_vnd or r.avg_price_vnd <= budget_per_meal_vnd
                else max(0.2, budget_per_meal_vnd / max(1, r.avg_price_vnd))
            )
            sc = 0.48 * detour_score + 0.34 * rating_score + 0.18 * budget_score
            if sc > best_rest_score:
                best_rest_score = sc
                best_rest = r
                best_detour = detour

        if best_rest is None:
            continue

        used_restaurant_ids.add(best_rest.id)
        total_meals += 1
        total_food_vnd += best_rest.avg_price_vnd
        t_to_rest, d_to_rest = estimate_travel(
            anchor_a[0], anchor_a[1], best_rest.lat, best_rest.lng, transport_mode, traffic_delay_factor
        )
        meal_item = {
            "order": 0,
            "item_type": "meal",
            "site_id": None,
            "restaurant_id": best_rest.id,
            "meal_slot": slot,
            "title": best_rest.name,
            "subtitle": f"{best_rest.cuisine} · {best_rest.price_range}".strip(" ·"),
            "zone_path": stops[max(0, best_gap_idx)].site.zone_path,
            "space_type": "indoor",
            "lat": best_rest.lat,
            "lng": best_rest.lng,
            "arrival_time": format_hhmm(meal_time),
            "departure_time": format_hhmm(meal_time + meal_dur),
            "duration_minutes": meal_dur,
            "travel_from_prev_minutes": t_to_rest,
            "travel_from_prev_meters": round(d_to_rest, 1),
            "detour_meters": round(best_detour, 1),
            "estimated_cost_vnd": best_rest.avg_price_vnd,
            "score": round(best_rest_score, 3),
            "image_url": best_rest.image_url,
            "reasons": [
                (
                    f"Phục vụ {spec['label_vi'].lower()} đúng khung {format_hhmm(meal_time)}"
                    if language == "vi"
                    else f"Great {spec['label_en'].lower()} stop around {format_hhmm(meal_time)}"
                ),
                (
                    f"Chỉ lệch tuyến ~{int(round(best_detour))}m · Đánh giá {best_rest.rating:.1f}★"
                    if language == "vi"
                    else f"Minimal detour (~{int(round(best_detour))}m) · Rated {best_rest.rating:.1f}★"
                ),
            ],
        }
        inserted_meals.setdefault(best_gap_idx, []).append(meal_item)

    # Assemble chronologically ordered timeline
    order = 1
    for m in inserted_meals.get(-1, []):
        m["order"] = order
        timeline.append(m)
        order += 1

    for idx, st in enumerate(stops):
        item = _stop_to_timeline_item(st, order)
        timeline.append(item)
        order += 1
        for m in inserted_meals.get(idx, []):
            m["order"] = order
            timeline.append(m)
            order += 1

    return timeline, total_meals, total_food_vnd


def _stop_to_timeline_item(st: ScheduledStop, order: int) -> dict[str, Any]:
    return {
        "order": order,
        "item_type": "site",
        "site_id": st.site.id,
        "restaurant_id": None,
        "meal_slot": None,
        "title": st.site.name,
        "subtitle": f"{st.site.zone_label_vi} · {st.site.category}",
        "zone_path": st.site.zone_path,
        "space_type": st.site.space_type,
        "lat": st.site.lat,
        "lng": st.site.lng,
        "arrival_time": format_hhmm(st.start_min),
        "departure_time": format_hhmm(st.end_min),
        "duration_minutes": st.visit_minutes,
        "travel_from_prev_minutes": st.travel_minutes,
        "travel_from_prev_meters": round(st.travel_meters, 1),
        "detour_meters": 0.0,
        "estimated_cost_vnd": st.site.ticket_vnd,
        "score": round(min(1.0, st.utility_score), 3),
        "image_url": st.site.cover_image,
        "reasons": list(st.reasons),
    }


def _build_day_theme_title(day_index: int, primary_zone_path: str, stops: Sequence[ScheduledStop], language: str) -> str:
    zone_node = GEO_ZONES_BY_ID.get(primary_zone_path)
    zone_label = zone_node["label_vi"] if zone_node else "TP. Hồ Chí Minh"
    tag_counts: dict[str, int] = {}
    for st in stops:
        for t in st.site.experience_tags:
            tag_counts[t] = tag_counts.get(t, 0) + 1
    top_tags = sorted(tag_counts.keys(), key=lambda t: -tag_counts[t])[:2]
    tag_phrase = " & ".join(TAG_LABELS_VI.get(t, t) for t in top_tags) if top_tags else "Di sản văn hóa"
    if language == "vi":
        return f"Ngày {day_index}: {zone_label} · {tag_phrase}"
    return f"Day {day_index}: {zone_label} · {tag_phrase}"


# ---------------------------------------------------------------------------
# Main Entrypoint 1: Multi-Day Itinerary Plan (`POST /api/v1/ai/itinerary/plan`)
# ---------------------------------------------------------------------------
def plan_multi_day_itinerary(
    raw_sites: Sequence[Any],
    raw_restaurants: Sequence[Any],
    *,
    num_days: int = 1,
    zone_path: str = "hcm",
    start_lat: float = 10.7769,
    start_lng: float = 106.6953,
    transport_mode: ItineraryTransportMode = "motorbike",
    pace: PaceMode = "balanced",
    preferred_tags: Sequence[str] = (),
    day_start_time: str = "08:00",
    day_end_time: str = "20:00",
    budget_vnd: Optional[int] = None,
    include_meals: bool = True,
    weather_by_day: Sequence[WeatherKind] = (),
    exclude_visited: bool = False,
    visited_site_ids: Sequence[str] = (),
    allow_island_transfer: bool = False,
    must_include_site_ids: Sequence[str] = (),
    excluded_site_ids: Sequence[str] = (),
    continuity_site_ids: Sequence[str] = (),
    active_hazards: Sequence[dict[str, Any]] = (),
    traffic_delay_factor: float = 1.0,
    first_day_start_override: Optional[int] = None,
    language: LanguageCode = "vi",
) -> dict[str, Any]:
    t0 = time.perf_counter()
    days_count = max(1, min(7, int(num_days)))
    day_start_min = parse_hhmm(day_start_time, 480)
    day_end_min = parse_hhmm(day_end_time, 1200)
    if day_end_min <= day_start_min + 60:
        day_end_min = min(1410, day_start_min + 480)

    pref_set = {str(t).strip().lower() for t in preferred_tags if t}
    visited_set = set(visited_site_ids)
    must_set = set(must_include_site_ids)
    excluded_set = set(excluded_site_ids)
    continuity_set = set(continuity_site_ids)

    normalized_weather: list[WeatherKind] = [
        (weather_by_day[d] if d < len(weather_by_day) else "clear") for d in range(days_count)
    ]

    warnings: list[str] = []

    # Resolve `auto` zone_path from start coordinates
    effective_zone = (zone_path or "hcm").strip().lower()
    if effective_zone == "auto":
        effective_zone = resolve_geo_zone(start_lat, start_lng)["zone_path"]

    # Adapt all sites & restaurants
    all_sites = [adapt_site_node(s, language=language) for s in raw_sites]
    all_restaurants = [adapt_restaurant_node(r) for r in raw_restaurants]

    # Phase 1: Hierarchical Zone Filter + Island Isolation + Exclusion + Hazard Filtering
    candidates: list[SiteNode] = []
    skipped_island = False
    skipped_hazards_count = 0

    for s in all_sites:
        if s.id in excluded_set:
            continue
        if exclude_visited and s.id in visited_set and s.id not in must_set:
            continue
        if not zone_path_matches(s.zone_path, effective_zone) and s.id not in must_set:
            continue
        # Island isolation: do not mix island (`hcm.con_dao`) into parent `hcm` unless requested
        if s.access_type == "island" and effective_zone != s.zone_path and not allow_island_transfer and s.id not in must_set:
            skipped_island = True
            continue
        # Hazard avoidance (flood / storm / road closure)
        hit_haz = is_point_inside_hazards(s.lat, s.lng, active_hazards)
        if hit_haz is not None:
            if s.id in must_set:
                warnings.append(
                    f"Cảnh báo khẩn: Điểm bạn khóa \"{s.name}\" đang nằm trong vùng {hit_haz.get('title', 'cảnh báo nguy hiểm')}."
                )
            else:
                skipped_hazards_count += 1
                continue
        candidates.append(s)

    if skipped_island:
        warnings.append(
            "Côn Đảo (hcm.con_dao) là khu vực đảo cần tàu cao tốc/máy bay nên không tự động trộn chung với lịch trình đất liền — hãy chọn riêng vùng Côn Đảo nếu muốn đi đảo."
        )
    if skipped_hazards_count > 0:
        warnings.append(
            f"Đã tự động né {skipped_hazards_count} địa điểm nằm trong vùng cảnh báo ngập lụt / bão / đóng đường realtime."
        )

    # Filter restaurants that fall inside blocking hazards too
    safe_restaurants = [
        r for r in all_restaurants if is_point_inside_hazards(r.lat, r.lng, active_hazards) is None
    ]

    # Phase 2: Multi-Day Zone Allocation & Spatial Clustering
    day_pools = allocate_days_pools(
        candidates,
        num_days=days_count,
        zone_path=effective_zone,
        start_lat=start_lat,
        start_lng=start_lng,
        transport_mode=transport_mode,
        preferred_tags=pref_set,
        weather_by_day=normalized_weather,
    )

    # Phase 3 & 4: Optimize each day sequentially (zero duplicate sites & restaurants across days!)
    used_site_ids: set[str] = set()
    used_restaurant_ids: set[str] = set()
    days_out: list[dict[str, Any]] = []
    total_sites_all = 0
    total_meals_all = 0
    total_dist_m_all = 0.0
    total_ticket_vnd = 0
    total_food_vnd = 0
    budget_per_meal = (
        int(round((budget_vnd * 0.65) / max(1, days_count * 2.5)))
        if budget_vnd and budget_vnd > 0
        else None
    )

    for d_idx in range(days_count):
        primary_zone, zone_pool = day_pools[d_idx]
        day_weather = normalized_weather[d_idx]
        this_day_start = (
            first_day_start_override
            if (d_idx == 0 and first_day_start_override is not None)
            else day_start_min
        )

        # Remove already-scheduled sites; apply Hard Storm Safety Guard if `day_weather == "storm"`
        day_candidates = [s for s in zone_pool if s.id not in used_site_ids]
        if day_weather == "storm":
            indoor_safe = [
                s
                for s in day_candidates
                if s.space_type == "indoor"
                and "beach_island" not in s.experience_tags
                and "nature_eco" not in s.experience_tags
                and s.access_type != "island"
            ]
            # If the assigned coastal zone has too few indoor stops in a storm, pull safe indoor stops from `hcm.core`
            if len(indoor_safe) < 2:
                indoor_safe = [
                    s
                    for s in candidates
                    if s.id not in used_site_ids
                    and s.space_type == "indoor"
                    and "beach_island" not in s.experience_tags
                    and "nature_eco" not in s.experience_tags
                    and s.access_type != "island"
                ]
            day_candidates = indoor_safe
            warnings.append(
                f"Ngày {d_idx + 1} có cảnh báo giông bão — đã kích hoạt chế độ an toàn, chỉ giữ các địa điểm trong nhà."
            )

        # Fallback to any remaining unused candidates in same zone if spatial cluster ran thin
        if len(day_candidates) < 2 and day_weather != "storm":
            extra = [
                s
                for s in candidates
                if s.id not in used_site_ids
                and s.zone_path == primary_zone
                and s.id not in {x.id for x in day_candidates}
            ]
            day_candidates.extend(extra)

        # For day 0, anchor at user's actual start location; for later days in another zone, anchor near top medoid of that zone
        if d_idx == 0 or not day_candidates or primary_zone == resolve_geo_zone(start_lat, start_lng)["zone_path"]:
            anchor_lat, anchor_lng = start_lat, start_lng
        else:
            anchor_lat = sum(s.lat for s in day_candidates[:5]) / min(5, len(day_candidates))
            anchor_lng = sum(s.lng for s in day_candidates[:5]) / min(5, len(day_candidates))

        day_must = {s.id for s in day_candidates if s.id in must_set}
        _obj, stops, travel_min, dist_m = solve_day_toptw_ils(
            day_candidates,
            anchor_lat=anchor_lat,
            anchor_lng=anchor_lng,
            day_start_min=this_day_start,
            day_end_min=day_end_min,
            transport_mode=transport_mode,
            pace=pace,
            weather=day_weather,
            preferred_tags=pref_set,
            visited_site_ids=visited_set,
            must_include_ids=day_must,
            continuity_site_ids=continuity_set,
            traffic_delay_factor=traffic_delay_factor,
            language=language,
            seed=42 + d_idx * 17,
        )

        for st in stops:
            used_site_ids.add(st.site.id)
            total_ticket_vnd += st.site.ticket_vnd

        timeline, meals_cnt, food_vnd = build_day_timeline_with_meals(
            stops,
            safe_restaurants,
            used_restaurant_ids=used_restaurant_ids,
            day_start_min=this_day_start,
            day_end_min=day_end_min,
            pace=pace,
            include_meals=include_meals,
            transport_mode=transport_mode,
            traffic_delay_factor=traffic_delay_factor,
            budget_per_meal_vnd=budget_per_meal,
            language=language,
        )

        visit_min = sum(st.visit_minutes for st in stops)
        total_sites_all += len(stops)
        total_meals_all += meals_cnt
        total_dist_m_all += dist_m
        total_food_vnd += food_vnd

        days_out.append(
            {
                "day_index": d_idx + 1,
                "theme_title": _build_day_theme_title(d_idx + 1, primary_zone, stops, language),
                "primary_zone_path": primary_zone,
                "weather_condition": day_weather,
                "total_distance_km": round(dist_m / 1000.0, 2),
                "total_travel_minutes": travel_min,
                "total_visit_minutes": visit_min,
                "timeline": timeline,
            }
        )

    if total_sites_all < days_count and effective_zone == "hcm.con_dao":
        warnings.append(
            "Khu vực Côn Đảo hiện có 4 địa điểm — gợi ý rút gọn xuống 1–2 ngày hoặc mở rộng thêm khu vực khác."
        )

    if budget_vnd and (total_ticket_vnd + total_food_vnd) > budget_vnd:
        warnings.append(
            f"Chi phí ước tính ({total_ticket_vnd + total_food_vnd:,}đ) hơi nhỉnh hơn ngân sách đặt ({budget_vnd:,}đ)."
        )

    runtime_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "itinerary_id": f"itin-{uuid.uuid4().hex[:10]}",
        "zone_path": effective_zone,
        "num_days": days_count,
        "transport_mode": transport_mode,
        "pace": pace,
        "summary": {
            "total_sites": total_sites_all,
            "total_meals": total_meals_all,
            "total_distance_km": round(total_dist_m_all / 1000.0, 2),
            "estimated_ticket_vnd": total_ticket_vnd,
            "estimated_food_vnd": total_food_vnd,
            "estimated_total_vnd": total_ticket_vnd + total_food_vnd,
            "solver_runtime_ms": runtime_ms,
            "algorithm": "context-aware-toptw-ils-v1",
        },
        "warnings": list(dict.fromkeys(warnings)),
        "days": days_out,
    }


# ---------------------------------------------------------------------------
# Main Entrypoint 2: Mid-Trip Partial Re-Planning & Live Disruption Engine
# ---------------------------------------------------------------------------
def _indoor_ratio_of_plan(plan: dict[str, Any], day_index: int) -> float:
    for d in plan.get("days") or []:
        if int(d.get("day_index", 0)) == day_index:
            site_items = [it for it in (d.get("timeline") or []) if it.get("item_type") == "site"]
            if not site_items:
                return 0.0
            indoor_cnt = sum(1 for it in site_items if it.get("space_type") == "indoor")
            return round(indoor_cnt / len(site_items), 3)
    return 0.0


def _remaining_site_ids_of_plan(plan: dict[str, Any], completed_ids: set[str]) -> list[str]:
    out: list[str] = []
    for d in plan.get("days") or []:
        for it in d.get("timeline") or []:
            if it.get("item_type") == "site" and it.get("site_id") and it["site_id"] not in completed_ids:
                out.append(str(it["site_id"]))
    return out


def replan_multi_day_itinerary(
    raw_sites: Sequence[Any],
    raw_restaurants: Sequence[Any],
    *,
    itinerary_id: str,
    zone_path: str,
    num_days: int,
    current_day_index: int,
    current_time: str,
    current_lat: float,
    current_lng: float,
    transport_mode: ItineraryTransportMode,
    pace: PaceMode,
    preferred_tags: Sequence[str] = (),
    day_start_time: str = "08:00",
    day_end_time: str = "20:00",
    budget_vnd: Optional[int] = None,
    include_meals: bool = True,
    completed_site_ids: Sequence[str] = (),
    locked_site_ids: Sequence[str] = (),
    dropped_site_ids: Sequence[str] = (),
    force_add_site_ids: Sequence[str] = (),
    planned_weather_by_day: Sequence[WeatherKind] = (),
    live_weather_by_day: Sequence[WeatherKind] = (),
    precipitation_prob: int = 0,
    wind_kmh: float = 0.0,
    feels_like_c: float = 30.0,
    traffic_delay_factor: float = 1.0,
    active_hazards: Sequence[dict[str, Any]] = (),
    original_remaining_site_ids: Sequence[str] = (),
    original_indoor_ratio: Optional[float] = None,
    language: LanguageCode = "vi",
) -> dict[str, Any]:
    """Detect real-time disruptions and re-optimize strictly the remaining horizon."""
    day_idx = max(1, min(num_days, int(current_day_index)))
    remaining_days = max(1, num_days - day_idx + 1)

    planned_today: WeatherKind = (
        planned_weather_by_day[day_idx - 1]
        if day_idx - 1 < len(planned_weather_by_day)
        else "clear"
    )
    live_today: WeatherKind = (
        live_weather_by_day[day_idx - 1]
        if day_idx - 1 < len(live_weather_by_day)
        else planned_today
    )

    # Upgrade live_today automatically from physical metrics
    if wind_kmh >= 45.0:
        live_today = "storm"
    elif feels_like_c >= 37.0 and live_today in ("clear", "cloudy"):
        live_today = "extreme_heat"
    elif precipitation_prob >= 70 and live_today in ("clear", "cloudy"):
        live_today = "rain"

    triggers: list[dict[str, str]] = []
    severity: Literal["info", "opportunity", "warning", "critical"] = "info"

    def _bump_sev(new_sev: Literal["info", "opportunity", "warning", "critical"]) -> None:
        nonlocal severity
        rank = {"info": 1, "opportunity": 2, "warning": 3, "critical": 4}
        if rank[new_sev] > rank[severity]:
            severity = new_sev

    # Detect all 7 real-world disruption triggers
    if live_today == "storm":
        _bump_sev("critical")
        triggers.append(
            {
                "type": "storm_alert",
                "title": "Cảnh báo giông bão / gió giật mạnh",
                "detail": "Đã kích hoạt chế độ an toàn: loại bỏ điểm ngoài trời, biển đảo và chỉ giữ điểm trong nhà.",
            }
        )
    elif planned_today in ("clear", "cloudy") and live_today == "rain":
        _bump_sev("warning")
        triggers.append(
            {
                "type": "weather_clear_to_rain",
                "title": f"Trời chuyển mưa bất ngờ ({max(precipitation_prob, 75)}%)",
                "detail": "Lịch đặt ban đầu trời tạnh ráo. Gợi ý chuyển các điểm ngoài trời sắp tới sang không gian trong nhà.",
            }
        )
    elif planned_today in ("rain", "storm") and live_today in ("clear", "cloudy"):
        _bump_sev("opportunity")
        triggers.append(
            {
                "type": "weather_rain_to_clear",
                "title": "Trời hửng nắng đẹp bất ngờ!",
                "detail": "Lịch ban đầu dự báo mưa. Đã mở khóa lại các điểm ngoài trời, biển & ngắm hoàng hôn hấp dẫn hơn.",
            }
        )
    elif live_today == "extreme_heat":
        _bump_sev("warning")
        triggers.append(
            {
                "type": "extreme_heat",
                "title": f"Nắng nóng gay gắt ({feels_like_c:.0f}°C)",
                "detail": "Đã dời điểm ngoài trời tránh khung trưa và bổ sung điểm trong nhà có máy lạnh.",
            }
        )

    if traffic_delay_factor >= 1.65:
        _bump_sev("warning")
        triggers.append(
            {
                "type": "heavy_traffic",
                "title": f"Kẹt xe nặng (thời gian đi tăng x{traffic_delay_factor:.1f})",
                "detail": "Đã tối ưu lại cụm điểm gần vị trí hiện tại để tránh trễ domino giờ đóng cửa.",
            }
        )

    flood_hazards = [
        h for h in active_hazards
        if str(h.get("hazard_type") or h.get("hazardType")) == "flood"
        and str(h.get("severity", "medium")) != "low"
    ]
    if flood_hazards:
        _bump_sev("critical")
        triggers.append(
            {
                "type": "flood_alert",
                "title": f"Phát hiện {len(flood_hazards)} vùng cảnh báo ngập lụt realtime",
                "detail": f"Đã tự động né các điểm trong vùng ngập (VD: {flood_hazards[0].get('title', 'vùng trũng')}).",
            }
        )

    if dropped_site_ids or force_add_site_ids:
        triggers.append(
            {
                "type": "user_mid_trip_edit",
                "title": "Cập nhật theo lựa chọn giữa hành trình",
                "detail": "Đã bảo toàn các điểm đã đi và tối ưu lại phần hành trình còn lại từ vị trí hiện tại.",
            }
        )

    # Build live weather vector for remaining days
    rem_weather: list[WeatherKind] = []
    for offset in range(remaining_days):
        idx = day_idx - 1 + offset
        if offset == 0:
            rem_weather.append(live_today)
        elif idx < len(live_weather_by_day):
            rem_weather.append(live_weather_by_day[idx])
        elif idx < len(planned_weather_by_day):
            rem_weather.append(planned_weather_by_day[idx])
        else:
            rem_weather.append("clear")

    completed_set = set(completed_site_ids)
    excluded_all = list(completed_set | set(dropped_site_ids))
    must_all = list((set(locked_site_ids) | set(force_add_site_ids)) - completed_set)
    cur_time_min = parse_hhmm(current_time, parse_hhmm(day_start_time, 480))

    recommended_plan = plan_multi_day_itinerary(
        raw_sites,
        raw_restaurants,
        num_days=remaining_days,
        zone_path=zone_path,
        start_lat=current_lat,
        start_lng=current_lng,
        transport_mode=transport_mode,
        pace=pace,
        preferred_tags=preferred_tags,
        day_start_time=day_start_time,
        day_end_time=day_end_time,
        budget_vnd=budget_vnd,
        include_meals=include_meals,
        weather_by_day=rem_weather,
        exclude_visited=False,
        visited_site_ids=list(completed_set),
        must_include_site_ids=must_all,
        excluded_site_ids=excluded_all,
        continuity_site_ids=list(original_remaining_site_ids),
        active_hazards=active_hazards,
        traffic_delay_factor=traffic_delay_factor,
        first_day_start_override=cur_time_min,
        language=language,
    )
    # Re-index day numbers to match original multi-day itinerary index
    for offset, day_obj in enumerate(recommended_plan["days"]):
        day_obj["day_index"] = day_idx + offset

    # Build Cross-Day Weather Swap alternative if today turned rainy and a later day is sunny!
    alternatives: list[dict[str, Any]] = []
    if (
        remaining_days >= 2
        and live_today in ("rain", "storm")
        and any(w in ("clear", "cloudy") for w in rem_weather[1:])
    ):
        sunny_offset = next(i for i in range(1, remaining_days) if rem_weather[i] in ("clear", "cloudy"))
        # Force indoor-heavy today & keep outdoor/beach tags boosted for sunny day via plan_multi_day_itinerary
        swapped_plan = plan_multi_day_itinerary(
            raw_sites,
            raw_restaurants,
            num_days=remaining_days,
            zone_path=zone_path,
            start_lat=current_lat,
            start_lng=current_lng,
            transport_mode=transport_mode,
            pace=pace,
            preferred_tags=list(set(preferred_tags) | {"beach_island", "nature_eco", "photo_checkin"}),
            day_start_time=day_start_time,
            day_end_time=day_end_time,
            budget_vnd=budget_vnd,
            include_meals=include_meals,
            weather_by_day=rem_weather,
            exclude_visited=False,
            visited_site_ids=list(completed_set),
            must_include_site_ids=must_all,
            excluded_site_ids=excluded_all,
            continuity_site_ids=[],
            active_hazards=active_hazards,
            traffic_delay_factor=traffic_delay_factor,
            first_day_start_override=cur_time_min,
            language=language,
        )
        for offset, day_obj in enumerate(swapped_plan["days"]):
            day_obj["day_index"] = day_idx + offset
        alternatives.append(
            {
                "strategy_id": "cross_day_weather_swap",
                "label": f"Đẩy điểm ngoài trời sang Ngày {day_idx + sunny_offset} (dự báo nắng đẹp) · Hôm nay ưu tiên trong nhà",
                "plan": swapped_plan,
            }
        )

    # Compute transparent Before vs After Diff
    orig_rem_set = set(original_remaining_site_ids) - completed_set
    new_rem_list = _remaining_site_ids_of_plan(recommended_plan, completed_set)
    new_rem_set = set(new_rem_list)

    kept_ids = [sid for sid in new_rem_list if sid in orig_rem_set]
    removed_ids = [sid for sid in original_remaining_site_ids if sid in orig_rem_set and sid not in new_rem_set]
    added_ids = [sid for sid in new_rem_list if sid not in orig_rem_set]

    indoor_after = _indoor_ratio_of_plan(recommended_plan, day_idx)
    indoor_before = original_indoor_ratio if original_indoor_ratio is not None else indoor_after

    should_notify = bool(triggers) and (
        bool(removed_ids) or bool(added_ids) or severity in ("warning", "critical", "opportunity")
    )

    return {
        "itinerary_id": itinerary_id,
        "should_notify_user": should_notify,
        "severity": severity,
        "triggers": triggers,
        "diff_summary": {
            "completed_frozen_ids": list(completed_site_ids),
            "kept_site_ids": kept_ids,
            "removed_site_ids": removed_ids,
            "added_site_ids": added_ids,
            "indoor_ratio_before": round(float(indoor_before), 3),
            "indoor_ratio_after": indoor_after,
        },
        "recommended_plan": recommended_plan,
        "alternatives": alternatives,
    }
