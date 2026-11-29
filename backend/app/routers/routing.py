"""Walking Route & Vietnam Geocoding Proxy router (`/api/v1/routing/*`)."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas.dto import (
    GeocodeReverseResponse,
    GeocodeSuggestResponse,
    WalkingRouteRequest,
    WalkingRouteResponse,
)
from app.services.geocode_service import (
    reverse_geocode_vietnam,
    suggest_vietnam_addresses,
)
from app.services.routing_service import get_walking_route

router = APIRouter(prefix="/routing", tags=["Routing"])


@router.post(
    "/walking",
    response_model=WalkingRouteResponse,
    summary="Chỉ đường đi bộ qua Backend Proxy (DB Cache → OSRM → Goong → Fallback)",
)
async def calculate_walking_route(
    payload: WalkingRouteRequest,
    db: AsyncSession = Depends(get_db),
) -> WalkingRouteResponse:
    """Compute or retrieve a cached walking route matching the Mobile `WalkingRouteResult` contract."""
    return await get_walking_route(db, payload)


@router.get(
    "/geocode/suggest",
    response_model=GeocodeSuggestResponse,
    summary="Gợi ý địa chỉ chính xác tại Việt Nam (Số nhà, tên đường, Google Maps link)",
)
async def geocode_suggest(
    q: str = Query(..., min_length=1, max_length=300, description="Địa chỉ, số nhà hoặc link Google Maps"),
    lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    limit: int = Query(default=5, ge=1, le=10),
) -> GeocodeSuggestResponse:
    """Return high-accuracy Vietnam address autocomplete suggestions via Backend proxy."""
    return await suggest_vietnam_addresses(q, lat=lat, lng=lng, limit=limit)


@router.get(
    "/geocode/reverse",
    response_model=GeocodeReverseResponse,
    summary="Tra ngược tọa độ GPS (lat, lng) sang số nhà / tên đường Việt Nam",
)
async def geocode_reverse(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
) -> GeocodeReverseResponse:
    """Reverse-geocode a coordinate into a clean Vietnamese street address."""
    return await reverse_geocode_vietnam(lat, lng)
