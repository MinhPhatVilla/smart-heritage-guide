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

# Greater HCMC (Saigon + Binh Duong + Vung Tau) bbox for TomTom Traffic Incidents v5
GREATER_HCMC_BBOX = "106.35,10.25,107.55,11.35"

OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_FLOOD_URL = "https://flood-api.open-meteo.com/v1/flood"
GDACS_EVENTS_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"
TOMTOM_INCIDENTS_URL = "https://api.tomtom.com/traffic/services/5/incidentDetails"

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
        "lat": 10.7905,
        "lng": 106.7155,
        "radius_meters": 450,
    },
    {
        "id": "risk-flood-thao-dien",
        "title": "Khu vực Quốc Hương – Thảo Điền (Thủ Đức)",
        "description": "Đoạn đường ven sông Sài Gòn thường ngập khi mưa lớn kết hợp triều cường.",
        "zone_path": "hcm.core",
        "lat": 10.8042,
        "lng": 106.7340,
        "radius_meters": 520,
    },
    {
        "id": "risk-flood-huynh-tan-phat",
        "title": "Tuyến Huỳnh Tấn Phát (Quận 7)",
        "description": "Trục ven sông địa hình thấp, hay ngập khi triều cường dâng cao.",
        "zone_path": "hcm.core",
        "lat": 10.7335,
        "lng": 106.7320,
        "radius_meters": 550,
    },
    {
        "id": "risk-flood-tran-xuan-soan",
        "title": "Tuyến Trần Xuân Soạn – Kênh Tẻ (Quận 7)",
        "description": "Đường ven Kênh Tẻ dễ ngập khi triều cường và mưa kéo dài.",
        "zone_path": "hcm.core",
        "lat": 10.7518,
        "lng": 106.7068,
        "radius_meters": 480,
    },
    {
        "id": "risk-flood-vo-van-ngan",
        "title": "Khu vực Chợ Thủ Đức – Võ Văn Ngân",
        "description": "Vùng trũng giao lộ Tô Ngọc Vân – Võ Văn Ngân, nước chảy xiết khi mưa to.",
        "zone_path": "hcm.core",
        "lat": 10.8512,
        "lng": 106.7568,
        "radius_meters": 450,
    },
    {
        "id": "risk-flood-kinh-duong-vuong",
        "title": "Kinh Dương Vương – Bến xe Miền Tây (Bình Tân)",
        "description": "Điểm trũng cửa ngõ phía Tây, dễ ứ nước khi mưa cường độ lớn.",
        "zone_path": "hcm.core",
        "lat": 10.7418,
        "lng": 106.6172,
        "radius_meters": 500,
    },
    {
        "id": "risk-flood-phan-huy-ich",
        "title": "Khu vực Phan Huy Ích – Quang Trung (Gò Vấp)",
        "description": "Dễ ngập cục bộ và ùn tắc giao thông giờ cao điểm khi có mưa lớn.",
        "zone_path": "hcm.core",
        "lat": 10.8342,
        "lng": 106.6388,
        "radius_meters": 460,
    },
    {
        "id": "risk-flood-nguyen-van-khoi",
        "title": "Nguyễn Văn Khối – Lê Văn Thọ (Gò Vấp)",
        "description": "Đoạn đường thoát nước chậm khi mưa lớn kéo dài trên 30 phút.",
        "zone_path": "hcm.core",
        "lat": 10.8448,
        "lng": 106.6540,
        "radius_meters": 420,
    },
    {
        "id": "risk-flood-le-van-luong",
        "title": "Tuyến Lê Văn Lương – Phước Kiển (Nhà Bè)",
        "description": "Khu vực trũng thấp ven rạch, thường ngập sâu lúc triều cường.",
        "zone_path": "hcm.core",
        "lat": 10.7130,
        "lng": 106.7015,
        "radius_meters": 520,
    },
    {
        "id": "risk-flood-ho-hoc-lam",
        "title": "Hồ Học Lãm – Võ Văn Kiệt (Bình Tân)",
        "description": "Điểm ngập cục bộ tuyến cửa ngõ Tây Nam khi mưa lớn.",
        "zone_path": "hcm.core",
        "lat": 10.7295,
        "lng": 106.6140,
        "radius_meters": 450,
    },
    {
        "id": "risk-flood-can-gio-tide",
        "title": "Tuyến Rừng Sác – Ven biển Cần Giờ",
        "description": "Nguy cơ triều cường và gió giật mạnh khi mưa bão đổ bộ ven biển.",
        "zone_path": "hcm.suburban",
        "lat": 10.4220,
        "lng": 106.9480,
        "radius_meters": 900,
    },
    {
        "id": "risk-flood-bd-cho-dinh",
        "title": "Đại lộ Bình Dương – Ngã tư Chợ Đình (Thủ Dầu Một)",
        "description": "Điểm trũng thoát nước chậm trên trục trung tâm Thủ Dầu Một khi mưa lớn.",
        "zone_path": "hcm.binh_duong",
        "lat": 10.9740,
        "lng": 106.6585,
        "radius_meters": 460,
    },
    {
        "id": "risk-flood-bd-thuan-an",
        "title": "Ngã tư Hòa Lân – Quốc lộ 13 (Thuận An)",
        "description": "Thường ngập cục bộ kèm ùn tắc xe lớn vào giờ mưa chiều.",
        "zone_path": "hcm.binh_duong",
        "lat": 10.9465,
        "lng": 106.7100,
        "radius_meters": 480,
    },
    {
        "id": "risk-flood-vt-30-4",
        "title": "Đường 30/4 – Nguyễn An Ninh (Vũng Tàu)",
        "description": "Đoạn thấp trũng nội đô Vũng Tàu dễ đọng nước khi mưa lớn.",
        "zone_path": "hcm.vung_tau",
        "lat": 10.3710,
        "lng": 107.0955,
        "radius_meters": 500,
    },
    {
        "id": "risk-flood-vt-gieng-nuoc",
        "title": "Khu vực Ngã tư Giếng Nước – Lê Lợi (Vũng Tàu)",
        "description": "Dễ ngập nhẹ khi mưa to kết hợp triều dâng.",
        "zone_path": "hcm.vung_tau",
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


def build_weather_auto_hazards(
    *,
    weather_condition: str = "clear",
    rain_mm: float = 0.0,
    precipitation_prob: int = 0,
    wind_kmh: float = 0.0,
    river_flood_elevated: bool = False,
    zone_path: Optional[str] = None,
    include_risk_preview: bool = False,
) -> list[dict[str, Any]]:
    """Generate Open-Meteo live weather & GloFAS river flood hazard polygons."""
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=2)
    cond = (weather_condition or "clear").strip().lower()

    is_storm = cond in ("storm", "typhoon", "thunderstorm") or wind_kmh >= 45.0 or rain_mm >= 15.0
    is_heavy_rain = is_storm or cond == "rain" or rain_mm >= 5.0 or precipitation_prob >= 75 or river_flood_elevated

    out: list[dict[str, Any]] = []
    if is_heavy_rain or include_risk_preview:
        flood_sev: HazardSeverity = (
            "high" if is_storm or rain_mm >= 12.0 or river_flood_elevated else ("medium" if is_heavy_rain else "low")
        )
        for z in CANONICAL_FLOOD_PRONE_ZONES:
            if zone_path and not zone_path_matches(z["zone_path"], zone_path):
                continue
            extra_note = (
                " [GloFAS: Lưu lượng nước sông dâng cao]"
                if river_flood_elevated and is_heavy_rain
                else ""
            )
            out.append(
                {
                    "id": z["id"],
                    "hazard_type": "flood",
                    "severity": flood_sev,
                    "title": z["title"],
                    "description": (
                        f"{z['description']}{extra_note}"
                        if is_heavy_rain
                        else f"[Vùng trũng tham khảo] {z['description']}"
                    ),
                    "zone_path": z["zone_path"],
                    "center_lat": z["lat"],
                    "center_lng": z["lng"],
                    "radius_meters": z["radius_meters"],
                    "polygon_coords": build_circle_polygon(z["lat"], z["lng"], z["radius_meters"]),
                    "source": "open_meteo_live",
                    "report_count": 1,
                    "verified": bool(is_heavy_rain),
                    "created_at": now.isoformat(),
                    "expires_at": expires.isoformat(),
                }
            )

    if is_storm:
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


# ---------------------------------------------------------------------------
# Live Collector 1: Open-Meteo Forecast + GloFAS Flood API (FREE, ZERO KEY)
# ---------------------------------------------------------------------------
async def fetch_open_meteo_live_hazards(client: httpx.AsyncClient) -> tuple[list[dict[str, Any]], str]:
    """Poll live rain/wind & GloFAS river discharge for Greater HCMC."""
    try:
        weather_req = client.get(
            OPEN_METEO_FORECAST_URL,
            params={
                "latitude": "10.7769,10.3460,8.6830",
                "longitude": "106.6953,107.0843,106.6060",
                "current": "precipitation,rain,weather_code,wind_speed_10m",
                "hourly": "precipitation_probability",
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

        max_rain = 0.0
        max_wind = 0.0
        max_pop = 0
        has_storm_code = False

        if isinstance(w_resp, httpx.Response) and w_resp.status_code == 200:
            raw_list = w_resp.json()
            entries = raw_list if isinstance(raw_list, list) else [raw_list]
            for entry in entries:
                cur = entry.get("current") or {}
                max_rain = max(max_rain, float(cur.get("rain") or 0.0), float(cur.get("precipitation") or 0.0))
                max_wind = max(max_wind, float(cur.get("wind_speed_10m") or 0.0))
                wcode = int(cur.get("weather_code") or 0)
                if wcode in (95, 96, 99):
                    has_storm_code = True
                hourly = (entry.get("hourly") or {}).get("precipitation_probability") or []
                if isinstance(hourly, list) and hourly:
                    # Look at next 3 hours peak
                    sample = [int(v) for v in hourly[:4] if v is not None]
                    if sample:
                        max_pop = max(max_pop, max(sample))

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

        cond = (
            "storm"
            if has_storm_code or max_wind >= 45.0 or max_rain >= 15.0
            else ("rain" if max_rain >= 5.0 or max_pop >= 75 else "clear")
        )
        items = build_weather_auto_hazards(
            weather_condition=cond,
            rain_mm=max_rain,
            precipitation_prob=max_pop,
            wind_kmh=max_wind,
            river_flood_elevated=river_elevated,
        )
        return items, f"ok ({cond}, rain={max_rain:.1f}mm, wind={max_wind:.0f}km/h)"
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
def parse_tomtom_incidents(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Parse TomTom Traffic Incidents v5 GeoJSON into standardized MapHazard dicts."""
    raw_incidents = payload.get("incidents") or []
    if not isinstance(raw_incidents, list):
        return []
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=30)
    items: list[dict[str, Any]] = []

    for inc in raw_incidents[:40]:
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
        mag = int(props.get("magnitudeOfDelay") or 2)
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
        base_title = ev_desc or {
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
    """Poll TomTom Traffic Incidents API v5 across Greater HCMC when `TOMTOM_API_KEY` is configured."""
    api_key = (settings.TOMTOM_API_KEY or "").strip()
    if not api_key:
        return [], "unconfigured (set TOMTOM_API_KEY for live road incidents)"
    try:
        resp = await client.get(
            TOMTOM_INCIDENTS_URL,
            params={
                "key": api_key,
                "bbox": GREATER_HCMC_BBOX,
                "language": "vi-VN",
                "fields": "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},from,to,delay}}}",
            },
        )
        if resp.status_code != 200:
            return [], f"http_{resp.status_code}"
        items = parse_tomtom_incidents(resp.json() or {})
        return items, f"ok ({len(items)} incidents)"
    except Exception as exc:  # pragma: no cover - defensive network guard
        return [], f"fallback ({type(exc).__name__})"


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
