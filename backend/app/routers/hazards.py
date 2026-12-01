"""Map Hazards Router: Unified 3-Tier Flood, Heavy Traffic, Storm & Road-Closure Feed."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_optional_user, require_admin
from app.models.entities import Profile
from app.schemas.dto import (
    MapHazardCreateRequest,
    MapHazardOut,
    MapHazardReportRequest,
    MapHazardsResponse,
)
from app.services.map_hazards_service import (
    build_hazards_geojson,
    create_admin_hazard,
    deactivate_hazard,
    list_active_hazards,
    submit_community_hazard_report,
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
    weather_condition: str = Query(
        default="clear",
        description="Điều kiện thời tiết thực tế (`clear | cloudy | rain | storm`) để tự kích hoạt vùng trũng ngập.",
    ),
    rain_mm: float = Query(default=0.0, ge=0.0, description="Lượng mưa thực tế (mm/h)."),
    precipitation_prob: int = Query(default=0, ge=0, le=100, description="Xác suất mưa (%)."),
    wind_kmh: float = Query(default=0.0, ge=0.0, description="Tốc độ gió (km/h)."),
    include_risk_preview: bool = Query(
        default=False,
        description="Bật để xem trước tất cả điểm trũng dễ ngập ngay cả khi trời nắng.",
    ),
    db: AsyncSession = Depends(get_db),
) -> MapHazardsResponse:
    items = await list_active_hazards(
        db,
        zone_path=zone_path,
        hazard_type=hazard_type,
        weather_condition=weather_condition,
        rain_mm=rain_mm,
        precipitation_prob=precipitation_prob,
        wind_kmh=wind_kmh,
        include_risk_preview=include_risk_preview,
    )
    return MapHazardsResponse(
        total=len(items),
        items=[MapHazardOut(**it) for it in items],
        geojson=build_hazards_geojson(items),
    )


@router.post("/map/hazards/report", response_model=MapHazardOut, status_code=status.HTTP_201_CREATED)
async def report_community_hazard(
    payload: MapHazardReportRequest,
    user: Optional[Profile] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> MapHazardOut:
    item = await submit_community_hazard_report(
        db,
        hazard_type=payload.hazard_type,
        severity=payload.severity,
        center_lat=payload.center_lat,
        center_lng=payload.center_lng,
        title=payload.title,
        description=payload.description,
        radius_meters=payload.radius_meters,
        reporter_id=user.id if user else None,
    )
    return MapHazardOut(**item)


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
