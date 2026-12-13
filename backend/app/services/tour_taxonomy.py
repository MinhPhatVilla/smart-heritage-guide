"""Standardized Tour & Editorial Taxonomy + Hierarchical Geo-Zone Resolver.

Single Source of Truth for:
- Hierarchical Geo-Zones (`vn` -> `hcm` -> `hcm.core`, `hcm.suburban`, `hcm.binh_duong`,
  `hcm.vung_tau`, `hcm.con_dao`) with Point-in-Polygon auto-detection and prefix inclusion
  (selecting `hcm` automatically includes all `hcm.*` sub-zones; adding future provinces like
  `hn`, `dn`, `pq` requires only adding zone entries, zero algorithm code changes).
- Controlled editorial label presets (`space_type`, `best_time_slots`, `experience_tags`,
  `opening_preset`, `recommended_visit_minutes`, `budget_tier`, `meal_slots`, `price_tier`)
  shared by Backend API, Multi-Day TOPTW planner, Admin Studio, and future Editor role.
"""

from __future__ import annotations

import math
import re
from typing import Any, Literal, Optional, Sequence

GeoZoneLevel = Literal["country", "destination", "zone"]
GeoAccessType = Literal["mainland", "island", "mountain"]
SpaceType = Literal["indoor", "semi_indoor", "outdoor"]
BestTimeSlot = Literal["morning", "midday", "afternoon", "sunset", "evening"]
ExperienceTag = Literal[
    "history",
    "architecture",
    "museum",
    "spiritual",
    "beach_island",
    "nature_eco",
    "photo_checkin",
    "local_life",
    "nightlife",
]
OpeningPreset = Literal[
    "museum_split",
    "daytime",
    "temple",
    "always_open",
    "evening_only",
    "custom",
]
BudgetTier = Literal["free", "low", "medium", "high"]
MealSlot = Literal["breakfast", "lunch", "cafe", "dinner"]
PriceTier = Literal["budget", "moderate", "upscale"]

TOUR_META_KEY = "_tour_meta"

# ---------------------------------------------------------------------------
# 1. Hierarchical Geo-Zones (Data-Driven, Extensible to Any Province/City)
# Polygons use GeoJSON [lng, lat] order for direct PostGIS / Mapbox parity.
# ---------------------------------------------------------------------------
GEO_ZONES: list[dict[str, Any]] = [
    {
        "id": "vn",
        "parent_id": None,
        "path": "vn",
        "level": "country",
        "label_vi": "Toàn Việt Nam",
        "label_en": "All Vietnam",
        "access_type": "mainland",
        "center": [10.7775, 106.6990],
        "polygon": None,
    },
    {
        "id": "hcm",
        "parent_id": "vn",
        "path": "hcm",
        "level": "destination",
        "label_vi": "TP. Hồ Chí Minh (Mở rộng)",
        "label_en": "Greater Ho Chi Minh City",
        "access_type": "mainland",
        "center": [10.7775, 106.6990],
        "polygon": None,
    },
    {
        "id": "hcm.con_dao",
        "parent_id": "hcm",
        "path": "hcm.con_dao",
        "level": "zone",
        "label_vi": "Đặc khu Côn Đảo",
        "label_en": "Con Dao Islands",
        "access_type": "island",
        "center": [8.6930, 106.6090],
        "polygon": [
            [106.45, 8.55],
            [106.82, 8.55],
            [106.82, 8.85],
            [106.45, 8.85],
            [106.45, 8.55],
        ],
    },
    {
        "id": "hcm.vung_tau",
        "parent_id": "hcm",
        "path": "hcm.vung_tau",
        "level": "zone",
        "label_vi": "Bà Rịa – Vũng Tàu & Biển",
        "label_en": "Ba Ria - Vung Tau Coast",
        "access_type": "mainland",
        "center": [10.3460, 107.0843],
        "polygon": [
            [106.96, 10.28],
            [107.62, 10.28],
            [107.62, 10.80],
            [107.02, 10.80],
            [106.96, 10.60],
            [106.96, 10.28],
        ],
    },
    {
        "id": "hcm.binh_duong",
        "parent_id": "hcm",
        "path": "hcm.binh_duong",
        "level": "zone",
        "label_vi": "Khu vực Bình Dương",
        "label_en": "Binh Duong Area",
        "access_type": "mainland",
        "center": [10.9804, 106.6519],
        "polygon": [
            [106.54, 10.885],
            [106.96, 10.885],
            [106.96, 11.52],
            [106.35, 11.52],
            [106.54, 11.05],
            [106.54, 10.885],
        ],
    },
    {
        "id": "hcm.suburban",
        "parent_id": "hcm",
        "path": "hcm.suburban",
        "level": "zone",
        "label_vi": "Ngoại thành (Củ Chi · Cần Giờ)",
        "label_en": "Suburban HCMC (Cu Chi & Can Gio)",
        "access_type": "mainland",
        "center": [10.5065, 106.8835],
        # Two polygons supported via multi-polygon list in `polygons`
        "polygon": [
            [106.32, 10.94],
            [106.64, 10.94],
            [106.64, 11.24],
            [106.32, 11.24],
            [106.32, 10.94],
        ],
        "extra_polygons": [
            [
                [106.73, 10.35],
                [107.02, 10.35],
                [107.02, 10.66],
                [106.73, 10.66],
                [106.73, 10.35],
            ]
        ],
    },
    {
        "id": "hcm.core",
        "parent_id": "hcm",
        "path": "hcm.core",
        "level": "zone",
        "label_vi": "Nội thành TP.HCM & TP. Thủ Đức",
        "label_en": "Central HCMC & Thu Duc City",
        "access_type": "mainland",
        "center": [10.7775, 106.6990],
        "polygon": [
            [106.50, 10.64],
            [106.94, 10.64],
            [106.94, 10.91],
            [106.50, 10.91],
            [106.50, 10.64],
        ],
    },
]

GEO_ZONES_BY_ID: dict[str, dict[str, Any]] = {z["id"]: z for z in GEO_ZONES}

# ---------------------------------------------------------------------------
# 2. Controlled Editorial Label Options (Single Source of Truth)
# ---------------------------------------------------------------------------
SPACE_TYPE_OPTIONS: list[dict[str, str]] = [
    {"id": "indoor", "label_vi": "Trong nhà (có mái che)", "label_en": "Indoor"},
    {"id": "semi_indoor", "label_vi": "Bán ngoài trời (đền/chùa)", "label_en": "Semi-indoor"},
    {"id": "outdoor", "label_vi": "Ngoài trời (biển/đồi/phố)", "label_en": "Outdoor"},
]

BEST_TIME_SLOT_OPTIONS: list[dict[str, str]] = [
    {"id": "morning", "label_vi": "Sáng sớm (06–10h)", "label_en": "Morning"},
    {"id": "midday", "label_vi": "Giữa trưa (10–14h)", "label_en": "Midday"},
    {"id": "afternoon", "label_vi": "Buổi chiều (14–17h)", "label_en": "Afternoon"},
    {"id": "sunset", "label_vi": "Hoàng hôn (16h30–18h30)", "label_en": "Sunset"},
    {"id": "evening", "label_vi": "Buổi tối (18–22h)", "label_en": "Evening"},
]

EXPERIENCE_TAG_OPTIONS: list[dict[str, str]] = [
    {"id": "history", "label_vi": "Lịch sử", "label_en": "History"},
    {"id": "architecture", "label_vi": "Kiến trúc", "label_en": "Architecture"},
    {"id": "museum", "label_vi": "Bảo tàng", "label_en": "Museum"},
    {"id": "spiritual", "label_vi": "Tâm linh", "label_en": "Spiritual"},
    {"id": "beach_island", "label_vi": "Biển đảo", "label_en": "Beach & Island"},
    {"id": "nature_eco", "label_vi": "Sinh thái", "label_en": "Nature & Eco"},
    {"id": "photo_checkin", "label_vi": "Check-in đẹp", "label_en": "Photo Spot"},
    {"id": "local_life", "label_vi": "Chợ & Đời sống", "label_en": "Local Life"},
    {"id": "nightlife", "label_vi": "Về đêm", "label_en": "Nightlife"},
]

OPENING_PRESET_OPTIONS: list[dict[str, Any]] = [
    {
        "id": "daytime",
        "label_vi": "Ban ngày liên tục (07:30–17:30)",
        "label_en": "Daytime (07:30–17:30)",
        "windows": [[450, 1050]],
    },
    {
        "id": "museum_split",
        "label_vi": "Bảo tàng có nghỉ trưa (07:30–11:30 & 13:30–17:00)",
        "label_en": "Museum w/ lunch break",
        "windows": [[450, 690], [810, 1020]],
    },
    {
        "id": "temple",
        "label_vi": "Đền chùa (06:00–19:00)",
        "label_en": "Temple (06:00–19:00)",
        "windows": [[360, 1140]],
    },
    {
        "id": "always_open",
        "label_vi": "Mở tự do 24/7 (Biển/Phố đi bộ)",
        "label_en": "Open 24/7",
        "windows": [[0, 1440]],
    },
    {
        "id": "evening_only",
        "label_vi": "Chiều & Tối (16:00–23:00)",
        "label_en": "Evening (16:00–23:00)",
        "windows": [[960, 1380]],
    },
    {
        "id": "custom",
        "label_vi": "Tùy chỉnh theo giờ nhập",
        "label_en": "Custom hours",
        "windows": [[450, 1050]],
    },
]

OPENING_PRESET_WINDOWS: dict[str, list[list[int]]] = {
    opt["id"]: opt["windows"] for opt in OPENING_PRESET_OPTIONS
}

VISIT_DURATION_PRESETS: list[int] = [30, 45, 60, 90, 120, 180]

BUDGET_TIER_OPTIONS: list[dict[str, Any]] = [
    {"id": "free", "label_vi": "Miễn phí (0đ)", "max_vnd": 0},
    {"id": "low", "label_vi": "Tiết kiệm (< 50k)", "max_vnd": 50000},
    {"id": "medium", "label_vi": "Trung bình (50k–150k)", "max_vnd": 150000},
    {"id": "high", "label_vi": "Cao cấp (> 150k)", "max_vnd": 500000},
]

MEAL_SLOT_OPTIONS: list[dict[str, str]] = [
    {"id": "breakfast", "label_vi": "Ăn sáng (06–10h)", "label_en": "Breakfast"},
    {"id": "lunch", "label_vi": "Ăn trưa (11–14h)", "label_en": "Lunch"},
    {"id": "cafe", "label_vi": "Cà phê nghỉ chân", "label_en": "Cafe"},
    {"id": "dinner", "label_vi": "Ăn tối (17h30–21h30)", "label_en": "Dinner"},
]

PRICE_TIER_OPTIONS: list[dict[str, Any]] = [
    {"id": "budget", "label_vi": "Bình dân (< 60k)", "default_vnd": 45000},
    {"id": "moderate", "label_vi": "Phổ thông (60k–150k)", "default_vnd": 100000},
    {"id": "upscale", "label_vi": "Cao cấp (> 150k)", "default_vnd": 250000},
]


# ---------------------------------------------------------------------------
# 3. Point-in-Polygon & Hierarchical Geo-Path Resolution
# ---------------------------------------------------------------------------
def point_in_polygon(lat: float, lng: float, ring: Sequence[Sequence[float]]) -> bool:
    """Ray-casting Point-in-Polygon check on a GeoJSON `[lng, lat]` ring."""
    if not ring or len(ring) < 3:
        return False
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = float(ring[i][0]), float(ring[i][1])
        xj, yj = float(ring[j][0]), float(ring[j][1])
        intersects = ((yi > lat) != (yj > lat)) and (
            lng < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def zone_path_matches(site_zone_path: str, filter_path: Optional[str]) -> bool:
    """Hierarchical prefix check: `hcm` matches `hcm.core`, `hcm.vung_tau`, `hcm.con_dao`, etc."""
    if not filter_path or filter_path in ("all", "vn", "auto"):
        return True
    s = (site_zone_path or "").strip().lower()
    f = filter_path.strip().lower()
    if not s:
        return True
    return s == f or s.startswith(f"{f}.")


def resolve_geo_zone(
    lat: float,
    lng: float,
    city: str = "",
    district: str = "",
) -> dict[str, Any]:
    """Automatically resolve `(destination_id, zone_id, zone_path, access_type)` from GPS + hints."""
    hay = f"{city or ''} {district or ''}".lower()

    # 1. Explicit text disambiguation for tight boundary zones (e.g. Củ Chi vs Bình Dương, Cần Giờ vs Vũng Tàu)
    hint_zone_id: Optional[str] = None
    if "côn đảo" in hay or lat < 9.5:
        hint_zone_id = "hcm.con_dao"
    elif any(
        k in hay
        for k in (
            "vũng tàu",
            "bà rịa",
            "long sơn",
            "long hải",
            "long đất",
            "đất đỏ",
            "phú mỹ",
            "châu đức",
            "hồ tràm",
            "hồ cốc",
            "bình châu",
            "xuyên mộc",
            "lộc an",
            "phước hải",
        )
    ):
        hint_zone_id = "hcm.vung_tau"
    elif any(
        k in hay
        for k in ("bình dương", "thủ dầu một", "thuận an", "dĩ an", "bến cát", "lái thiêu", "tân uyên")
    ):
        hint_zone_id = "hcm.binh_duong"
    elif any(k in hay for k in ("củ chi", "cần giờ", "rừng sác")):
        hint_zone_id = "hcm.suburban"

    chosen_zone: Optional[dict[str, Any]] = GEO_ZONES_BY_ID.get(hint_zone_id) if hint_zone_id else None

    # 2. Geometric Point-in-Polygon across leaf zones (ordered specific -> general)
    if chosen_zone is None:
        leaf_zones = [z for z in GEO_ZONES if z["level"] == "zone"]
        for z in leaf_zones:
            rings: list[Any] = []
            if z.get("polygon"):
                rings.append(z["polygon"])
            if z.get("extra_polygons"):
                rings.extend(z["extra_polygons"])
            if any(point_in_polygon(lat, lng, ring) for ring in rings):
                chosen_zone = z
                break

    # 3. Nearest zone center fallback if point sits slightly offshore/border
    if chosen_zone is None:
        leaf_zones = [z for z in GEO_ZONES if z["level"] == "zone"]
        chosen_zone = min(
            leaf_zones,
            key=lambda z: _haversine_km(lat, lng, float(z["center"][0]), float(z["center"][1])),
        )

    dest_id = str(chosen_zone.get("parent_id") or "hcm")
    dest_node = GEO_ZONES_BY_ID.get(dest_id, GEO_ZONES_BY_ID["hcm"])
    return {
        "destination_id": dest_id,
        "destination_label_vi": dest_node["label_vi"],
        "zone_id": chosen_zone["id"],
        "zone_path": chosen_zone["path"],
        "zone_label_vi": chosen_zone["label_vi"],
        "access_type": chosen_zone["access_type"],
    }


# ---------------------------------------------------------------------------
# 4. Deterministic Parsers & Auto-Enricher for Sites & Restaurants
# ---------------------------------------------------------------------------
_TIME_PAIR_RE = re.compile(r"(\d{1,2})\s*[:hH]\s*(\d{2})\s*[–—\-~]\s*(\d{1,2})\s*[:hH]\s*(\d{2})")


def parse_opening_windows(
    opening_hours: str,
    preset: Optional[str] = None,
) -> tuple[OpeningPreset, list[list[int]]]:
    """Parse free-text opening hours or preset into `[[start_min, end_min], ...]`."""
    if preset and preset in OPENING_PRESET_WINDOWS and preset != "custom":
        return preset, [list(w) for w in OPENING_PRESET_WINDOWS[preset]]  # type: ignore[return-value]

    raw = (opening_hours or "").strip()
    lower = raw.lower()
    if not raw or any(k in lower for k in ("24/7", "24/24", "cả ngày", "tự do", "all day", "open 24")):
        return "always_open", [[0, 1440]]

    matches = _TIME_PAIR_RE.findall(raw)
    windows: list[list[int]] = []
    for h1, m1, h2, m2 in matches:
        start_m = max(0, min(1440, int(h1) * 60 + int(m1)))
        end_m = max(0, min(1440, int(h2) * 60 + int(m2)))
        if end_m <= start_m:
            end_m = 1440
        windows.append([start_m, end_m])

    if not windows:
        return "daytime", [[450, 1050]]

    if len(windows) >= 2:
        return "museum_split", windows
    s0, e0 = windows[0]
    if s0 == 0 and e0 >= 1380:
        return "always_open", [[0, 1440]]
    if s0 >= 900:
        return "evening_only", windows
    if s0 <= 390 and e0 >= 1080:
        return "temple", windows
    return "daytime", windows


def parse_ticket_vnd(ticket_price: str) -> tuple[int, BudgetTier]:
    """Extract average numeric VND ticket cost and standardized budget tier."""
    raw = (ticket_price or "").strip().lower()
    if not raw or any(k in raw for k in ("miễn phí", "free", "tự do", "không thu")):
        # Check if there's also a paid option mentioned like "Miễn phí (cáp treo 200.000đ)"
        nums_all = [int(n.replace(".", "").replace(",", "")) for n in re.findall(r"\d{1,3}(?:[.,]\d{3})+", raw)]
        if not nums_all:
            return 0, "free"
        if "miễn phí" in raw and raw.startswith("miễn phí"):
            return 0, "free"

    nums = [int(n.replace(".", "").replace(",", "")) for n in re.findall(r"\d{1,3}(?:[.,]\d{3})+", raw)]
    if not nums:
        # Handle "50k" shorthand
        k_matches = re.findall(r"(\d+)\s*k\b", raw)
        if k_matches:
            nums = [int(x) * 1000 for x in k_matches]

    if not nums:
        return 0, "free"

    avg_vnd = int(round(sum(nums) / len(nums)))
    if avg_vnd <= 0:
        return 0, "free"
    if avg_vnd < 50_000:
        return avg_vnd, "low"
    if avg_vnd <= 150_000:
        return avg_vnd, "medium"
    return avg_vnd, "high"


def infer_site_tour_meta(
    *,
    site_id: str,
    name_vi: str,
    category: str,
    city: str,
    district: str = "",
    lat: float,
    lng: float,
    opening_hours: str = "",
    ticket_price: str = "",
    explicit_meta: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Build a complete, standardized `tour_meta` dict (preserving any explicit Admin/Editor tags)."""
    explicit = dict(explicit_meta or {})
    hay = f"{site_id} {name_vi} {city} {district}".lower()

    # 1. Hierarchical Geo-Zone (explicit zone_path allowed, else Point-in-Polygon!)
    geo = resolve_geo_zone(lat, lng, city=city, district=district)
    explicit_zone = explicit.get("zone_path") or explicit.get("zone_id")
    if explicit_zone and explicit_zone in GEO_ZONES_BY_ID:
        z_node = GEO_ZONES_BY_ID[explicit_zone]
        dest_id = str(z_node.get("parent_id") or (z_node["id"] if z_node["level"] == "destination" else "hcm"))
        geo = {
            "destination_id": dest_id,
            "destination_label_vi": GEO_ZONES_BY_ID.get(dest_id, GEO_ZONES_BY_ID["hcm"])["label_vi"],
            "zone_id": z_node["id"],
            "zone_path": z_node["path"],
            "zone_label_vi": z_node["label_vi"],
            "access_type": z_node["access_type"],
        }

    # 2. Space Type (indoor / semi_indoor / outdoor)
    is_beach_or_nature = any(
        k in hay
        for k in (
            "bãi ",
            "biển",
            "hải đăng",
            "đồi ",
            "núi ",
            "đèo ",
            "rừng ",
            "vườn quốc gia",
            "công viên",
            "phố đi bộ",
            "hẻm ",
            "bến bạch đằng",
            "cầu ánh sao",
            "hồ đá xanh",
            "hồ tràm",
            "hồ cốc",
            "tháp tam thắng",
            "marina",
            "mũi nghinh phong",
            "hòn bà",
            "tượng chúa",
            "bình châu",
        )
    )
    is_indoor_building = category in ("museum", "imperial") or any(
        k in hay
        for k in (
            "bảo tàng",
            "dinh ",
            "bưu điện",
            "nhà hát",
            "nhà thờ",
            "nhà cổ",
            "chợ bến thành",
            "chợ bình tây",
            "nhà tù",
            "bitexco",
            "landmark",
            "hội trường",
        )
    )
    if explicit.get("space_type") in ("indoor", "semi_indoor", "outdoor"):
        space_type: SpaceType = explicit["space_type"]
    elif is_beach_or_nature and not is_indoor_building:
        space_type = "outdoor"
    elif is_indoor_building:
        space_type = "indoor"
    elif category == "temple" or any(k in hay for k in ("chùa", "đền", "miếu", "lăng", "tu viện", "hội quán", "đình")):
        space_type = "semi_indoor"
    else:
        space_type = "outdoor"

    # 3. Best Time Slots
    if isinstance(explicit.get("best_time_slots"), list) and explicit["best_time_slots"]:
        best_slots = [s for s in explicit["best_time_slots"] if s in ("morning", "midday", "afternoon", "sunset", "evening")]
    else:
        best_slots = []
        if any(k in hay for k in ("bãi ", "biển", "đồi ", "hải đăng", "mũi ", "đèo ", "tháp tam thắng", "cầu ánh sao", "bến bạch đằng", "hẻm 107")):
            best_slots = ["morning", "sunset"]
        elif any(k in hay for k in ("phố đi bộ", "chợ đêm", "hồ thị kỷ", "bitexco", "landmark", "nhà hát")):
            best_slots = ["afternoon", "sunset", "evening"]
        elif space_type == "indoor":
            best_slots = ["morning", "midday", "afternoon"]
        elif space_type == "semi_indoor":
            best_slots = ["morning", "afternoon"]
        else:
            best_slots = ["morning", "afternoon"]

    # 4. Experience Tags
    if isinstance(explicit.get("experience_tags"), list) and explicit["experience_tags"]:
        exp_tags = list(dict.fromkeys(str(t) for t in explicit["experience_tags"]))
    else:
        tags: list[str] = []
        if category == "museum" or "bảo tàng" in hay:
            tags.extend(["museum", "history"])
        if category == "imperial" or any(k in hay for k in ("dinh ", "nhà hát", "bưu điện", "nhà thờ", "nhà cổ", "bạch dinh", "ubnd")):
            tags.extend(["architecture", "history"])
        if category == "temple" or any(k in hay for k in ("chùa", "đền", "miếu", "lăng", "tu viện", "đức mẹ", "tượng chúa", "hội quán", "đình")):
            tags.append("spiritual")
        if any(k in hay for k in ("địa đạo", "nhà tù", "nghĩa trang", "bến nhà rồng", "bến lộc an", "minh đạm", "chiến tích", "biệt động", "võ thị sáu")):
            tags.append("history")
        if any(k in hay for k in ("bãi ", "biển", "hòn ", "côn đảo", "mũi ", "hồ tràm", "hồ cốc", "marina", "đèo nước ngọt")):
            tags.extend(["beach_island", "photo_checkin"])
        if any(k in hay for k in ("rừng ", "vườn quốc gia", "sinh quyển", "núi ", "hồ đá xanh", "suối ", "bình châu", "cừu")):
            tags.extend(["nature_eco", "photo_checkin"])
        if any(k in hay for k in ("chợ ", "làng ", "hẻm ", "đường sách", "xóm lưới")):
            tags.append("local_life")
        if any(k in hay for k in ("phố đi bộ", "chợ đêm", "hồ thị kỷ", "cầu ánh sao", "bitexco", "landmark")):
            tags.extend(["nightlife", "photo_checkin"])
        if any(k in hay for k in ("đồi con heo", "hẻm 107", "hải đăng", "tháp tam thắng", "nhà thờ tân định", "bưu điện")):
            tags.append("photo_checkin")
        if not tags:
            tags = ["history", "architecture"]
        exp_tags = list(dict.fromkeys(tags))[:4]

    # 5. Opening Windows & Visit Duration
    opening_preset, opening_windows = parse_opening_windows(
        opening_hours,
        preset=explicit.get("opening_preset"),
    )

    if isinstance(explicit.get("recommended_visit_minutes"), (int, float)) and explicit["recommended_visit_minutes"] >= 15:
        visit_mins = int(explicit["recommended_visit_minutes"])
    elif any(k in hay for k in ("đại nam", "địa đạo củ chi", "rừng sác", "vườn quốc gia", "bình châu", "hồ tràm")):
        visit_mins = 120
    elif category in ("museum", "imperial") or any(k in hay for k in ("bảo tàng", "dinh độc lập", "nhà tù côn đảo", "bạch dinh", "tượng chúa")):
        visit_mins = 75
    elif any(k in hay for k in ("hẻm ", "cầu mống", "hồ con rùa", "tháp tam thắng", "bưu điện", "hòn bà", "nhà thờ")):
        visit_mins = 35
    else:
        visit_mins = 50

    # 6. Ticket Cost & Budget Tier
    parsed_vnd, parsed_tier = parse_ticket_vnd(ticket_price)
    ticket_vnd = int(explicit["ticket_vnd"]) if isinstance(explicit.get("ticket_vnd"), (int, float)) else parsed_vnd
    budget_tier: BudgetTier = (
        explicit["budget_tier"]
        if explicit.get("budget_tier") in ("free", "low", "medium", "high")
        else parsed_tier
    )

    return {
        "destination_id": geo["destination_id"],
        "zone_id": geo["zone_id"],
        "zone_path": geo["zone_path"],
        "zone_label_vi": geo["zone_label_vi"],
        "access_type": geo["access_type"],
        "space_type": space_type,
        "best_time_slots": best_slots,
        "experience_tags": exp_tags,
        "opening_preset": opening_preset,
        "opening_windows": opening_windows,
        "recommended_visit_minutes": visit_mins,
        "ticket_vnd": ticket_vnd,
        "budget_tier": budget_tier,
    }


def infer_restaurant_meal_slots(
    name: str,
    cuisine: str = "",
    open_hours: str = "",
    specialty_dishes: Optional[list[str]] = None,
) -> list[MealSlot]:
    """Infer standardized `meal_slots` (`breakfast | lunch | cafe | dinner`) for any restaurant."""
    dishes_str = " ".join(specialty_dishes or [])
    hay = f"{name} {cuisine} {dishes_str}".lower()
    slots: list[MealSlot] = []
    if any(k in hay for k in ("cà phê", "cafe", "coffee", "trà ", "tea", "bánh ngọt", "bakery", "kem ", "chè ")):
        slots.append("cafe")
    if any(k in hay for k in ("phở", "bún", "hủ tiếu", "bánh mì", "xôi", "cháo", "bánh cuốn", "bánh khọt", "bánh căn", "điểm tâm", "sáng")):
        slots.append("breakfast")
    if any(k in hay for k in ("cơm", "phở", "bún", "hải sản", "lẩu", "nướng", "bánh xèo", "bánh khọt", "gỏi", "ốc", "quán", "nhà hàng", "ẩm thực", "việt", "hoa", "chay")):
        slots.extend(["lunch", "dinner"])

    if not slots:
        slots = ["lunch", "dinner"]
    # Also respect opening hours
    _, windows = parse_opening_windows(open_hours)
    if windows:
        s0, e0 = windows[0]
        if s0 <= 540 and "breakfast" not in slots and "cafe" not in slots:
            slots.append("breakfast")
        if e0 >= 1140 and "dinner" not in slots and "cafe" not in slots:
            slots.append("dinner")
    return list(dict.fromkeys(slots))  # type: ignore[return-value]


def infer_restaurant_price_vnd(price_range: str) -> tuple[int, PriceTier]:
    """Extract average per-person dining cost in VND and standardized price tier."""
    raw = (price_range or "").lower()
    nums = [int(n.replace(".", "").replace(",", "")) for n in re.findall(r"\d{1,3}(?:[.,]\d{3})+", raw)]
    if not nums:
        k_matches = re.findall(r"(\d+)\s*k\b", raw)
        if k_matches:
            nums = [int(x) * 1000 for x in k_matches]
    avg_vnd = int(round(sum(nums) / len(nums))) if nums else 85_000
    if avg_vnd < 60_000:
        return avg_vnd, "budget"
    if avg_vnd <= 150_000:
        return avg_vnd, "moderate"
    return avg_vnd, "upscale"


def extract_tour_meta_from_site(site: Any) -> dict[str, Any]:
    """Extract & enrich standardized `tour_meta` from an ORM `HeritageSite` or dict."""
    if isinstance(site, dict):
        translations = site.get("translations") or {}
        site_id = str(site.get("id") or "")
        city = str(site.get("city") or "")
        district = str(site.get("district") or "")
        lat = float(site.get("lat") or 10.7775)
        lng = float(site.get("lng") or 106.699)
        category = str(site.get("category") or "monument")
        ticket_price = str(site.get("ticket_price") or "")
        explicit = site.get("tour_meta") or (translations.get(TOUR_META_KEY) if isinstance(translations, dict) else None)
    else:
        translations = getattr(site, "translations", None) or {}
        site_id = str(getattr(site, "id", ""))
        city = str(getattr(site, "city", ""))
        district = str(getattr(site, "district", "") or "")
        lat = float(getattr(site, "lat", 10.7775))
        lng = float(getattr(site, "lng", 106.699))
        category = str(getattr(site, "category", "monument"))
        ticket_price = str(getattr(site, "ticket_price", "") or "")
        explicit = translations.get(TOUR_META_KEY) if isinstance(translations, dict) else None

    vi_loc = translations.get("vi") if isinstance(translations, dict) else {}
    name_vi = str(vi_loc.get("name") or site_id) if isinstance(vi_loc, dict) else site_id
    opening_hours = str(vi_loc.get("openingHours") or "") if isinstance(vi_loc, dict) else ""

    return infer_site_tour_meta(
        site_id=site_id,
        name_vi=name_vi,
        category=category,
        city=city,
        district=district,
        lat=lat,
        lng=lng,
        opening_hours=opening_hours,
        ticket_price=ticket_price,
        explicit_meta=explicit if isinstance(explicit, dict) else None,
    )


def merge_tour_meta_into_translations(
    translations: dict[str, Any],
    tour_meta: dict[str, Any],
) -> dict[str, Any]:
    """Store `_tour_meta` cleanly inside `HeritageSite.translations` JSON (zero schema break)."""
    merged = dict(translations or {})
    merged[TOUR_META_KEY] = dict(tour_meta)
    return merged


def strip_internal_keys_from_translations(translations: dict[str, Any]) -> dict[str, Any]:
    """Return clean language-only translations dict without internal `_tour_meta` key."""
    return {k: v for k, v in (translations or {}).items() if not str(k).startswith("_")}


def get_taxonomy_catalog() -> dict[str, Any]:
    """Return full hierarchical Geo-Zones & editorial label taxonomy for Mobile Admin/Editor UI."""
    return {
        "version": "1.0",
        "geo_zones": [
            {
                "id": z["id"],
                "parent_id": z["parent_id"],
                "path": z["path"],
                "level": z["level"],
                "label_vi": z["label_vi"],
                "label_en": z["label_en"],
                "access_type": z["access_type"],
                "center": z["center"],
            }
            for z in GEO_ZONES
        ],
        "space_types": SPACE_TYPE_OPTIONS,
        "best_time_slots": BEST_TIME_SLOT_OPTIONS,
        "experience_tags": EXPERIENCE_TAG_OPTIONS,
        "opening_presets": OPENING_PRESET_OPTIONS,
        "visit_duration_presets": VISIT_DURATION_PRESETS,
        "budget_tiers": BUDGET_TIER_OPTIONS,
        "meal_slots": MEAL_SLOT_OPTIONS,
        "price_tiers": PRICE_TIER_OPTIONS,
    }
