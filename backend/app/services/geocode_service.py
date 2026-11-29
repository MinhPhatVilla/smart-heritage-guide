"""Multi-provider Vietnam Geocoding & Reverse-Geocoding Proxy Service.

Provider priority (zero-config accurate house-number lookup in Vietnam):
  1. Direct Coordinates / Google Maps link parser (`@lat,lng`, `?q=lat,lng`, `lat, lng`)
  2. Goong Maps Place Autocomplete + Place Detail (auto-enabled when `GOONG_API_KEY` is set)
  3. ArcGIS World Geocoding Service (`findAddressCandidates`, free, supports house-number interpolation)
  4. OpenStreetMap Nominatim (Backend proxy with valid User-Agent + street-level fallback)

Includes an in-memory TTL cache (10 min) so live typing stays responsive and rate-limit safe.
"""

from __future__ import annotations

import asyncio
import math
import re
import time
from typing import Any, Optional
from urllib.parse import unquote

import httpx

from app.core.config import settings
from app.schemas.dto import (
    GeocodeMatchQuality,
    GeocodeReverseResponse,
    GeocodeSuggestionItem,
    GeocodeSuggestResponse,
)

DEFAULT_HCMC_LAT = 10.7775
DEFAULT_HCMC_LNG = 106.6990

ARCGIS_FIND_URL = (
    "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates"
)
ARCGIS_REVERSE_URL = (
    "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode"
)
NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
GOONG_AUTOCOMPLETE_URL = "https://rsapi.goong.io/Place/AutoComplete"
GOONG_PLACE_DETAIL_URL = "https://rsapi.goong.io/Place/Detail"

USER_AGENT = "SmartHeritageGuide/1.0 (https://github.com/MinhPhatVilla/smart-heritage-guide)"
HTTP_TIMEOUT_SECONDS = 5.5
CACHE_TTL_SECONDS = 600.0
CACHE_MAX_ITEMS = 256

# Simple bounded in-memory TTL cache
_suggest_cache: dict[str, tuple[float, GeocodeSuggestResponse]] = {}
_reverse_cache: dict[str, tuple[float, GeocodeReverseResponse]] = {}

# Coordinate & Google Maps URL patterns
_AT_COORD_RE = re.compile(r"@(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})")
_BANG_COORD_RE = re.compile(r"!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})")
_QUERY_COORD_RE = re.compile(r"(?:[?&](?:q|ll|center)=)(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})")
_RAW_COORD_RE = re.compile(r"^\s*(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})\s*$")
_LEADING_HOUSE_RE = re.compile(r"^\s*(?:số\s*)?\d+[A-Za-z]?(?:/\d+[A-Za-z]?)*\s+(.+)$", re.IGNORECASE)


def _prune_cache(store: dict[str, tuple[float, Any]]) -> None:
    if len(store) < CACHE_MAX_ITEMS:
        return
    now = time.monotonic()
    expired = [k for k, (ts, _) in store.items() if now - ts > CACHE_TTL_SECONDS]
    for k in expired:
        store.pop(k, None)
    if len(store) >= CACHE_MAX_ITEMS:
        oldest = sorted(store.items(), key=lambda kv: kv[1][0])[: CACHE_MAX_ITEMS // 2]
        for k, _ in oldest:
            store.pop(k, None)


def _is_valid_vietnam_coord(lat: float, lng: float) -> bool:
    return 7.0 <= lat <= 24.5 and 101.5 <= lng <= 112.0


def extract_coords_from_input(raw_query: str) -> Optional[tuple[float, float]]:
    """Extract (lat, lng) if the user pasted raw coordinates or a Google Maps link."""
    text = unquote((raw_query or "").strip())
    if not text:
        return None
    for pattern in (_BANG_COORD_RE, _AT_COORD_RE, _QUERY_COORD_RE, _RAW_COORD_RE):
        match = pattern.search(text)
        if match:
            try:
                lat = float(match.group(1))
                lng = float(match.group(2))
            except ValueError:
                continue
            if -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0:
                return (round(lat, 6), round(lng, 6))
    return None


def _normalize_city_label(district: str, city: str) -> Optional[str]:
    clean_city = (city or "").strip()
    clean_city = re.sub(
        r"^(?:Thành phố Hồ Chí Minh|TP\.?\s*Hồ Chí Minh|Ho Chi Minh City|Ho Chi Minh)$",
        "TP.HCM",
        clean_city,
        flags=re.IGNORECASE,
    )
    clean_dist = (district or "").strip()
    if clean_dist and clean_city:
        if clean_dist.lower() == clean_city.lower():
            return clean_city
        return f"{clean_dist} · {clean_city}"
    return clean_city or clean_dist or None


def _clean_vietnam_suffix(address: str) -> str:
    cleaned = (address or "").strip()
    cleaned = re.sub(r",?\s*(?:VNM|Vietnam|Việt Nam)\s*$", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip(" ,")


def _distance_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))


def _dedupe_suggestions(items: list[GeocodeSuggestionItem], limit: int) -> list[GeocodeSuggestionItem]:
    result: list[GeocodeSuggestionItem] = []
    for item in items:
        is_dup = False
        for existing in result:
            same_text = existing.short_address.lower() == item.short_address.lower()
            near = _distance_meters(existing.lat, existing.lng, item.lat, item.lng) < 35.0
            if same_text or (near and existing.match_quality == item.match_quality):
                is_dup = True
                break
        if not is_dup:
            result.append(item)
        if len(result) >= limit:
            break
    return result


async def _fetch_goong_suggestions(
    client: httpx.AsyncClient,
    query: str,
    bias_lat: float,
    bias_lng: float,
    limit: int,
) -> list[GeocodeSuggestionItem]:
    api_key = settings.GOONG_API_KEY.strip()
    if not api_key:
        return []
    try:
        ac_resp = await client.get(
            GOONG_AUTOCOMPLETE_URL,
            params={
                "api_key": api_key,
                "input": query,
                "location": f"{bias_lat},{bias_lng}",
                "limit": str(limit),
            },
        )
        if ac_resp.status_code != 200:
            return []
        predictions = (ac_resp.json() or {}).get("predictions") or []
        if not predictions:
            return []

        async def _resolve_place(pred: dict[str, Any]) -> Optional[GeocodeSuggestionItem]:
            place_id = pred.get("place_id")
            if not place_id:
                return None
            try:
                det_resp = await client.get(
                    GOONG_PLACE_DETAIL_URL,
                    params={"api_key": api_key, "place_id": place_id},
                )
                if det_resp.status_code != 200:
                    return None
                res = (det_resp.json() or {}).get("result") or {}
                loc = (res.get("geometry") or {}).get("location") or {}
                lat = float(loc.get("lat"))
                lng = float(loc.get("lng"))
                compound = pred.get("compound") or {}
                district_city = _normalize_city_label(
                    str(compound.get("district") or ""),
                    str(compound.get("province") or ""),
                )
                formatted = _clean_vietnam_suffix(
                    str(res.get("formatted_address") or pred.get("description") or "")
                )
                if not formatted:
                    return None
                return GeocodeSuggestionItem(
                    lat=round(lat, 6),
                    lng=round(lng, 6),
                    short_address=formatted,
                    display_name=formatted,
                    district_city=district_city,
                    match_quality="exact",
                    provider="goong",
                )
            except Exception:
                return None

        resolved = await asyncio.gather(*[_resolve_place(p) for p in predictions[:limit]])
        return [r for r in resolved if r is not None]
    except Exception:
        return []


def _classify_arcgis_quality(addr_type: str, has_house_number: bool) -> GeocodeMatchQuality:
    t = (addr_type or "").lower()
    if t in ("pointaddress", "subaddress", "streetaddress", "streetint") or has_house_number:
        return "exact"
    if t in ("streetname", "poi", "buildingname"):
        return "street" if t == "streetname" else "place"
    return "area"


async def _fetch_arcgis_suggestions(
    client: httpx.AsyncClient,
    query: str,
    bias_lat: float,
    bias_lng: float,
    limit: int,
) -> list[GeocodeSuggestionItem]:
    try:
        resp = await client.get(
            ARCGIS_FIND_URL,
            params={
                "f": "json",
                "singleLine": query,
                "countryCode": "VNM",
                "location": f"{bias_lng},{bias_lat}",
                "outFields": "Addr_type,StAddr,AddNum,District,City,Region,Subregion,PlaceName,Match_addr",
                "maxLocations": str(max(limit, 5)),
                "langCode": "VI",
            },
        )
        if resp.status_code != 200:
            return []
        candidates = (resp.json() or {}).get("candidates") or []
        items: list[GeocodeSuggestionItem] = []
        for cand in candidates:
            score = float(cand.get("score") or 0.0)
            if score < 60.0:
                continue
            loc = cand.get("location") or {}
            lat = loc.get("y")
            lng = loc.get("x")
            if lat is None or lng is None:
                continue
            lat_f = float(lat)
            lng_f = float(lng)
            if not _is_valid_vietnam_coord(lat_f, lng_f):
                continue

            attrs = cand.get("attributes") or {}
            match_addr = _clean_vietnam_suffix(
                str(attrs.get("Match_addr") or cand.get("address") or "")
            )
            if not match_addr:
                continue
            district = str(attrs.get("District") or attrs.get("Subregion") or "")
            city = str(attrs.get("City") or attrs.get("Region") or "")
            district_city = _normalize_city_label(district, city)
            has_num = bool(str(attrs.get("AddNum") or "").strip())
            quality = _classify_arcgis_quality(str(attrs.get("Addr_type") or ""), has_num)

            items.append(
                GeocodeSuggestionItem(
                    lat=round(lat_f, 6),
                    lng=round(lng_f, 6),
                    short_address=match_addr,
                    display_name=match_addr,
                    district_city=district_city,
                    match_quality=quality,
                    provider="arcgis",
                )
            )
        return items
    except Exception:
        return []


def _format_nominatim_item(raw: dict[str, Any]) -> Optional[GeocodeSuggestionItem]:
    try:
        lat = float(raw["lat"])
        lng = float(raw["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    if not _is_valid_vietnam_coord(lat, lng):
        return None

    addr = raw.get("address") or {}
    house = str(addr.get("house_number") or "").strip()
    road = str(addr.get("road") or "").strip()
    street = " ".join(p for p in (house, road) if p).strip()
    ward = str(
        addr.get("quarter") or addr.get("suburb") or addr.get("neighbourhood") or ""
    ).strip()
    district = str(
        addr.get("city_district")
        or addr.get("district")
        or addr.get("county")
        or addr.get("town")
        or ""
    ).strip()
    city = str(addr.get("city") or addr.get("state") or "").strip()

    parts_raw = [street or str(raw.get("name") or "").strip(), ward, district, city]
    parts: list[str] = []
    for p in parts_raw:
        if p and not any(p.lower() == x.lower() for x in parts):
            parts.append(p)

    short_address = _clean_vietnam_suffix(
        ", ".join(parts) if parts else str(raw.get("display_name") or "")
    )
    if not short_address:
        return None

    quality: GeocodeMatchQuality = (
        "exact" if house else ("street" if road else "place")
    )
    return GeocodeSuggestionItem(
        lat=round(lat, 6),
        lng=round(lng, 6),
        short_address=short_address,
        display_name=_clean_vietnam_suffix(str(raw.get("display_name") or short_address)),
        district_city=_normalize_city_label(district, city),
        match_quality=quality,
        provider="nominatim",
    )


async def _fetch_nominatim_suggestions(
    client: httpx.AsyncClient,
    query: str,
    limit: int,
) -> list[GeocodeSuggestionItem]:
    async def _call(q_text: str) -> list[GeocodeSuggestionItem]:
        try:
            resp = await client.get(
                NOMINATIM_SEARCH_URL,
                params={
                    "format": "jsonv2",
                    "addressdetails": "1",
                    "countrycodes": "vn",
                    "limit": str(limit),
                    "accept-language": "vi",
                    "q": q_text,
                },
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
            )
            if resp.status_code != 200:
                return []
            rows = resp.json()
            if not isinstance(rows, list):
                return []
            out: list[GeocodeSuggestionItem] = []
            for r in rows:
                parsed = _format_nominatim_item(r)
                if parsed is not None:
                    out.append(parsed)
            return out
        except Exception:
            return []

    first = await _call(query)
    if first:
        return first

    # Nếu OSM không có số nhà, tự thử tìm theo tên đường + phường/quận
    m = _LEADING_HOUSE_RE.match(query)
    if m and len(m.group(1).strip()) >= 4:
        street_only = await _call(m.group(1).strip())
        if street_only:
            return street_only
    return []


async def reverse_geocode_vietnam(
    lat: float,
    lng: float,
) -> GeocodeReverseResponse:
    """Resolve a (lat, lng) coordinate into a readable Vietnamese street address."""
    cache_key = f"{round(lat, 5):.5f},{round(lng, 5):.5f}"
    cached = _reverse_cache.get(cache_key)
    if cached and (time.monotonic() - cached[0] < CACHE_TTL_SECONDS):
        return cached[1]

    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
        # 1. ArcGIS reverseGeocode (accurate house-number interpolation in Vietnam, free)
        try:
            resp = await client.get(
                ARCGIS_REVERSE_URL,
                params={
                    "f": "json",
                    "location": f"{lng},{lat}",
                    "langCode": "VI",
                },
            )
            if resp.status_code == 200:
                addr = (resp.json() or {}).get("address") or {}
                match_addr = _clean_vietnam_suffix(
                    str(addr.get("Match_addr") or addr.get("LongLabel") or addr.get("Address") or "")
                )
                if match_addr:
                    district_city = _normalize_city_label(
                        str(addr.get("District") or addr.get("Subregion") or ""),
                        str(addr.get("City") or addr.get("Region") or ""),
                    )
                    result = GeocodeReverseResponse(
                        lat=round(lat, 6),
                        lng=round(lng, 6),
                        short_address=match_addr,
                        district_city=district_city,
                        provider="arcgis",
                    )
                    _prune_cache(_reverse_cache)
                    _reverse_cache[cache_key] = (time.monotonic(), result)
                    return result
        except Exception:
            pass

        # 2. Nominatim reverse fallback
        try:
            resp = await client.get(
                NOMINATIM_REVERSE_URL,
                params={
                    "format": "jsonv2",
                    "addressdetails": "1",
                    "accept-language": "vi",
                    "lat": str(lat),
                    "lon": str(lng),
                },
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
            )
            if resp.status_code == 200:
                parsed = _format_nominatim_item(resp.json() or {})
                if parsed is not None:
                    result = GeocodeReverseResponse(
                        lat=round(lat, 6),
                        lng=round(lng, 6),
                        short_address=parsed.short_address,
                        district_city=parsed.district_city,
                        provider="nominatim",
                    )
                    _prune_cache(_reverse_cache)
                    _reverse_cache[cache_key] = (time.monotonic(), result)
                    return result
        except Exception:
            pass

    return GeocodeReverseResponse(
        lat=round(lat, 6),
        lng=round(lng, 6),
        short_address=f"{lat:.5f}, {lng:.5f}",
        district_city=None,
        provider="fallback",
    )


async def suggest_vietnam_addresses(
    query: str,
    *,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    limit: int = 5,
) -> GeocodeSuggestResponse:
    """Return high-accuracy Vietnam address suggestions (house numbers, streets, Google Maps links)."""
    cleaned = (query or "").strip()
    if len(cleaned) < 2:
        return GeocodeSuggestResponse(query=cleaned, provider="none", items=[])

    bias_lat = lat if lat is not None else DEFAULT_HCMC_LAT
    bias_lng = lng if lng is not None else DEFAULT_HCMC_LNG

    # 1. Direct coordinates or Google Maps share link -> exact pin + reverse address
    direct_coords = extract_coords_from_input(cleaned)
    if direct_coords is not None:
        c_lat, c_lng = direct_coords
        rev = await reverse_geocode_vietnam(c_lat, c_lng)
        item = GeocodeSuggestionItem(
            lat=c_lat,
            lng=c_lng,
            short_address=rev.short_address,
            display_name=rev.short_address,
            district_city=rev.district_city,
            match_quality="exact",
            provider="direct_coords",
        )
        return GeocodeSuggestResponse(
            query=cleaned,
            provider="direct_coords",
            items=[item],
        )

    cache_key = f"{cleaned.lower()}|{round(bias_lat, 2)}|{round(bias_lng, 2)}|{limit}"
    cached = _suggest_cache.get(cache_key)
    if cached and (time.monotonic() - cached[0] < CACHE_TTL_SECONDS):
        return cached[1]

    # Auto-hint TP.HCM context if user typed a bare Vietnamese street address without city
    lower = cleaned.lower()
    has_region_hint = any(
        k in lower
        for k in (
            "hồ chí minh",
            "ho chi minh",
            "tp.hcm",
            "tphcm",
            "hcm",
            "sài gòn",
            "sai gon",
            "vũng tàu",
            "vung tau",
            "bình dương",
            "binh duong",
            "côn đảo",
            "con dao",
            "hà nội",
            "đà nẵng",
        )
    )
    enriched_query = cleaned if has_region_hint else f"{cleaned}, TP. Hồ Chí Minh"

    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS) as client:
        # 2. Goong Maps first if configured (best Vietnam house-number & alley coverage)
        if settings.GOONG_API_KEY.strip():
            goong_items = await _fetch_goong_suggestions(
                client, cleaned, bias_lat, bias_lng, limit
            )
            if goong_items:
                res = GeocodeSuggestResponse(
                    query=cleaned,
                    provider="goong",
                    items=_dedupe_suggestions(goong_items, limit),
                )
                _prune_cache(_suggest_cache)
                _suggest_cache[cache_key] = (time.monotonic(), res)
                return res

        # 3. Query ArcGIS (house-number interpolation) + Nominatim fallback concurrently
        arcgis_task = _fetch_arcgis_suggestions(
            client, enriched_query, bias_lat, bias_lng, limit
        )
        nominatim_task = _fetch_nominatim_suggestions(client, enriched_query, limit)
        arcgis_items, nominatim_items = await asyncio.gather(arcgis_task, nominatim_task)

        # If enriched query had no ArcGIS hits and original was different, try original query too
        if not arcgis_items and enriched_query != cleaned:
            arcgis_items = await _fetch_arcgis_suggestions(
                client, cleaned, bias_lat, bias_lng, limit
            )

        # Prioritize exact house-number matches first, then ArcGIS, then Nominatim
        combined = sorted(
            [*arcgis_items, *nominatim_items],
            key=lambda it: (
                0 if it.match_quality == "exact" else 1 if it.match_quality == "street" else 2,
                0 if it.provider == "arcgis" else 1,
            ),
        )
        deduped = _dedupe_suggestions(combined, limit)
        provider = deduped[0].provider if deduped else "none"
        res = GeocodeSuggestResponse(
            query=cleaned,
            provider=provider,
            items=deduped,
        )
        if deduped:
            _prune_cache(_suggest_cache)
            _suggest_cache[cache_key] = (time.monotonic(), res)
        return res
