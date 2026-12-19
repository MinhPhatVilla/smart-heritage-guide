"""Walking Route Proxy Service with DB Cache -> FOSSGIS OSRM -> Goong -> Offline Fallback."""

from __future__ import annotations

import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.entities import RouteCache
from app.schemas.dto import RouteStepDTO, TravelMode, WalkingRouteRequest, WalkingRouteResponse
from app.services.geo_service import estimate_travel_seconds, estimate_walking_seconds, haversine_meters

TOMTOM_ROUTING_URL = "https://api.tomtom.com/routing/1/calculateRoute/{origin_lat},{origin_lng}:{dest_lat},{dest_lng}/json"
GOONG_DIRECTION_URL = "https://rsapi.goong.io/v2/direction"
FOSSGIS_CAR_OSRM_BASE = "https://routing.openstreetmap.de/routed-car"
REQUEST_TIMEOUT_SECONDS = 6.0
TOMTOM_CACHE_TTL_MINUTES = 5
GRID_PRECISION = 4  # ~11m grid snapping for higher cache hit rate

_TOMTOM_TRAVEL_MODE: dict[str, str] = {
    "walking": "pedestrian",
    "motorbike": "motorcycle",
    "car": "car",
}

_TOMTOM_LANG_MAP: dict[str, str] = {
    "vi": "vi-VN",
    "en": "en-GB",
    "fr": "fr-FR",
    "zh": "zh-CN",
    "ja": "ja-JP",
}

_TOMTOM_ROUTE_CLIENT: Optional[httpx.AsyncClient] = None


def _get_tomtom_route_client() -> httpx.AsyncClient:
    """Reuse a persistent HTTP keep-alive pool for low-latency TomTom routing."""
    global _TOMTOM_ROUTE_CLIENT
    if _TOMTOM_ROUTE_CLIENT is None or _TOMTOM_ROUTE_CLIENT.is_closed:
        _TOMTOM_ROUTE_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(REQUEST_TIMEOUT_SECONDS, connect=3.0),
            limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
        )
    return _TOMTOM_ROUTE_CLIENT

_MODE_PREFIX: dict[str, str] = {
    "walking": "walk",
    "motorbike": "motorbike",
    "car": "car",
}

_MODE_VERB_VI: dict[str, str] = {
    "walking": "đi bộ",
    "motorbike": "chạy xe máy",
    "car": "lái ô tô",
}


def build_route_cache_key(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    travel_mode: TravelMode = "walking",
) -> str:
    """Create a deterministic grid-rounded cache key for route lookups per travel mode."""
    prefix = _MODE_PREFIX.get(travel_mode, "walk")
    return (
        f"{prefix}:{round(origin_lat, GRID_PRECISION):.{GRID_PRECISION}f},"
        f"{round(origin_lng, GRID_PRECISION):.{GRID_PRECISION}f}->"
        f"{round(dest_lat, GRID_PRECISION):.{GRID_PRECISION}f},"
        f"{round(dest_lng, GRID_PRECISION):.{GRID_PRECISION}f}"
    )


_HTML_TAG_RE = re.compile(r"<[^>]*>")
_WHITESPACE_RE = re.compile(r"\s+")


def decode_polyline(encoded: str) -> list[list[float]]:
    """Decode a Google Encoded Polyline (precision 5) into `[[lat, lng], ...]`."""
    coords: list[list[float]] = []
    index = 0
    lat = 0
    lng = 0
    length = len(encoded)

    while index < length:
        for axis in (0, 1):
            result = 0
            shift = 0
            while index < length:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            delta = ~(result >> 1) if (result & 1) else (result >> 1)
            if axis == 0:
                lat += delta
            else:
                lng += delta
        coords.append([lat / 1e5, lng / 1e5])
    return coords


def _strip_html(raw: str) -> str:
    return _WHITESPACE_RE.sub(" ", _HTML_TAG_RE.sub(" ", raw or "")).strip()


def _maneuver_from_modifier(modifier: str) -> str:
    lower = (modifier or "").lower()
    if "left" in lower:
        return "turn-left"
    if "right" in lower:
        return "turn-right"
    return "straight"


def _anchor_route_endpoints(
    coordinates: list[list[float]],
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
) -> tuple[list[list[float]], float]:
    """Ensure polyline starts at exact origin and reaches exact destination (closing OSRM road-snap gaps <= 500m)."""
    if not coordinates:
        return [[origin_lat, origin_lng], [dest_lat, dest_lng]], 0.0
    anchored = [list(pt) for pt in coordinates]
    extra_meters = 0.0
    start_gap = haversine_meters(origin_lat, origin_lng, anchored[0][0], anchored[0][1])
    if 3.0 < start_gap <= 500.0:
        anchored.insert(0, [float(origin_lat), float(origin_lng)])
        if start_gap > 10.0:
            extra_meters += start_gap
    end_gap = haversine_meters(anchored[-1][0], anchored[-1][1], dest_lat, dest_lng)
    if 3.0 < end_gap <= 500.0:
        anchored.append([float(dest_lat), float(dest_lng)])
        if end_gap > 10.0:
            extra_meters += end_gap
    return anchored, extra_meters


def _is_not_expired(expires_at: datetime, now_utc: datetime) -> bool:
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at > now_utc


def _maneuver_from_tomtom(maneuver: str) -> str:
    upper = (maneuver or "").upper()
    if upper == "DEPART":
        return "depart"
    if upper == "ARRIVE":
        return "arrive"
    if "LEFT" in upper:
        return "turn-left"
    if "RIGHT" in upper:
        return "turn-right"
    return "straight"


def _localize_tomtom_message_vi(msg: str, street: str, mtype: str, dest_label: str) -> str:
    """Ensure TomTom turn-by-turn instructions are natural Vietnamese when language='vi'."""
    if mtype == "arrive":
        return f"Đến nơi: {dest_label}"
    road = f" {street}" if street else ""
    lower = (msg or "").lower()
    if lower.startswith("leave from "):
        return f"Bắt đầu từ {msg[11:].strip()}"
    if lower.startswith("turn sharp left") or lower.startswith("turn left"):
        return f"Rẽ trái vào{road or ' tuyến phố tiếp theo'}"
    if lower.startswith("turn sharp right") or lower.startswith("turn right"):
        return f"Rẽ phải vào{road or ' tuyến phố tiếp theo'}"
    if lower.startswith("keep left") or lower.startswith("bear left"):
        return f"Đi chếch trái theo{road or ' tuyến đường'}"
    if lower.startswith("keep right") or lower.startswith("bear right"):
        return f"Đi chếch phải theo{road or ' tuyến đường'}"
    if lower.startswith("make a u-turn"):
        return f"Quay đầu tại{road or ' điểm quay đầu'}"
    if lower.startswith("take the roundabout") or lower.startswith("enter the roundabout"):
        return f"Đi vào vòng xoay theo hướng{road or ' tuyến tiếp theo'}"
    if lower.startswith("continue") or lower.startswith("go straight") or lower.startswith("follow"):
        return f"Đi thẳng theo{road or ' tuyến đường hiện tại'}"
    return msg or f"Di chuyển theo hướng {dest_label}"


async def fetch_from_tomtom(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    target_name: str,
    travel_mode: TravelMode = "walking",
    language: str = "vi",
) -> Optional[dict[str, Any]]:
    """Fetch real-time traffic-aware route from TomTom Routing API v1 (`pedestrian` | `motorcycle` | `car`)."""
    api_key = (settings.TOMTOM_API_KEY or "").strip()
    if not api_key:
        return None

    tt_mode = _TOMTOM_TRAVEL_MODE.get(travel_mode, "pedestrian")
    tt_lang = _TOMTOM_LANG_MAP.get(language, "vi-VN")
    url = TOMTOM_ROUTING_URL.format(
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        dest_lat=dest_lat,
        dest_lng=dest_lng,
    )
    params = {
        "key": api_key,
        "traffic": "true",
        "travelMode": tt_mode,
        "routeType": "fastest",
        "instructionsType": "text",
        "language": tt_lang,
    }
    try:
        client = _get_tomtom_route_client()
        resp = await client.get(url, params=params)
        if resp.status_code != 200:
            return None
        data = resp.json()
    except Exception:
        return None

    routes = data.get("routes") or []
    if not routes:
        return None
    route = routes[0] or {}
    legs = route.get("legs") or []
    if not legs:
        return None
    raw_points = legs[0].get("points") or []
    coordinates = [
        [float(pt["latitude"]), float(pt["longitude"])]
        for pt in raw_points
        if isinstance(pt, dict) and "latitude" in pt and "longitude" in pt
    ]
    if len(coordinates) < 2:
        return None

    summary = route.get("summary") or {}
    total_distance = float(round(summary.get("lengthInMeters") or 0))
    estimated_duration = float(round(summary.get("travelTimeInSeconds") or 0))
    traffic_delay = int(max(0, round(summary.get("trafficDelayInSeconds") or 0)))
    traffic_length = int(max(0, round(summary.get("trafficLengthInMeters") or 0)))
    if total_distance <= 0:
        return None

    raw_instructions = ((route.get("guidance") or {}).get("instructions") or [])[:10]
    dest_label = target_name or "điểm đến"
    steps: list[dict[str, Any]] = []
    for idx, instr in enumerate(raw_instructions):
        cur_offset = float(instr.get("routeOffsetInMeters") or 0)
        next_offset = (
            float(raw_instructions[idx + 1].get("routeOffsetInMeters") or cur_offset)
            if idx + 1 < len(raw_instructions)
            else total_distance
        )
        cur_time = float(instr.get("travelTimeInSeconds") or 0)
        next_time = (
            float(raw_instructions[idx + 1].get("travelTimeInSeconds") or cur_time)
            if idx + 1 < len(raw_instructions)
            else estimated_duration
        )
        dist_m = float(max(0, round(next_offset - cur_offset)))
        dur_s = float(max(0, round(next_time - cur_time)))
        mtype = _maneuver_from_tomtom(str(instr.get("maneuver") or ""))
        if idx == 0:
            mtype = "depart"
        elif idx == len(raw_instructions) - 1:
            mtype = "arrive"
        msg = str(instr.get("message") or "").strip()
        street = str(instr.get("street") or "").strip()
        if language == "vi":
            msg = _localize_tomtom_message_vi(msg, street, mtype, dest_label)
        elif mtype == "arrive":
            msg = f"Arrived: {dest_label}" if not msg else f"{msg} · {dest_label}"
        elif not msg:
            msg = f"Continue toward {dest_label}"
        steps.append(
            {
                "instruction": msg,
                "distance_meters": dist_m if mtype != "arrive" else 0.0,
                "duration_seconds": dur_s if mtype != "arrive" else 0.0,
                "maneuver_type": mtype,
            }
        )

    if not steps:
        verb = _MODE_VERB_VI.get(travel_mode, "đi bộ")
        steps = [
            {
                "instruction": f"Bắt đầu {verb} tới {dest_label}",
                "distance_meters": total_distance,
                "duration_seconds": estimated_duration,
                "maneuver_type": "depart",
            },
            {
                "instruction": f"Đến nơi: {dest_label}",
                "distance_meters": 0.0,
                "duration_seconds": 0.0,
                "maneuver_type": "arrive",
            },
        ]

    return {
        "coordinates": coordinates,
        "total_distance_meters": total_distance,
        "estimated_duration_seconds": estimated_duration,
        "traffic_delay_seconds": traffic_delay,
        "traffic_length_meters": traffic_length,
        "steps": steps,
        "provider": "tomtom",
    }


async def fetch_from_osrm(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    target_name: str,
    travel_mode: TravelMode = "walking",
) -> Optional[dict[str, Any]]:
    """Fetch real route from FOSSGIS OSRM (`routed-foot` for walking, `routed-car` for motorbike/car)."""
    if travel_mode == "walking":
        base = settings.OSRM_BASE_URL.rstrip("/")
        profile = "foot"
    else:
        base = FOSSGIS_CAR_OSRM_BASE
        profile = "driving"

    url = (
        f"{base}/route/v1/{profile}/{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
        "?overview=full&geometries=geojson&steps=true"
    )
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return None
            data = resp.json()
    except Exception:
        return None

    routes = data.get("routes") or []
    if not routes:
        return None
    route = routes[0]
    raw_coords = (route.get("geometry") or {}).get("coordinates") or []
    if not raw_coords:
        return None

    # GeoJSON is [lng, lat] -> Mobile expects [lat, lng]
    coordinates = [[float(c[1]), float(c[0])] for c in raw_coords if len(c) >= 2]
    if len(coordinates) < 2:
        return None

    legs = route.get("legs") or []
    raw_steps = legs[0].get("steps") or [] if legs else []
    filtered_steps = [
        s
        for s in raw_steps
        if (s.get("distance") or 0) > 0 or (s.get("maneuver") or {}).get("type") == "arrive"
    ][:8]

    # Motorbike in HCMC traffic is typically ~12% slower on highways / ~10% nimbler in city -> ~1.08x car OSRM baseline
    duration_scale = 1.08 if travel_mode == "motorbike" else 1.0
    verb = _MODE_VERB_VI.get(travel_mode, "đi bộ")

    steps: list[dict[str, Any]] = []
    dest_label = target_name or "điểm đến"
    total_step_count = len(filtered_steps)
    for idx, step in enumerate(filtered_steps):
        name = (step.get("name") or "").strip()
        road = f" đường {name}" if name else " tuyến phố tiếp theo"
        maneuver = step.get("maneuver") or {}
        modifier = str(maneuver.get("modifier") or "")
        is_first = idx == 0
        is_last = idx == total_step_count - 1 or maneuver.get("type") == "arrive"

        maneuver_type = _maneuver_from_modifier(modifier)
        instruction = f"Đi tiếp theo{road}"
        if is_first:
            maneuver_type = "depart"
            instruction = f"Bắt đầu {verb} vào{road}"
        elif is_last:
            maneuver_type = "arrive"
            instruction = f"Đến nơi: {dest_label}"
        elif maneuver_type == "turn-left":
            instruction = f"Rẽ trái vào{road}"
        elif maneuver_type == "turn-right":
            instruction = f"Rẽ phải vào{road}"

        steps.append(
            {
                "instruction": instruction,
                "distance_meters": float(max(5, round(step.get("distance") or 0))),
                "duration_seconds": float(max(5, round((step.get("duration") or 0) * duration_scale))),
                "maneuver_type": maneuver_type,
            }
        )

    return {
        "coordinates": coordinates,
        "total_distance_meters": float(round(route.get("distance") or 0)),
        "estimated_duration_seconds": float(round((route.get("duration") or 0) * duration_scale)),
        "steps": steps,
        "provider": "osrm",
    }


async def fetch_from_goong(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    target_name: str,
    travel_mode: TravelMode = "walking",
) -> Optional[dict[str, Any]]:
    """Fallback route via Goong Direction API (server-side API key, mode-aware vehicle)."""
    if not settings.has_goong:
        return None

    vehicle = "car" if travel_mode == "car" else "bike"
    params = {
        "origin": f"{origin_lat},{origin_lng}",
        "destination": f"{dest_lat},{dest_lng}",
        "vehicle": vehicle,
        "api_key": settings.GOONG_API_KEY.strip(),
    }
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS) as client:
            resp = await client.get(GOONG_DIRECTION_URL, params=params)
            if resp.status_code != 200:
                return None
            data = resp.json()
    except Exception:
        return None

    routes = data.get("routes") or []
    if not routes:
        return None
    route = routes[0]
    legs = route.get("legs") or []
    if not legs:
        return None
    leg = legs[0]

    encoded = (route.get("overview_polyline") or {}).get("points") or ""
    coordinates = decode_polyline(encoded) if encoded else []
    if len(coordinates) < 2:
        return None

    total_distance = float(round((leg.get("distance") or {}).get("value") or 0))
    if total_distance <= 0:
        return None

    if travel_mode == "walking":
        estimated_duration = float(round(total_distance / 1.25))
    else:
        raw_dur = float((leg.get("duration") or {}).get("value") or 0)
        estimated_duration = raw_dur if raw_dur > 0 else float(estimate_travel_seconds(total_distance, travel_mode))

    raw_steps = (leg.get("steps") or [])[:8]
    dest_label = target_name or "điểm đến"
    steps: list[dict[str, Any]] = []
    for idx, step in enumerate(raw_steps):
        dist_m = float(max(5, round((step.get("distance") or {}).get("value") or 0)))
        text = _strip_html(step.get("html_instructions") or "") or "Đi tiếp theo tuyến phố"
        if idx == 0:
            mtype = "depart"
        elif idx == len(raw_steps) - 1:
            mtype = "arrive"
        else:
            mtype = _maneuver_from_modifier(str(step.get("maneuver") or ""))
        instruction = f"{text} · Đến nơi: {dest_label}" if idx == len(raw_steps) - 1 else text
        step_dur = (
            float(round(dist_m / 1.25))
            if travel_mode == "walking"
            else float(max(5, round((step.get("duration") or {}).get("value") or estimate_travel_seconds(dist_m, travel_mode))))
        )
        steps.append(
            {
                "instruction": instruction,
                "distance_meters": dist_m,
                "duration_seconds": step_dur,
                "maneuver_type": mtype,
            }
        )

    return {
        "coordinates": coordinates,
        "total_distance_meters": total_distance,
        "estimated_duration_seconds": estimated_duration,
        "steps": steps,
        "provider": "goong",
    }


def build_fallback_route(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    target_name: str,
    travel_mode: TravelMode = "walking",
) -> dict[str, Any]:
    """Build a realistic curved offline Haversine route when external providers fail."""
    straight_dist = haversine_meters(origin_lat, origin_lng, dest_lat, dest_lng)
    factor = 1.25 if travel_mode == "walking" else 1.3
    total_distance_meters = float(max(50, round(straight_dist * factor)))
    estimated_duration_seconds = (
        float(estimate_walking_seconds(straight_dist))
        if travel_mode == "walking"
        else float(estimate_travel_seconds(straight_dist, travel_mode))
    )

    segments = 8
    coordinates: list[list[float]] = []
    for i in range(segments + 1):
        t = i / segments
        curve_offset = math.sin(t * math.pi) * 0.00045
        coordinates.append(
            [
                round(origin_lat + (dest_lat - origin_lat) * t + curve_offset, 6),
                round(origin_lng + (dest_lng - origin_lng) * t - curve_offset * 0.6, 6),
            ]
        )

    dest_label = target_name or "điểm đến"
    verb = _MODE_VERB_VI.get(travel_mode, "đi bộ")
    steps = [
        {
            "instruction": f"Di chuyển ({verb}) theo hướng {dest_label} (tuyến nội suy dự phòng)",
            "distance_meters": total_distance_meters,
            "duration_seconds": estimated_duration_seconds,
            "maneuver_type": "depart",
        },
        {
            "instruction": f"Đến nơi: {dest_label}",
            "distance_meters": 0.0,
            "duration_seconds": 0.0,
            "maneuver_type": "arrive",
        },
    ]

    return {
        "coordinates": coordinates,
        "total_distance_meters": total_distance_meters,
        "estimated_duration_seconds": estimated_duration_seconds,
        "steps": steps,
        "provider": "fallback",
    }


async def get_walking_route(
    db: AsyncSession,
    request: WalkingRouteRequest,
) -> WalkingRouteResponse:
    """Resolve multi-modal route via DB cache -> FOSSGIS OSRM -> Goong -> Offline fallback."""
    travel_mode: TravelMode = request.travel_mode or "walking"
    cache_key = build_route_cache_key(
        request.origin_lat,
        request.origin_lng,
        request.dest_lat,
        request.dest_lng,
        travel_mode=travel_mode,
    )
    now_utc = datetime.now(timezone.utc)

    # 1. Check DB cache
    existing_res = await db.execute(select(RouteCache).where(RouteCache.cache_key == cache_key))
    cached_row = existing_res.scalar_one_or_none()
    if cached_row is not None and _is_not_expired(cached_row.expires_at, now_utc):
        payload = cached_row.route_payload or {}
        steps = [RouteStepDTO(**s) for s in (payload.get("steps") or [])]
        anchored_coords, extra_m = _anchor_route_endpoints(
            payload.get("coordinates") or [],
            request.origin_lat,
            request.origin_lng,
            request.dest_lat,
            request.dest_lng,
        )
        return WalkingRouteResponse(
            origin=[request.origin_lat, request.origin_lng],
            destination=[request.dest_lat, request.dest_lng],
            target_id=request.target_id,
            target_name=request.target_name,
            target_type=request.target_type,
            coordinates=anchored_coords,
            total_distance_meters=float(round((payload.get("total_distance_meters") or 0.0) + extra_m)),
            estimated_duration_seconds=float(payload.get("estimated_duration_seconds") or 0.0),
            steps=steps,
            provider=cached_row.provider if cached_row.provider in ("tomtom", "osrm", "goong", "fallback") else "osrm",
            cached=True,
            travel_mode=travel_mode,
            traffic_delay_seconds=int(payload.get("traffic_delay_seconds") or 0),
            traffic_length_meters=int(payload.get("traffic_length_meters") or 0),
        )

    # 2. Try TomTom (traffic-aware, real motorcycle/car/pedestrian) -> FOSSGIS OSRM -> Goong -> Fallback
    route_data = await fetch_from_tomtom(
        request.origin_lat,
        request.origin_lng,
        request.dest_lat,
        request.dest_lng,
        request.target_name,
        travel_mode=travel_mode,
        language=request.language or "vi",
    )
    if route_data is None:
        route_data = await fetch_from_osrm(
            request.origin_lat,
            request.origin_lng,
            request.dest_lat,
            request.dest_lng,
            request.target_name,
            travel_mode=travel_mode,
        )
    if route_data is None:
        route_data = await fetch_from_goong(
            request.origin_lat,
            request.origin_lng,
            request.dest_lat,
            request.dest_lng,
            request.target_name,
            travel_mode=travel_mode,
        )
    if route_data is None:
        route_data = build_fallback_route(
            request.origin_lat,
            request.origin_lng,
            request.dest_lat,
            request.dest_lng,
            request.target_name,
            travel_mode=travel_mode,
        )

    anchored_coords, extra_m = _anchor_route_endpoints(
        route_data["coordinates"],
        request.origin_lat,
        request.origin_lng,
        request.dest_lat,
        request.dest_lng,
    )
    route_data["coordinates"] = anchored_coords
    if extra_m > 0:
        route_data["total_distance_meters"] = float(round(route_data["total_distance_meters"] + extra_m))

    provider = route_data["provider"]
    traffic_delay_seconds = int(route_data.get("traffic_delay_seconds") or 0)
    traffic_length_meters = int(route_data.get("traffic_length_meters") or 0)
    # 3. Cache non-fallback routes (5-min TTL for live-traffic TomTom routes, 7-day TTL for static OSRM/Goong)
    if provider != "fallback":
        expires_at = (
            now_utc + timedelta(minutes=TOMTOM_CACHE_TTL_MINUTES)
            if provider == "tomtom"
            else now_utc + timedelta(days=settings.ROUTE_CACHE_TTL_DAYS)
        )
        cache_payload = {
            "coordinates": route_data["coordinates"],
            "total_distance_meters": route_data["total_distance_meters"],
            "estimated_duration_seconds": route_data["estimated_duration_seconds"],
            "steps": route_data["steps"],
            "travel_mode": travel_mode,
            "traffic_delay_seconds": traffic_delay_seconds,
            "traffic_length_meters": traffic_length_meters,
        }
        if cached_row is not None:
            cached_row.origin_lat = request.origin_lat
            cached_row.origin_lng = request.origin_lng
            cached_row.dest_lat = request.dest_lat
            cached_row.dest_lng = request.dest_lng
            cached_row.provider = provider
            cached_row.route_payload = cache_payload
            cached_row.expires_at = expires_at
        else:
            db.add(
                RouteCache(
                    cache_key=cache_key,
                    origin_lat=request.origin_lat,
                    origin_lng=request.origin_lng,
                    dest_lat=request.dest_lat,
                    dest_lng=request.dest_lng,
                    provider=provider,
                    route_payload=cache_payload,
                    expires_at=expires_at,
                )
            )
        await db.commit()

    return WalkingRouteResponse(
        origin=[request.origin_lat, request.origin_lng],
        destination=[request.dest_lat, request.dest_lng],
        target_id=request.target_id,
        target_name=request.target_name,
        target_type=request.target_type,
        coordinates=route_data["coordinates"],
        total_distance_meters=route_data["total_distance_meters"],
        estimated_duration_seconds=route_data["estimated_duration_seconds"],
        steps=[RouteStepDTO(**s) for s in route_data["steps"]],
        provider=provider,
        cached=False,
        travel_mode=travel_mode,
        traffic_delay_seconds=traffic_delay_seconds,
        traffic_length_meters=traffic_length_meters,
    )
