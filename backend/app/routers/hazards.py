"""Map Hazards Router: Strictly Real-Time Automated Feeds + Admin Official Overrides.

No user/community self-reporting endpoints — hazards are continuously synced from:
- Open-Meteo Live Weather & GloFAS River Flood API (free, zero key)
- UN/EU GDACS Live Disaster Alerts API (free, zero key)
- TomTom Traffic Incidents v5 API (free tier when `TOMTOM_API_KEY` is configured)
- Official Admin dashboard alerts (`POST/DELETE /api/v1/admin/hazards`)
"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import require_admin
from app.models.entities import Profile
from app.schemas.dto import (
    MapHazardCreateRequest,
    MapHazardOut,
    MapHazardsResponse,
)
from app.services.demo_sim_service import get_demo_injected_hazards
from app.services.map_hazards_service import (
    build_hazards_geojson,
    create_admin_hazard,
    deactivate_hazard,
    fetch_tomtom_traffic_flow_tile,
    fetch_tomtom_traffic_flow_vector_tile,
    list_active_hazards,
)

router = APIRouter(tags=["Map & Hazards"])


@router.get("/map/hazards", response_model=MapHazardsResponse)
async def get_map_hazards(
    zone_path: Optional[str] = Query(
        default=None,
        description="Lọc phân cấp theo vùng địa lý (VD: `hcm`, `hcm.core`, `hcm.vung_tau`).",
    ),
    hazard_type: Optional[str] = Query(
        default=None,
        description="Lọc theo loại: `flood`, `heavy_traffic`, `storm`, `road_closure`.",
    ),
    weather_condition: Optional[str] = Query(
        default=None,
        description="Tùy chọn ghi đè thời tiết (`clear | cloudy | rain | storm`) để kiểm thử/fallback.",
    ),
    rain_mm: Optional[float] = Query(default=None, ge=0.0, description="Lượng mưa (mm/h)."),
    precipitation_prob: Optional[int] = Query(default=None, ge=0, le=100, description="Xác suất mưa (%)."),
    wind_kmh: Optional[float] = Query(default=None, ge=0.0, description="Tốc độ gió (km/h)."),
    include_risk_preview: bool = Query(
        default=False,
        description="Bật để xem trước 15 điểm trũng dễ ngập ngay cả khi trời nắng.",
    ),
    live_sync: bool = Query(
        default=True,
        description="Tự động đồng bộ realtime từ Open-Meteo, GDACS & TomTom (cache 5 phút).",
    ),
    force_refresh: bool = Query(
        default=False,
        description="Bỏ qua cache 5 phút và kéo dữ liệu realtime mới nhất ngay lập tức.",
    ),
    db: AsyncSession = Depends(get_db),
) -> MapHazardsResponse:
    items, sources_status, last_synced_at = await list_active_hazards(
        db,
        zone_path=zone_path,
        hazard_type=hazard_type,
        weather_condition=weather_condition,
        rain_mm=rain_mm,
        precipitation_prob=precipitation_prob,
        wind_kmh=wind_kmh,
        include_risk_preview=include_risk_preview,
        live_sync=live_sync,
        force_refresh=force_refresh,
    )
    demo_hazards = get_demo_injected_hazards()
    if demo_hazards:
        if hazard_type:
            demo_hazards = [h for h in demo_hazards if h["hazard_type"] == hazard_type]
        existing_ids = {str(it.get("id")) for it in items}
        items = [h for h in demo_hazards if str(h["id"]) not in existing_ids] + list(items)
    return MapHazardsResponse(
        total=len(items),
        items=[MapHazardOut(**it) for it in items],
        geojson=build_hazards_geojson(items),
        sources_status={
            **sources_status,
            "traffic_flow_tiles": "enabled" if bool((settings.TOMTOM_API_KEY or "").strip()) else "unconfigured",
        },
        last_synced_at=last_synced_at,
    )


@router.get("/map/traffic-tiles/{z}/{x}/{y}.pbf")
async def get_traffic_flow_vector_tile(z: int, x: int, y: int) -> Response:
    """Proxy TomTom Traffic Flow Vector Tiles (`.pbf` MVT) for razor-sharp road-aligned congestion."""
    tile_bytes = await fetch_tomtom_traffic_flow_vector_tile(z, x, y)
    if not tile_bytes:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return Response(
        content=tile_bytes,
        media_type="application/x-protobuf",
        headers={"Cache-Control": "public, max-age=180, stale-while-revalidate=120"},
    )


@router.get("/map/traffic-tiles/{z}/{x}/{y}.png")
async def get_traffic_flow_tile(z: int, x: int, y: int) -> Response:
    """Proxy TomTom Traffic Flow `relative-delay` tiles (shows ONLY congested roads, no green clutter)."""
    tile_bytes = await fetch_tomtom_traffic_flow_tile(z, x, y)
    if not tile_bytes:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return Response(
        content=tile_bytes,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=120"},
    )


@router.post("/admin/hazards", response_model=MapHazardOut, status_code=status.HTTP_201_CREATED)
async def admin_create_hazard(
    payload: MapHazardCreateRequest,
    admin_user: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> MapHazardOut:
    item = await create_admin_hazard(
        db,
        hazard_type=payload.hazard_type,
        severity=payload.severity,
        title=payload.title,
        description=payload.description,
        center_lat=payload.center_lat,
        center_lng=payload.center_lng,
        radius_meters=payload.radius_meters,
        ttl_minutes=payload.ttl_minutes,
        created_by=admin_user.id,
    )
    return MapHazardOut(**item)


@router.delete("/admin/hazards/{hazard_id}", status_code=status.HTTP_200_OK)
async def admin_delete_hazard(
    hazard_id: str,
    _admin_user: Profile = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    ok = await deactivate_hazard(db, hazard_id)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hazard not found")
    return {"deactivated": True, "hazard_id": hazard_id}
