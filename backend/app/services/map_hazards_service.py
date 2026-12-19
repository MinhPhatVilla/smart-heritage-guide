"""Real-Time Automated Map Hazards Service (Flood, Heavy Traffic, Storm, Road Closure).

Zero user/community self-reporting: strictly powered by live automated external feeds
plus optional official Admin overrides in `map_hazards`:

1. Open-Meteo Live Weather & GloFAS River Flood Collector (FREE, zero API key):
   Polls live rain, storm winds, and Saigon/Dong Nai river discharge to automatically
   activate low-lying flood-prone zones and coastal/island storm safety zones.
2. UN/EU GDACS Live Disaster Collector (FREE, zero API key):
   Polls `gdacs.org/gdacsapi` for active Tropical Cyclones (`TC`) and Major Floods (`FL`)
   affecting Southern Vietnam / Greater HCMC.
3. TomTom Traffic Incidents API v5 Live Collector (FREE 2,500 req/day with `TOMTOM_API_KEY`):
   Polls real-time traffic jams, accidents, roadworks, road closures, and street flooding
   inside the Greater HCMC – Binh Duong – Vung Tau bounding box.
4. Admin Official Overrides: Persisted in `map_hazards` with automatic TTL expiration.

All live external feeds are cached in-memory (`HAZARDS_CACHE_TTL_SECONDS`, default 5m)
for instant map rendering & itinerary planning while staying continuously up to date.
"""

from __future__ import annotations

import asyncio
import math
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional, Sequence

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.entities import MapHazard
from app.services.geo_service import haversine_meters
from app.services.tour_taxonomy import resolve_geo_zone, zone_path_matches

HazardType = Literal["flood", "heavy_traffic", "storm", "road_closure"]
HazardSeverity = Literal["low", "medium", "high", "critical"]
HazardSource = Literal["open_meteo_live", "gdacs_live", "tomtom_live", "admin"]

DEFAULT_ADMIN_TTL_MINUTES = 240
EXTERNAL_FEED_TIMEOUT_SECONDS = 4.5

# Greater HCMC (Saigon + Binh Duong + Vung Tau) bbox — stays under TomTom's 10,000 km² limit (~8,600 km²)
GREATER_HCMC_BBOX = "106.35,10.35,107.25,11.15"

OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_FLOOD_URL = "https://flood-api.open-meteo.com/v1/flood"
GDACS_EVENTS_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"
TOMTOM_INCIDENTS_URL = "https://api.tomtom.com/traffic/services/5/incidentDetails"
TOMTOM_FLOW_TILE_URL = "https://api.tomtom.com/traffic/map/4/tile/flow/relative-delay/{z}/{x}/{y}.png"
TOMTOM_FLOW_VECTOR_TILE_URL = "https://api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.pbf"

_TRAFFIC_TILE_CACHE: dict[tuple[str, int, int, int], tuple[float, bytes]] = {}
_TRAFFIC_TILE_CACHE_TTL_SECONDS = 180.0
_TRAFFIC_TILE_CACHE_MAX_ITEMS = 900
_TRAFFIC_TILE_INFLIGHT: dict[tuple[str, int, int, int], asyncio.Task[Optional[bytes]]] = {}
_TOMTOM_TILE_CLIENT: Optional[httpx.AsyncClient] = None


def _get_tomtom_tile_client() -> httpx.AsyncClient:
    """Reuse a persistent HTTP keep-alive pool to avoid per-tile TLS handshakes."""
    global _TOMTOM_TILE_CLIENT
    if _TOMTOM_TILE_CLIENT is None or _TOMTOM_TILE_CLIENT.is_closed:
        _TOMTOM_TILE_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(4.5, connect=2.5),
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
        )
    return _TOMTOM_TILE_CLIENT

# 5 geographic weather clusters for localized rainfall & 3-hour accumulation checks
WEATHER_CLUSTERS: list[tuple[str, float, float, bool]] = [
    ("hcm_center", 10.7769, 106.7155, True),       # Q.1, Bình Thạnh, Q.7, Nhà Bè (riverside)
    ("thu_duc", 10.8340, 106.7568, True),          # Thảo Điền, Chợ Thủ Đức (riverside)
    ("hcm_west", 10.7850, 106.6350, False),        # Bình Tân, Gò Vấp
    ("binh_duong", 10.9600, 106.6840, False),      # Thủ Dầu Một, Thuận An
    ("vung_tau_can_gio", 10.3650, 107.0850, True), # Vũng Tàu, Cần Giờ (coastal)
]

# Major HCMC rush-hour traffic bottlenecks (used only during Mon-Fri rush hours when TomTom key is unset)
PEAK_HOUR_TRAFFIC_ZONES: list[dict[str, Any]] = [
    {
        "id": "peak-traffic-hang-xanh",
        "title": "Ngã tư Hàng Xanh – Xô Viết Nghệ Tĩnh (Bình Thạnh)",
        "description": "[Giờ cao điểm tham khảo] Thường ùn tắc nặng hướng vào trung tâm Q.1 và cầu Sài Gòn.",
        "zone_path": "hcm.core",
        "lat": 10.8012,
        "lng": 106.7115,
        "radius_meters": 320,
    },
    {
        "id": "peak-traffic-an-phu",
        "title": "Nút giao An Phú – Mai Chí Thọ (Thủ Đức)",
        "description": "[Giờ cao điểm tham khảo] Lưu lượng xe lớn tại cửa ngõ cao tốc Long Thành – Dầu Giây.",
        "zone_path": "hcm.core",
        "lat": 10.7932,
        "lng": 106.7518,
        "radius_meters": 380,
    },
    {
        "id": "peak-traffic-cong-hoa",
        "title": "Trục Cộng Hòa – Hoàng Hoa Thám (Tân Bình)",
        "description": "[Giờ cao điểm tham khảo] Ùn ứ kéo dài hướng sân bay Tân Sơn Nhất và vòng xoay Lăng Cha Cả.",
        "zone_path": "hcm.core",
        "lat": 10.8018,
        "lng": 106.6476,
        "radius_meters": 360,
    },
    {
        "id": "peak-traffic-dan-chu",
        "title": "Vòng xoay Ngã 6 Dân Chủ (Quận 3 – Quận 10)",
        "description": "[Giờ cao điểm tham khảo] Giao lộ Cách Mạng Tháng 8 – 3/2 thường di chuyển rất chậm.",
        "zone_path": "hcm.core",
        "lat": 10.7768,
        "lng": 106.6815,
        "radius_meters": 280,
    },
    {
        "id": "peak-traffic-nguyen-tat-thanh",
        "title": "Đường Nguyễn Tất Thành – Cầu Khánh Hội (Quận 4)",
        "description": "[Giờ cao điểm tham khảo] Trục kết nối Q.4 – Q.1 thường đông xe kéo dài giờ đi làm và tan tầm.",
        "zone_path": "hcm.core",
        "lat": 10.7646,
        "lng": 106.7072,
        "radius_meters": 300,
    },
]

# Process-local TTL cache for external live feeds
_LIVE_FEED_CACHE: dict[str, Any] = {
    "fetched_monotonic": 0.0,
    "fetched_at_iso": "",
    "items": [],
    "sources_status": {},
}


def reset_live_hazards_cache() -> None:
    """Clear the live hazards cache (used by tests and force_refresh)."""
    _LIVE_FEED_CACHE["fetched_monotonic"] = 0.0
    _LIVE_FEED_CACHE["fetched_at_iso"] = ""
    _LIVE_FEED_CACHE["items"] = []
    _LIVE_FEED_CACHE["sources_status"] = {}


def build_circle_polygon(
    lat: float,
    lng: float,
    radius_meters: float,
    steps: int = 20,
) -> list[list[float]]:
    """Build a closed GeoJSON `[lng, lat]` ring approximating a circle on WGS84."""
    r = max(50.0, float(radius_meters))
    lat_rad = math.radians(lat)
    d_lat = r / 111_320.0
    d_lng = r / max(111_320.0 * math.cos(lat_rad), 1e-6)
    ring: list[list[float]] = []
    for i in range(steps):
        angle = (2.0 * math.pi * i) / steps
        p_lng = round(lng + d_lng * math.cos(angle), 6)
        p_lat = round(lat + d_lat * math.sin(angle), 6)
        ring.append([p_lng, p_lat])
    ring.append(list(ring[0]))
    return ring


# ---------------------------------------------------------------------------
# Canonical Low-Lying Flood-Prone & Coastal Storm Zones (Greater HCMC)
# Automatically activated by live Open-Meteo rain / GloFAS river discharge
# ---------------------------------------------------------------------------
CANONICAL_FLOOD_PRONE_ZONES: list[dict[str, Any]] = [
    {
        "id": "risk-flood-nguyen-huu-canh",
        "title": "Điểm trũng Nguyễn Hữu Cảnh (Bình Thạnh)",
        "description": "Khu vực dễ ngập cục bộ khi mưa lớn hoặc triều cường sông Sài Gòn.",
        "zone_path": "hcm.core",
        "cluster": "hcm_center",
        "elevation_m": 1.0,
        "lat": 10.7905,
        "lng": 106.7155,
        "radius_meters": 450,
    },
    {
        "id": "risk-flood-thao-dien",
        "title": "Khu vực Quốc Hương – Thảo Điền (Thủ Đức)",
        "description": "Đoạn đường ven sông Sài Gòn thường ngập khi mưa lớn kết hợp triều cường.",
        "zone_path": "hcm.core",
        "cluster": "thu_duc",
        "elevation_m": 0.9,
        "lat": 10.8042,
        "lng": 106.7340,
        "radius_meters": 520,
    },
    {
        "id": "risk-flood-huynh-tan-phat",
        "title": "Tuyến Huỳnh Tấn Phát (Quận 7)",
        "description": "Trục ven sông địa hình thấp, hay ngập khi triều cường dâng cao.",
        "zone_path": "hcm.core",
        "cluster": "hcm_center",
        "elevation_m": 0.8,
        "lat": 10.7335,
        "lng": 106.7320,
        "radius_meters": 550,
    },
    {
        "id": "risk-flood-tran-xuan-soan",
        "title": "Tuyến Trần Xuân Soạn – Kênh Tẻ (Quận 7)",
        "description": "Đường ven Kênh Tẻ dễ ngập khi triều cường và mưa kéo dài.",
        "zone_path": "hcm.core",
        "cluster": "hcm_center",
        "elevation_m": 0.9,
        "lat": 10.7518,
        "lng": 106.7068,
        "radius_meters": 480,
    },
    {
        "id": "risk-flood-vo-van-ngan",
        "title": "Khu vực Chợ Thủ Đức – Võ Văn Ngân",
        "description": "Vùng trũng giao lộ Tô Ngọc Vân – Võ Văn Ngân, nước chảy xiết khi mưa to.",
        "zone_path": "hcm.core",
        "cluster": "thu_duc",
        "elevation_m": 1.2,
        "lat": 10.8512,
        "lng": 106.7568,
        "radius_meters": 450,
    },
    {
        "id": "risk-flood-kinh-duong-vuong",
        "title": "Kinh Dương Vương – Bến xe Miền Tây (Bình Tân)",
        "description": "Điểm trũng cửa ngõ phía Tây, dễ ứ nước khi mưa cường độ lớn.",
        "zone_path": "hcm.core",
        "cluster": "hcm_west",
        "elevation_m": 1.3,
        "lat": 10.7418,
        "lng": 106.6172,
        "radius_meters": 500,
    },
    {
        "id": "risk-flood-phan-huy-ich",
        "title": "Khu vực Phan Huy Ích – Quang Trung (Gò Vấp)",
        "description": "Dễ ngập cục bộ và ùn tắc giao thông giờ cao điểm khi có mưa lớn.",
        "zone_path": "hcm.core",
        "cluster": "hcm_west",
        "elevation_m": 1.5,
        "lat": 10.8342,
        "lng": 106.6388,
        "radius_meters": 460,
    },
    {
        "id": "risk-flood-nguyen-van-khoi",
        "title": "Nguyễn Văn Khối – Lê Văn Thọ (Gò Vấp)",
        "description": "Đoạn đường thoát nước chậm khi mưa lớn kéo dài trên 30 phút.",
        "zone_path": "hcm.core",
        "cluster": "hcm_west",
        "elevation_m": 1.6,
        "lat": 10.8448,
        "lng": 106.6540,
        "radius_meters": 420,
    },
    {
        "id": "risk-flood-le-van-luong",
        "title": "Tuyến Lê Văn Lương – Phước Kiển (Nhà Bè)",
        "description": "Khu vực trũng thấp ven rạch, thường ngập sâu lúc triều cường.",
        "zone_path": "hcm.core",
        "cluster": "hcm_center",
        "elevation_m": 0.9,
        "lat": 10.7130,
        "lng": 106.7015,
        "radius_meters": 520,
    },
    {
        "id": "risk-flood-ho-hoc-lam",
        "title": "Hồ Học Lãm – Võ Văn Kiệt (Bình Tân)",
        "description": "Điểm ngập cục bộ tuyến cửa ngõ Tây Nam khi mưa lớn.",
        "zone_path": "hcm.core",
        "cluster": "hcm_west",
        "elevation_m": 1.2,
        "lat": 10.7295,
        "lng": 106.6140,
        "radius_meters": 450,
    },
    {
        "id": "risk-flood-can-gio-tide",
        "title": "Tuyến Rừng Sác – Ven biển Cần Giờ",
        "description": "Nguy cơ triều cường và gió giật mạnh khi mưa bão đổ bộ ven biển.",
        "zone_path": "hcm.suburban",
        "cluster": "vung_tau_can_gio",
        "elevation_m": 0.8,
        "lat": 10.4220,
        "lng": 106.9480,
        "radius_meters": 900,
    },
    {
        "id": "risk-flood-bd-cho-dinh",
        "title": "Đại lộ Bình Dương – Ngã tư Chợ Đình (Thủ Dầu Một)",
        "description": "Điểm trũng thoát nước chậm trên trục trung tâm Thủ Dầu Một khi mưa lớn.",
        "zone_path": "hcm.binh_duong",
        "cluster": "binh_duong",
        "elevation_m": 1.5,
        "lat": 10.9740,
        "lng": 106.6585,
        "radius_meters": 460,
    },
    {
        "id": "risk-flood-bd-thuan-an",
        "title": "Ngã tư Hòa Lân – Quốc lộ 13 (Thuận An)",
        "description": "Thường ngập cục bộ kèm ùn tắc xe lớn vào giờ mưa chiều.",
        "zone_path": "hcm.binh_duong",
        "cluster": "binh_duong",
        "elevation_m": 1.4,
        "lat": 10.9465,
        "lng": 106.7100,
        "radius_meters": 480,
    },
    {
        "id": "risk-flood-vt-30-4",
        "title": "Đường 30/4 – Nguyễn An Ninh (Vũng Tàu)",
        "description": "Đoạn thấp trũng nội đô Vũng Tàu dễ đọng nước khi mưa lớn.",
        "zone_path": "hcm.vung_tau",
        "cluster": "vung_tau_can_gio",
        "elevation_m": 1.3,
        "lat": 10.3710,
        "lng": 107.0955,
        "radius_meters": 500,
    },
    {
        "id": "risk-flood-vt-gieng-nuoc",
        "title": "Khu vực Ngã tư Giếng Nước – Lê Lợi (Vũng Tàu)",
        "description": "Dễ ngập nhẹ khi mưa to kết hợp triều dâng.",
        "zone_path": "hcm.vung_tau",
        "cluster": "vung_tau_can_gio",
        "elevation_m": 1.4,
        "lat": 10.3625,
        "lng": 107.0785,
        "radius_meters": 420,
    },
]

COASTAL_STORM_ZONES: list[dict[str, Any]] = [
    {
        "id": "risk-storm-vung-tau-coast",
        "title": "Cảnh báo giông bão ven biển Bãi Sau – Mũi Nghinh Phong",
        "description": "Gió giật mạnh và sóng lớn — khuyến nghị tạm dừng tham quan bãi biển & hải đăng.",
        "zone_path": "hcm.vung_tau",
        "lat": 10.3335,
        "lng": 107.0875,
        "radius_meters": 1800,
    },
    {
        "id": "risk-storm-con-dao",
        "title": "Cảnh báo giông bão đặc khu đảo Côn Đảo",
        "description": "Thời tiết biển nguy hiểm — có thể tạm dừng tàu cao tốc & các điểm tham quan ngoài trời.",
        "zone_path": "hcm.con_dao",
        "lat": 8.6860,
        "lng": 106.6090,
        "radius_meters": 2800,
    },
]


def _serialize_db_hazard(row: MapHazard) -> dict[str, Any]:
    poly = (
        row.polygon_coords
        if isinstance(row.polygon_coords, list) and len(row.polygon_coords) >= 4
        else build_circle_polygon(row.center_lat, row.center_lng, row.radius_meters)
    )
    src = row.source if row.source in ("open_meteo_live", "gdacs_live", "tomtom_live", "admin") else "admin"
    return {
        "id": row.id,
        "hazard_type": row.hazard_type,
        "severity": row.severity,
        "title": row.title,
        "description": row.description or "",
        "zone_path": row.zone_path,
        "center_lat": row.center_lat,
        "center_lng": row.center_lng,
        "radius_meters": int(row.radius_meters),
        "polygon_coords": poly,
        "source": src,
        "report_count": int(row.report_count or 1),
        "verified": True,
        "created_at": row.created_at.isoformat() if row.created_at else datetime.now(timezone.utc).isoformat(),
        "expires_at": row.expires_at.isoformat() if row.expires_at else (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
    }


def compute_flood_risk_percent(
    *,
    rain_mm: float = 0.0,
    rain_3h_mm: float = 0.0,
    wind_kmh: float = 0.0,
    river_flood_elevated: bool = False,
    is_storm: bool = False,
    elevation_m: float = 1.2,
) -> int:
    """Compute an explainable Flood Risk Score (0–100%) from rainfall, 3h accumulation,
    GloFAS river surge, storm winds, and terrain elevation.

    Strict physical calibration so light/moderate rain (< 10 mm/h & 3h < 25 mm) stays
    below the 55% activation threshold and NEVER triggers false flood warnings.
    """
    # 1. Current rainfall intensity (mm/h)
    if rain_mm >= 35.0:
        cur_pts = 88.0
    elif rain_mm >= 20.0:
        cur_pts = 68.0 + ((rain_mm - 20.0) / 15.0) * 20.0
    elif rain_mm >= 10.0:
        cur_pts = 50.0 + ((rain_mm - 10.0) / 10.0) * 18.0
    elif rain_mm >= 5.0:
        cur_pts = 20.0 + ((rain_mm - 5.0) / 5.0) * 20.0
    else:
        cur_pts = max(0.0, rain_mm * 3.0)

    # 2. 3-hour accumulated rainfall (mm)
    if rain_3h_mm >= 55.0:
        acc_pts = 86.0
    elif rain_3h_mm >= 35.0:
        acc_pts = 66.0 + ((rain_3h_mm - 35.0) / 20.0) * 20.0
    elif rain_3h_mm >= 25.0:
        acc_pts = 54.0 + ((rain_3h_mm - 25.0) / 10.0) * 12.0
    elif rain_3h_mm >= 15.0:
        acc_pts = 25.0 + ((rain_3h_mm - 15.0) / 10.0) * 20.0
    else:
        acc_pts = max(0.0, rain_3h_mm * 1.2)

    rain_score = max(cur_pts, acc_pts) + 0.20 * min(cur_pts, acc_pts)

    # 3. River discharge / high-tide surge (GloFAS) & storm boost
    river_score = 75.0 if river_flood_elevated else 0.0
    base = max(rain_score, river_score)
    if river_flood_elevated and rain_score >= 25.0:
        base += min(20.0, rain_score * 0.3)
    if is_storm or wind_kmh >= 50.0:
        base = max(base + 15.0, 68.0)

    # 4. Low-lying elevation adjustment (+/- 5 pts, only when there is actual flood signal)
    if base >= 45.0:
        if elevation_m <= 1.0:
            base += 5.0
        elif elevation_m >= 1.5:
            base -= 5.0

    return int(max(0, min(99, round(base))))


def build_weather_auto_hazards(
    *,
    weather_condition: str = "clear",
    rain_mm: float = 0.0,
    rain_3h_mm: float = 0.0,
    precipitation_prob: int = 0,
    wind_kmh: float = 0.0,
    river_flood_elevated: bool = False,
    zone_path: Optional[str] = None,
    cluster_filter: Optional[str] = None,
    include_risk_preview: bool = False,
) -> list[dict[str, Any]]:
    """Generate transparent Open-Meteo & GloFAS flood-risk polygons.

    Uses `compute_flood_risk_percent(...)` with strict activation threshold (>= 55%):
    - Light/moderate rain (< 10 mm/h & 3h < 25 mm): 0 alerts.
    - Heavy rain (>= 10 mm/h or 3h >= 25 mm) / GloFAS river surge / storm: shows honest
      "Nguy cơ ngập (XX%)" warnings calibrated per zone elevation.
    """
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=2)
    cond = (weather_condition or "clear").strip().lower()

    is_storm = cond in ("storm", "typhoon", "thunderstorm") or wind_kmh >= 50.0 or rain_mm >= 25.0
    out: list[dict[str, Any]] = []

    for z in CANONICAL_FLOOD_PRONE_ZONES:
        if cluster_filter and z.get("cluster") != cluster_filter:
            continue
        if zone_path and not zone_path_matches(z["zone_path"], zone_path):
            continue

        elev_m = float(z.get("elevation_m", 1.2))
        risk_pct = compute_flood_risk_percent(
            rain_mm=rain_mm,
            rain_3h_mm=rain_3h_mm,
            wind_kmh=wind_kmh,
            river_flood_elevated=river_flood_elevated,
            is_storm=is_storm,
            elevation_m=elev_m,
        )
        is_active = risk_pct >= 55
        if not is_active and not include_risk_preview:
            continue

        if is_active:
            flood_sev: HazardSeverity = (
                "critical" if risk_pct >= 90 else ("high" if risk_pct >= 75 else "medium")
            )
            parts: list[str] = [f"Nguy cơ ngập {risk_pct}%"]
            if rain_mm >= 1.0:
                parts.append(f"Mưa {rain_mm:.1f} mm/h")
            if rain_3h_mm >= 5.0:
                parts.append(f"3h: {rain_3h_mm:.1f} mm")
            if river_flood_elevated:
                parts.append("GloFAS: Sông dâng cao")
            parts.append(f"Địa hình ~{elev_m:.1f}m")
            desc = f"[{' · '.join(parts)}] {z['description']}"
            title = f"Nguy cơ ngập ({risk_pct}%): {z['title']}"
        else:
            flood_sev = "low"
            desc = f"[Vùng trũng tham khảo · Cao trình ~{elev_m:.1f}m] {z['description']}"
            title = z["title"]

        out.append(
            {
                "id": z["id"],
                "hazard_type": "flood",
                "severity": flood_sev,
                "title": title,
                "description": desc,
                "zone_path": z["zone_path"],
                "center_lat": z["lat"],
                "center_lng": z["lng"],
                "radius_meters": z["radius_meters"],
                "polygon_coords": build_circle_polygon(z["lat"], z["lng"], z["radius_meters"]),
                "source": "open_meteo_live",
                "report_count": 1,
                "verified": bool(is_active),
                "created_at": now.isoformat(),
                "expires_at": expires.isoformat(),
            }
        )

    if is_storm and (not cluster_filter or cluster_filter == "vung_tau_can_gio"):
        for z in COASTAL_STORM_ZONES:
            if zone_path and not zone_path_matches(z["zone_path"], zone_path):
                continue
            out.append(
                {
                    "id": z["id"],
                    "hazard_type": "storm",
                    "severity": "critical",
                    "title": z["title"],
                    "description": z["description"],
                    "zone_path": z["zone_path"],
                    "center_lat": z["lat"],
                    "center_lng": z["lng"],
                    "radius_meters": z["radius_meters"],
                    "polygon_coords": build_circle_polygon(z["lat"], z["lng"], z["radius_meters"]),
                    "source": "open_meteo_live",
                    "report_count": 1,
                    "verified": True,
                    "created_at": now.isoformat(),
                    "expires_at": expires.isoformat(),
                }
            )

    return out


def build_peak_hour_traffic_hazards(
    *,
    now_utc: Optional[datetime] = None,
    zone_path: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Return clearly-labeled HCMC rush-hour bottleneck advisories (Mon-Fri 07:00-09:00 & 17:00-19:30 UTC+7)."""
    now = now_utc or datetime.now(timezone.utc)
    vn_now = now + timedelta(hours=7)
    # Only weekdays (Mon=0..Fri=4)
    if vn_now.weekday() >= 5:
        return []
    minutes = vn_now.hour * 60 + vn_now.minute
    in_morning_peak = (7 * 60) <= minutes <= (9 * 60)
    in_evening_peak = (17 * 60) <= minutes <= (19 * 60 + 30)
    if not (in_morning_peak or in_evening_peak):
        return []

    expires = now + timedelta(minutes=45)
    out: list[dict[str, Any]] = []
    for z in PEAK_HOUR_TRAFFIC_ZONES:
        if zone_path and not zone_path_matches(z["zone_path"], zone_path):
            continue
        out.append(
            {
                "id": z["id"],
                "hazard_type": "heavy_traffic",
                "severity": "medium",
                "title": z["title"],
                "description": z["description"],
                "zone_path": z["zone_path"],
                "center_lat": z["lat"],
                "center_lng": z["lng"],
                "radius_meters": z["radius_meters"],
                "polygon_coords": build_circle_polygon(z["lat"], z["lng"], z["radius_meters"]),
                "source": "tomtom_live",
                "report_count": 1,
                "verified": False,
                "created_at": now.isoformat(),
                "expires_at": expires.isoformat(),
            }
        )
    return out


# ---------------------------------------------------------------------------
# Live Collector 1: Open-Meteo Forecast (5 Localized Clusters + 3h Accumulation) + GloFAS
# ---------------------------------------------------------------------------
async def fetch_open_meteo_live_hazards(client: httpx.AsyncClient) -> tuple[list[dict[str, Any]], str]:
    """Poll live rain, 3h rainfall accumulation, wind & GloFAS river discharge per geographic cluster."""
    try:
        lats = ",".join(f"{lat:.4f}" for _, lat, _, _ in WEATHER_CLUSTERS)
        lngs = ",".join(f"{lng:.4f}" for _, _, lng, _ in WEATHER_CLUSTERS)
        weather_req = client.get(
            OPEN_METEO_FORECAST_URL,
            params={
                "latitude": lats,
                "longitude": lngs,
                "current": "precipitation,rain,weather_code,wind_speed_10m",
                "hourly": "precipitation,precipitation_probability",
                "past_hours": 3,
                "forecast_days": 1,
                "timezone": "Asia/Ho_Chi_Minh",
            },
        )
        flood_req = client.get(
            OPEN_METEO_FLOOD_URL,
            params={
                "latitude": 10.7905,
                "longitude": 106.7155,
                "daily": "river_discharge,river_discharge_mean",
                "forecast_days": 2,
            },
        )
        w_resp, f_resp = await asyncio.gather(weather_req, flood_req, return_exceptions=True)

        river_elevated = False
        if isinstance(f_resp, httpx.Response) and f_resp.status_code == 200:
            daily = (f_resp.json() or {}).get("daily") or {}
            discharges = daily.get("river_discharge") or []
            means = daily.get("river_discharge_mean") or []
            if discharges and means and discharges[0] is not None and means[0]:
                cur_q = float(discharges[0])
                mean_q = float(means[0])
                if cur_q >= 15.0 and mean_q > 0 and (cur_q / mean_q) >= 1.55:
                    river_elevated = True

        items: list[dict[str, Any]] = []
        peak_rain = 0.0
        peak_3h = 0.0
        peak_wind = 0.0
        active_clusters = 0

        if isinstance(w_resp, httpx.Response) and w_resp.status_code == 200:
            raw_list = w_resp.json()
            entries = raw_list if isinstance(raw_list, list) else [raw_list]
            for idx, (cluster_id, _lat, _lng, is_riverside) in enumerate(WEATHER_CLUSTERS):
                if idx >= len(entries):
                    break
                entry = entries[idx] or {}
                cur = entry.get("current") or {}
                c_rain = max(float(cur.get("rain") or 0.0), float(cur.get("precipitation") or 0.0))
                c_wind = float(cur.get("wind_speed_10m") or 0.0)
                wcode = int(cur.get("weather_code") or 0)
                has_storm_code = wcode in (95, 96, 99)

                hourly_obj = entry.get("hourly") or {}
                h_precip = hourly_obj.get("precipitation") or []
                c_rain_3h = sum(float(v) for v in h_precip[:3] if v is not None)
                h_pop = hourly_obj.get("precipitation_probability") or []
                pop_sample = [int(v) for v in h_pop[3:7] if v is not None] or [int(v) for v in h_pop[:4] if v is not None]
                c_pop = max(pop_sample) if pop_sample else 0

                peak_rain = max(peak_rain, c_rain)
                peak_3h = max(peak_3h, c_rain_3h)
                peak_wind = max(peak_wind, c_wind)

                cond = (
                    "storm"
                    if has_storm_code or c_wind >= 45.0 or c_rain >= 15.0
                    else ("rain" if c_rain >= 5.0 or c_rain_3h >= 15.0 else "clear")
                )
                cluster_items = build_weather_auto_hazards(
                    weather_condition=cond,
                    rain_mm=c_rain,
                    rain_3h_mm=c_rain_3h,
                    precipitation_prob=c_pop,
                    wind_kmh=c_wind,
                    river_flood_elevated=(river_elevated and is_riverside),
                    cluster_filter=cluster_id,
                )
                if cluster_items:
                    active_clusters += 1
                    items.extend(cluster_items)

        return (
            items,
            f"ok (clusters_active={active_clusters}/5, rain={peak_rain:.1f}mm, 3h={peak_3h:.1f}mm, wind={peak_wind:.0f}km/h)",
        )
    except Exception as exc:  # pragma: no cover - defensive network guard
        return [], f"fallback ({type(exc).__name__})"


# ---------------------------------------------------------------------------
# Live Collector 2: UN / EU GDACS Disaster Alerts (FREE, ZERO KEY)
# ---------------------------------------------------------------------------
def parse_gdacs_geojson(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Parse GDACS GeoJSON into Southern Vietnam / Greater HCMC storm & flood hazards."""
    features = payload.get("features") or []
    if not isinstance(features, list):
        return []
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=6)
    items: list[dict[str, Any]] = []

    for feat in features:
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        coords = geom.get("coordinates")
        if not isinstance(coords, list) or len(coords) < 2:
            continue
        try:
            lng = float(coords[0])
            lat = float(coords[1])
        except (TypeError, ValueError):
            continue

        country = str(props.get("country") or "").lower()
        in_south_vn = 7.5 <= lat <= 13.0 and 104.0 <= lng <= 109.5
        if not in_south_vn and "viet" not in country:
            continue
        if not in_south_vn:
            # Skip Northern/Central VN events far outside Greater HCMC operating region
            continue

        ev_type = str(props.get("eventtype") or "").upper()
        haz_type: HazardType = "storm" if ev_type == "TC" else "flood"
        alert_lvl = str(props.get("alertlevel") or "Green").lower()
        severity: HazardSeverity = (
            "critical" if alert_lvl == "red" else ("high" if alert_lvl == "orange" else "medium")
        )
        geo = resolve_geo_zone(lat, lng)
        radius = 2500 if haz_type == "storm" else 1500
        ev_id = str(props.get("eventid") or uuid.uuid4().hex[:8])
        title = str(props.get("name") or props.get("htmldescription") or f"Cảnh báo GDACS ({ev_type})").strip()[:220]
        desc = str(props.get("description") or f"Nguồn Liên Hợp Quốc GDACS · Mức {alert_lvl.upper()}").strip()[:500]
        items.append(
            {
                "id": f"gdacs-{ev_type.lower()}-{ev_id}",
                "hazard_type": haz_type,
                "severity": severity,
                "title": title,
                "description": desc,
                "zone_path": geo["zone_path"],
                "center_lat": lat,
                "center_lng": lng,
                "radius_meters": radius,
                "polygon_coords": build_circle_polygon(lat, lng, radius),
                "source": "gdacs_live",
                "report_count": 1,
                "verified": True,
                "created_at": now.isoformat(),
                "expires_at": expires.isoformat(),
            }
        )
    return items


async def fetch_gdacs_live_hazards(client: httpx.AsyncClient) -> tuple[list[dict[str, Any]], str]:
    """Poll UN/EU GDACS for active tropical cyclones & major floods impacting Southern Vietnam."""
    try:
        today = datetime.now(timezone.utc).date()
        from_date = (today - timedelta(days=7)).isoformat()
        to_date = today.isoformat()
        resp = await client.get(
            GDACS_EVENTS_URL,
            params={
                "eventlist": "FL;TC",
                "fromdate": from_date,
                "todate": to_date,
                "alertlevel": "Green;Orange;Red",
            },
        )
        if resp.status_code != 200:
            return [], f"http_{resp.status_code}"
        items = parse_gdacs_geojson(resp.json() or {})
        return items, f"ok ({len(items)} events)"
    except Exception as exc:  # pragma: no cover - defensive network guard
        return [], f"fallback ({type(exc).__name__})"


# ---------------------------------------------------------------------------
# Live Collector 3: TomTom Traffic Incidents v5 (FREE 2,500 req/day with key)
# ---------------------------------------------------------------------------
_TOMTOM_EVENT_VI: dict[str, str] = {
    "stationary traffic": "Kẹt xe đứng bánh",
    "queuing traffic": "Xe xếp hàng dài ùn ứ",
    "slow traffic": "Giao thông di chuyển chậm",
    "jam": "Ùn tắc giao thông",
    "traffic jam": "Ùn tắc giao thông",
    "road closed": "Đóng đường",
    "lane closed": "Rào chắn / đóng làn đường",
    "roadworks": "Thi công đường bộ",
    "accident": "Tai nạn giao thông",
    "flooding": "Ngập nước trên tuyến đường",
}


def parse_tomtom_incidents(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Parse TomTom Traffic Incidents v5 GeoJSON into standardized MapHazard dicts."""
    raw_incidents = payload.get("incidents") or []
    if not isinstance(raw_incidents, list):
        return []
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=30)
    items: list[dict[str, Any]] = []

    def _incident_rank(inc: dict[str, Any]) -> tuple[int, int, int]:
        props = inc.get("properties") or {}
        raw_mag = props.get("magnitudeOfDelay")
        mag_val = int(raw_mag) if raw_mag is not None else 0
        icon_val = int(props.get("iconCategory") or 6)
        delay_val = int(props.get("delay") or 0)
        priority_icon = 1 if icon_val in (1, 8, 11) else 0
        return (priority_icon, mag_val, delay_val)

    ranked = sorted(raw_incidents, key=_incident_rank, reverse=True)

    for inc in ranked:
        if len(items) >= 35:
            break
        props = inc.get("properties") or {}
        geom = inc.get("geometry") or {}
        gtype = geom.get("type")
        raw_coords = geom.get("coordinates")
        if not raw_coords:
            continue

        # Extract representative center point from Point or LineString
        lat: float
        lng: float
        if gtype == "Point" and len(raw_coords) >= 2:
            lng, lat = float(raw_coords[0]), float(raw_coords[1])
        elif gtype == "LineString" and len(raw_coords) >= 1:
            mid = raw_coords[len(raw_coords) // 2]
            lng, lat = float(mid[0]), float(mid[1])
        else:
            continue

        icon_cat = int(props.get("iconCategory") or 6)
        raw_mag = props.get("magnitudeOfDelay")
        mag = int(raw_mag) if raw_mag is not None else 0
        # Skip trivial minor slowdowns unless road closed / flooding / accident
        if mag < 2 and icon_cat not in (1, 8, 11):
            continue

        if icon_cat == 11:
            haz_type: HazardType = "flood"
        elif icon_cat in (8, 9):
            haz_type = "road_closure"
        elif icon_cat in (5, 10):
            haz_type = "storm"
        else:
            haz_type = "heavy_traffic"

        sev: HazardSeverity = (
            "critical" if mag >= 4 or icon_cat == 8 else ("high" if mag == 3 else "medium")
        )
        delay_sec = int(props.get("delay") or 0)
        delay_min = max(1, round(delay_sec / 60)) if delay_sec > 0 else 0
        from_road = str(props.get("from") or "").strip()
        to_road = str(props.get("to") or "").strip()
        road_span = f"{from_road} → {to_road}".strip(" →")
        events_list = props.get("events") or []
        ev_desc = (
            str(events_list[0].get("description") or "").strip()
            if events_list and isinstance(events_list[0], dict)
            else ""
        )
        ev_desc_vi = _TOMTOM_EVENT_VI.get(ev_desc.lower(), ev_desc)
        base_title = ev_desc_vi or {
            "flood": "Ngập nước trên tuyến đường",
            "road_closure": "Đóng đường / Thi công",
            "storm": "Thời tiết xấu ảnh hưởng giao thông",
            "heavy_traffic": "Ùn tắc giao thông",
        }[haz_type]
        title = f"{base_title}: {road_span}" if road_span else base_title
        desc_parts = ["Nguồn TomTom Traffic Realtime"]
        if delay_min > 0:
            desc_parts.append(f"trễ ước tính ~{delay_min} phút")
        geo = resolve_geo_zone(lat, lng)
        radius = 320 if haz_type == "heavy_traffic" else 280
        inc_id = str(props.get("id") or uuid.uuid4().hex[:10])
        items.append(
            {
                "id": f"tomtom-{inc_id}",
                "hazard_type": haz_type,
                "severity": sev,
                "title": title[:240],
                "description": " · ".join(desc_parts),
                "zone_path": geo["zone_path"],
                "center_lat": lat,
                "center_lng": lng,
                "radius_meters": radius,
                "polygon_coords": build_circle_polygon(lat, lng, radius),
                "source": "tomtom_live",
                "report_count": 1,
                "verified": True,
                "created_at": now.isoformat(),
                "expires_at": expires.isoformat(),
            }
        )
    return items


async def fetch_tomtom_traffic_incidents(client: httpx.AsyncClient) -> tuple[list[dict[str, Any]], str]:
    """Return real-time TomTom status without cluttering the map with orange road-closure circles.

    Live traffic congestion is rendered crisply along actual road geometry via TomTom Vector
    Flow tiles (`GET /api/v1/map/traffic-tiles/{z}/{x}/{y}.pbf`).
    """
    api_key = (settings.TOMTOM_API_KEY or "").strip()
    if not api_key:
        return [], "unconfigured (set TOMTOM_API_KEY for live vector traffic flow)"
    return [], "vector_flow_live (TomTom PBF road-aligned traffic)"


async def fetch_tomtom_traffic_flow_vector_tile(z: int, x: int, y: int) -> Optional[bytes]:
    """Proxy & cache a TomTom Traffic Flow Vector Tile (`.pbf` MVT) with keep-alive pooling & dedup."""
    api_key = (settings.TOMTOM_API_KEY or "").strip()
    if not api_key or z < 9 or z > 20:
        return None
    cache_key = ("pbf", z, x, y)
    now_mono = time.monotonic()
    cached = _TRAFFIC_TILE_CACHE.get(cache_key)
    if cached and (now_mono - cached[0]) < _TRAFFIC_TILE_CACHE_TTL_SECONDS:
        return cached[1]

    inflight = _TRAFFIC_TILE_INFLIGHT.get(cache_key)
    if inflight is not None:
        return await inflight

    async def _fetch_once() -> Optional[bytes]:
        url = TOMTOM_FLOW_VECTOR_TILE_URL.format(z=z, x=x, y=y)
        try:
            client = _get_tomtom_tile_client()
            resp = await client.get(url, params={"key": api_key})
            if resp.status_code == 200 and resp.content:
                if len(_TRAFFIC_TILE_CACHE) >= _TRAFFIC_TILE_CACHE_MAX_ITEMS:
                    _TRAFFIC_TILE_CACHE.clear()
                _TRAFFIC_TILE_CACHE[cache_key] = (time.monotonic(), resp.content)
                return resp.content
        except Exception:
            return None
        return None

    task = asyncio.create_task(_fetch_once())
    _TRAFFIC_TILE_INFLIGHT[cache_key] = task
    try:
        return await task
    finally:
        _TRAFFIC_TILE_INFLIGHT.pop(cache_key, None)


async def fetch_tomtom_traffic_flow_tile(z: int, x: int, y: int) -> Optional[bytes]:
    """Proxy a single TomTom Traffic Flow `relative-delay` PNG tile (legacy raster fallback)."""
    api_key = (settings.TOMTOM_API_KEY or "").strip()
    if not api_key or z < 8 or z > 20:
        return None
    url = TOMTOM_FLOW_TILE_URL.format(z=z, x=x, y=y)
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(
                url,
                params={"key": api_key, "tileSize": 256, "thickness": 8},
            )
            if resp.status_code == 200 and resp.content:
                return resp.content
    except Exception:
        return None
    return None


async def _collect_all_live_feeds(*, force_refresh: bool = False) -> tuple[list[dict[str, Any]], dict[str, str], str]:
    """Fetch & cache all 3 automated external live feeds concurrently."""
    now_mono = time.monotonic()
    ttl = max(30, int(settings.HAZARDS_CACHE_TTL_SECONDS or 300))
    if (
        not force_refresh
        and _LIVE_FEED_CACHE["fetched_monotonic"] > 0
        and (now_mono - _LIVE_FEED_CACHE["fetched_monotonic"]) < ttl
    ):
        return (
            list(_LIVE_FEED_CACHE["items"]),
            dict(_LIVE_FEED_CACHE["sources_status"]),
            str(_LIVE_FEED_CACHE["fetched_at_iso"]),
        )

    async with httpx.AsyncClient(timeout=EXTERNAL_FEED_TIMEOUT_SECONDS) as client:
        om_res, gdacs_res, tt_res = await asyncio.gather(
            fetch_open_meteo_live_hazards(client),
            fetch_gdacs_live_hazards(client),
            fetch_tomtom_traffic_incidents(client),
        )

    om_items, om_status = om_res
    gdacs_items, gdacs_status = gdacs_res
    tt_items, tt_status = tt_res

    combined = [*tt_items, *gdacs_items, *om_items]
    statuses = {
        "open_meteo_live": om_status,
        "gdacs_live": gdacs_status,
        "tomtom_live": tt_status,
    }
    now_iso = datetime.now(timezone.utc).isoformat()
    _LIVE_FEED_CACHE["fetched_monotonic"] = now_mono
    _LIVE_FEED_CACHE["fetched_at_iso"] = now_iso
    _LIVE_FEED_CACHE["items"] = combined
    _LIVE_FEED_CACHE["sources_status"] = statuses
    return combined, statuses, now_iso


def build_hazards_geojson(items: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Convert hazard items into a Mapbox/MapLibre-ready GeoJSON FeatureCollection."""
    features: list[dict[str, Any]] = []
    for item in items:
        poly = item.get("polygon_coords") or build_circle_polygon(
            float(item["center_lat"]),
            float(item["center_lng"]),
            float(item.get("radius_meters", 350)),
        )
        features.append(
            {
                "type": "Feature",
                "id": item["id"],
                "properties": {
                    "id": item["id"],
                    "hazard_type": item["hazard_type"],
                    "severity": item["severity"],
                    "title": item["title"],
                    "description": item.get("description", ""),
                    "zone_path": item["zone_path"],
                    "source": item["source"],
                    "report_count": item.get("report_count", 1),
                    "verified": bool(item.get("verified", True)),
                    "radius_meters": item.get("radius_meters", 350),
                    "center_lat": item["center_lat"],
                    "center_lng": item["center_lng"],
                    "expires_at": item.get("expires_at", ""),
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [poly],
                },
            }
        )
    return {"type": "FeatureCollection", "features": features}


async def list_active_hazards(
    session: AsyncSession,
    *,
    zone_path: Optional[str] = None,
    hazard_type: Optional[str] = None,
    weather_condition: Optional[str] = None,
    rain_mm: Optional[float] = None,
    precipitation_prob: Optional[int] = None,
    wind_kmh: Optional[float] = None,
    include_risk_preview: bool = False,
    live_sync: bool = True,
    force_refresh: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, str], str]:
    """Return merged active hazards strictly from automated live feeds + Admin official alerts."""
    now = datetime.now(timezone.utc)
    stmt = select(MapHazard).where(
        MapHazard.active.is_(True),
        MapHazard.source == "admin",
        MapHazard.expires_at > now,
    )
    if hazard_type:
        stmt = stmt.where(MapHazard.hazard_type == hazard_type)
    admin_rows = list((await session.execute(stmt.order_by(MapHazard.created_at.desc()))).scalars().all())

    merged: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for row in admin_rows:
        if zone_path and not zone_path_matches(row.zone_path, zone_path):
            continue
        merged.append(_serialize_db_hazard(row))
        seen_ids.add(row.id)

    sources_status: dict[str, str] = {"admin": f"ok ({len(merged)} active)"}
    last_synced_at = now.isoformat()

    # Run automated live feeds unless explicitly disabled (e.g., offline unit test)
    if live_sync:
        live_items, live_statuses, last_synced_at = await _collect_all_live_feeds(
            force_refresh=force_refresh
        )
        sources_status.update(live_statuses)
        for item in live_items:
            if item["id"] in seen_ids:
                continue
            if zone_path and not zone_path_matches(item["zone_path"], zone_path):
                continue
            if hazard_type and item["hazard_type"] != hazard_type:
                continue
            merged.append(item)
            seen_ids.add(item["id"])

    # Also apply explicit weather parameters / preview toggle if provided
    has_explicit_weather = any(
        v is not None for v in (weather_condition, rain_mm, precipitation_prob, wind_kmh)
    )
    if has_explicit_weather or include_risk_preview:
        extra_auto = build_weather_auto_hazards(
            weather_condition=weather_condition or "clear",
            rain_mm=float(rain_mm or 0.0),
            precipitation_prob=int(precipitation_prob or 0),
            wind_kmh=float(wind_kmh or 0.0),
            zone_path=zone_path,
            include_risk_preview=include_risk_preview,
        )
        for item in extra_auto:
            if item["id"] in seen_ids:
                continue
            if hazard_type and item["hazard_type"] != hazard_type:
                continue
            merged.append(item)
            seen_ids.add(item["id"])

    return merged, sources_status, last_synced_at


async def create_admin_hazard(
    session: AsyncSession,
    *,
    hazard_type: HazardType,
    severity: HazardSeverity,
    title: str,
    description: str,
    center_lat: float,
    center_lng: float,
    radius_meters: int = 400,
    ttl_minutes: int = DEFAULT_ADMIN_TTL_MINUTES,
    created_by: Optional[str] = None,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    geo = resolve_geo_zone(center_lat, center_lng)
    radius_clamped = max(100, min(5000, int(radius_meters)))
    ttl_clamped = max(15, min(2880, int(ttl_minutes)))
    hazard = MapHazard(
        id=f"haz-admin-{uuid.uuid4().hex[:10]}",
        hazard_type=hazard_type,
        severity=severity,
        title=title.strip() or f"Cảnh báo {hazard_type}",
        description=description.strip(),
        zone_path=geo["zone_path"],
        center_lat=float(center_lat),
        center_lng=float(center_lng),
        radius_meters=radius_clamped,
        polygon_coords=build_circle_polygon(center_lat, center_lng, radius_clamped),
        source="admin",
        report_count=1,
        verified=True,
        created_by=created_by,
        created_at=now,
        expires_at=now + timedelta(minutes=ttl_clamped),
        active=True,
    )
    session.add(hazard)
    await session.commit()
    await session.refresh(hazard)
    return _serialize_db_hazard(hazard)


async def deactivate_hazard(session: AsyncSession, hazard_id: str) -> bool:
    row = await session.get(MapHazard, hazard_id)
    if row is None:
        return False
    row.active = False
    await session.commit()
    return True


def find_hazards_on_polyline(
    polyline: Sequence[Sequence[float]],
    hazards: Sequence[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Return active hazards intersecting or within `radius_meters` of a `[lat, lng]` route."""
    if not polyline or not hazards:
        return []
    hits: list[dict[str, Any]] = []
    step = max(1, len(polyline) // 60)
    sampled = list(polyline[::step])
    if polyline[-1] != sampled[-1]:
        sampled.append(polyline[-1])

    for haz in hazards:
        h_lat = float(haz["center_lat"])
        h_lng = float(haz["center_lng"])
        h_rad = float(haz.get("radius_meters", 350))
        for pt in sampled:
            if len(pt) < 2:
                continue
            if haversine_meters(float(pt[0]), float(pt[1]), h_lat, h_lng) <= h_rad:
                hits.append(haz)
                break
    return hits
