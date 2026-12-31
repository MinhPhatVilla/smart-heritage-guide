"""Travel-time & hazard-segment estimation primitives for the DiGo Itinerary Planner."""

from __future__ import annotations

import math
from typing import Any, Literal, Optional, Sequence

from app.services.geo_service import haversine_meters

ItineraryTransportMode = Literal["walking", "motorbike", "car", "transit"]

ROAD_DETOUR_FACTOR = 1.32

TRANSPORT_CONFIG: dict[ItineraryTransportMode, dict[str, float]] = {
    "walking": {"urban_kmh": 4.5, "inter_kmh": 4.5, "wait_min": 0.0, "max_leg_m": 3800.0},
    "motorbike": {"urban_kmh": 26.0, "inter_kmh": 42.0, "wait_min": 2.0, "max_leg_m": 45000.0},
    "car": {"urban_kmh": 24.0, "inter_kmh": 50.0, "wait_min": 4.0, "max_leg_m": 75000.0},
    "transit": {"urban_kmh": 18.0, "inter_kmh": 28.0, "wait_min": 10.0, "max_leg_m": 30000.0},
}


def _rush_hour_multiplier(
    departure_minute: Optional[int],
    transport_mode: ItineraryTransportMode,
) -> float:
    """Time-dependent HCMC urban peak-hour congestion multiplier for motorized modes."""
    if departure_minute is None or transport_mode == "walking":
        return 1.0
    m = int(departure_minute) % 1440
    # Morning rush (07:15 - 09:00)
    if 435 <= m <= 540:
        return 1.30 if transport_mode == "car" else 1.22
    # Evening rush (17:00 - 19:00)
    if 1020 <= m <= 1140:
        return 1.38 if transport_mode == "car" else 1.28
    # Lunch micro-peak (11:45 - 13:00)
    if 705 <= m <= 780:
        return 1.12 if transport_mode == "car" else 1.08
    return 1.0


def _point_to_segment_distance_m(
    plat: float,
    plng: float,
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
) -> float:
    """Approximate perpendicular distance (meters) from point P to segment AB in local tangent plane."""
    cos_lat = math.cos(math.radians((lat1 + lat2) * 0.5))
    scale_lat = 111320.0
    scale_lng = 111320.0 * max(0.1, cos_lat)
    ax, ay = 0.0, 0.0
    bx, by = (lng2 - lng1) * scale_lng, (lat2 - lat1) * scale_lat
    px, py = (plng - lng1) * scale_lng, (plat - lat1) * scale_lat
    ab_len2 = bx * bx + by * by
    if ab_len2 <= 1e-6:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, (px * bx + py * by) / ab_len2))
    proj_x, proj_y = ax + t * bx, ay + t * by
    return math.hypot(px - proj_x, py - proj_y)


def _segment_hazard_multiplier(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    hazards: Optional[Sequence[dict[str, Any]]],
    transport_mode: ItineraryTransportMode,
) -> float:
    """Per-edge delay multiplier if straight-line route segment A->B intersects active hazards."""
    if not hazards or transport_mode == "walking":
        return 1.0
    worst = 1.0
    for haz in hazards:
        if not haz.get("active", True):
            continue
        htype = str(haz.get("hazard_type") or haz.get("hazardType") or "").lower()
        sev = str(haz.get("severity") or "medium").lower()
        if htype not in ("heavy_traffic", "flood", "road_closure", "storm"):
            continue
        if htype == "flood" and sev == "low":
            continue
        h_lat = haz.get("center_lat") if haz.get("center_lat") is not None else haz.get("centerLat")
        h_lng = haz.get("center_lng") if haz.get("center_lng") is not None else haz.get("centerLng")
        if h_lat is None or h_lng is None:
            continue
        h_rad = float(haz.get("radius_meters") if haz.get("radius_meters") is not None else haz.get("radiusMeters", 400))
        d_seg = _point_to_segment_distance_m(float(h_lat), float(h_lng), lat1, lng1, lat2, lng2)
        if d_seg <= h_rad:
            if htype in ("road_closure", "flood"):
                mult = 1.85 if sev in ("high", "critical") else 1.45
            elif htype == "heavy_traffic":
                mult = 1.65 if sev in ("high", "critical") else 1.35
            else:
                mult = 1.40
            if mult > worst:
                worst = mult
    return worst


def estimate_travel(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    transport_mode: ItineraryTransportMode,
    traffic_delay_factor: float = 1.0,
    departure_minute: Optional[int] = None,
    active_hazards: Optional[Sequence[dict[str, Any]]] = None,
) -> tuple[int, float]:
    """Return `(travel_minutes, road_distance_meters)` with time-dependent rush-hour & per-edge hazard delay."""
    air_m = haversine_meters(lat1, lng1, lat2, lng2)
    if air_m < 25.0:
        return 0, 0.0
    road_m = air_m * ROAD_DETOUR_FACTOR
    cfg = TRANSPORT_CONFIG.get(transport_mode, TRANSPORT_CONFIG["motorbike"])
    speed_kmh = cfg["urban_kmh"] if road_m <= 12000.0 else cfg["inter_kmh"]
    raw_min = (road_m / 1000.0) / max(1.0, speed_kmh) * 60.0
    base_mult = 1.0 if transport_mode == "walking" else max(1.0, float(traffic_delay_factor))
    rush_mult = _rush_hour_multiplier(departure_minute, transport_mode)
    edge_mult = _segment_hazard_multiplier(lat1, lng1, lat2, lng2, active_hazards, transport_mode)
    # Combine global traffic, peak-hour congestion, and per-edge hazard delay (capped at 3.2x)
    delay_mult = min(3.2, max(base_mult, edge_mult) * rush_mult)
    total_min = max(1, int(round(raw_min * delay_mult + cfg["wait_min"])))
    return total_min, round(road_m, 1)
