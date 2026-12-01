"""3-Tier Map Hazards Service (Flood, Heavy Traffic, Storm, Road Closure).

Combines three complementary real-world tiers into a single unified feed for BOTH
`MapExplorer` overlay visualization and the Itinerary Re-Plan Avoidance Engine:

1. Tier 1 (Weather-Auto): 16 canonical low-lying flood-prone zones across Greater HCMC
   (Saigon, Binh Duong, Vung Tau, Can Gio) & coastal/island storm safety zones.
   Hidden in dry weather; automatically activated when Open-Meteo reports heavy rain
   or storm conditions (or when preview mode is requested).
2. Tier 2 (Admin / Editor Official): Persisted in `map_hazards` with customizable radius
   and automatic TTL expiration so stale alerts never linger.
3. Tier 3 (Community Waze-style Quick Reports): Persisted in `map_hazards` with 300m
   spatial clustering; automatically promoted to `verified=True` once >= 2 reports match.
"""

from __future__ import annotations

import math
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional, Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import MapHazard
from app.services.geo_service import haversine_meters
from app.services.tour_taxonomy import resolve_geo_zone, zone_path_matches

HazardType = Literal["flood", "heavy_traffic", "storm", "road_closure"]
HazardSeverity = Literal["low", "medium", "high", "critical"]
HazardSource = Literal["weather_auto", "admin", "community"]

COMMUNITY_CLUSTER_RADIUS_METERS = 300.0
COMMUNITY_VERIFY_THRESHOLD = 2
DEFAULT_COMMUNITY_TTL_MINUTES = 90
DEFAULT_ADMIN_TTL_MINUTES = 240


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
# Tier 1: Canonical Flood-Prone & Coastal Storm Risk Zones (Greater HCMC)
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
    poly = row.polygon_coords if isinstance(row.polygon_coords, list) and len(row.polygon_coords) >= 4 else build_circle_polygon(row.center_lat, row.center_lng, row.radius_meters)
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
        "source": row.source,
        "report_count": int(row.report_count or 1),
        "verified": bool(row.verified),
        "created_at": row.created_at.isoformat() if row.created_at else datetime.now(timezone.utc).isoformat(),
        "expires_at": row.expires_at.isoformat() if row.expires_at else (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
    }


def build_weather_auto_hazards(
    *,
    weather_condition: str = "clear",
    rain_mm: float = 0.0,
    precipitation_prob: int = 0,
    wind_kmh: float = 0.0,
    zone_path: Optional[str] = None,
    include_risk_preview: bool = False,
) -> list[dict[str, Any]]:
    """Generate Tier-1 weather-triggered flood & coastal storm zones."""
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=2)
    cond = (weather_condition or "clear").strip().lower()

    is_storm = cond in ("storm", "typhoon", "thunderstorm") or wind_kmh >= 45.0 or rain_mm >= 15.0
    is_heavy_rain = is_storm or cond == "rain" or rain_mm >= 5.0 or precipitation_prob >= 75

    out: list[dict[str, Any]] = []
    if is_heavy_rain or include_risk_preview:
        flood_sev: HazardSeverity = "high" if is_storm or rain_mm >= 12.0 else ("medium" if is_heavy_rain else "low")
        for z in CANONICAL_FLOOD_PRONE_ZONES:
            if zone_path and not zone_path_matches(z["zone_path"], zone_path):
                continue
            out.append(
                {
                    "id": z["id"],
                    "hazard_type": "flood",
                    "severity": flood_sev,
                    "title": z["title"],
                    "description": (
                        z["description"]
                        if is_heavy_rain
                        else f"[Vùng trũng tham khảo] {z['description']}"
                    ),
                    "zone_path": z["zone_path"],
                    "center_lat": z["lat"],
                    "center_lng": z["lng"],
                    "radius_meters": z["radius_meters"],
                    "polygon_coords": build_circle_polygon(z["lat"], z["lng"], z["radius_meters"]),
                    "source": "weather_auto",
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
                    "source": "weather_auto",
                    "report_count": 1,
                    "verified": True,
                    "created_at": now.isoformat(),
                    "expires_at": expires.isoformat(),
                }
            )

    return out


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
                    "verified": bool(item.get("verified", False)),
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
    weather_condition: str = "clear",
    rain_mm: float = 0.0,
    precipitation_prob: int = 0,
    wind_kmh: float = 0.0,
    include_risk_preview: bool = False,
) -> list[dict[str, Any]]:
    """Return merged active hazards across Admin (Tier 2), Community (Tier 3), and Weather-Auto (Tier 1)."""
    now = datetime.now(timezone.utc)
    stmt = select(MapHazard).where(MapHazard.active.is_(True), MapHazard.expires_at > now)
    if hazard_type:
        stmt = stmt.where(MapHazard.hazard_type == hazard_type)
    rows = list((await session.execute(stmt.order_by(MapHazard.created_at.desc()))).scalars().all())

    merged: list[dict[str, Any]] = []
    for row in rows:
        if zone_path and not zone_path_matches(row.zone_path, zone_path):
            continue
        merged.append(_serialize_db_hazard(row))

    auto_items = build_weather_auto_hazards(
        weather_condition=weather_condition,
        rain_mm=rain_mm,
        precipitation_prob=precipitation_prob,
        wind_kmh=wind_kmh,
        zone_path=zone_path,
        include_risk_preview=include_risk_preview,
    )
    for item in auto_items:
        if hazard_type and item["hazard_type"] != hazard_type:
            continue
        merged.append(item)

    return merged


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


async def submit_community_hazard_report(
    session: AsyncSession,
    *,
    hazard_type: HazardType,
    severity: HazardSeverity,
    center_lat: float,
    center_lng: float,
    title: Optional[str] = None,
    description: str = "",
    radius_meters: int = 300,
    reporter_id: Optional[str] = None,
) -> dict[str, Any]:
    """Create or cluster a Waze-style community hazard report (300m clustering -> auto-verified at >=2)."""
    now = datetime.now(timezone.utc)
    stmt = select(MapHazard).where(
        MapHazard.active.is_(True),
        MapHazard.source == "community",
        MapHazard.hazard_type == hazard_type,
        MapHazard.expires_at > now,
    )
    existing_rows = list((await session.execute(stmt)).scalars().all())

    # Cluster into nearest active community report of same type within 300m
    for row in existing_rows:
        dist = haversine_meters(center_lat, center_lng, row.center_lat, row.center_lng)
        if dist <= COMMUNITY_CLUSTER_RADIUS_METERS:
            row.report_count = int(row.report_count or 1) + 1
            if row.report_count >= COMMUNITY_VERIFY_THRESHOLD:
                row.verified = True
            # Upgrade severity if new report is more severe
            sev_rank = {"low": 1, "medium": 2, "high": 3, "critical": 4}
            if sev_rank.get(severity, 2) > sev_rank.get(row.severity, 2):
                row.severity = severity
            existing_exp = (
                row.expires_at.replace(tzinfo=timezone.utc)
                if row.expires_at.tzinfo is None
                else row.expires_at
            )
            row.expires_at = max(existing_exp, now + timedelta(minutes=DEFAULT_COMMUNITY_TTL_MINUTES))
            if description.strip() and description.strip() not in (row.description or ""):
                row.description = f"{row.description} · {description.strip()}".strip(" ·")
            await session.commit()
            await session.refresh(row)
            return _serialize_db_hazard(row)

    geo = resolve_geo_zone(center_lat, center_lng)
    default_titles = {
        "flood": f"Báo ngập lụt ({geo['zone_label_vi']})",
        "heavy_traffic": f"Báo kẹt xe nặng ({geo['zone_label_vi']})",
        "storm": f"Báo mưa bão / gió giật ({geo['zone_label_vi']})",
        "road_closure": f"Báo rào chắn / cấm đường ({geo['zone_label_vi']})",
    }
    radius_clamped = max(120, min(1500, int(radius_meters)))
    hazard = MapHazard(
        id=f"haz-comm-{uuid.uuid4().hex[:10]}",
        hazard_type=hazard_type,
        severity=severity,
        title=(title or "").strip() or default_titles.get(hazard_type, "Cảnh báo cộng đồng"),
        description=description.strip() or "Được báo cáo trực tiếp bởi người dùng trên bản đồ.",
        zone_path=geo["zone_path"],
        center_lat=float(center_lat),
        center_lng=float(center_lng),
        radius_meters=radius_clamped,
        polygon_coords=build_circle_polygon(center_lat, center_lng, radius_clamped),
        source="community",
        report_count=1,
        verified=False,
        created_by=reporter_id,
        created_at=now,
        expires_at=now + timedelta(minutes=DEFAULT_COMMUNITY_TTL_MINUTES),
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
