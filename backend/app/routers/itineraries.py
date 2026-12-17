"""Saved User Itineraries Router (`/api/v1/itineraries`) for Cloud Sync & Mid-Trip Progress."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.entities import Profile, SavedItinerary
from app.schemas.dto import (
    SavedItineraryCreateRequest,
    SavedItineraryListResponse,
    SavedItineraryOut,
    SavedItineraryUpdateRequest,
)

router = APIRouter(prefix="/itineraries", tags=["Saved Itineraries"])


def _merge_status_meta(
    plan_payload: dict[str, object],
    status_val: str,
    completed_at: str | None,
) -> dict[str, object]:
    out = dict(plan_payload or {})
    out["_status_meta"] = {
        "status": status_val,
        "completed_at": completed_at,
    }
    return out


def _serialize_saved(row: SavedItinerary) -> SavedItineraryOut:
    now_iso = datetime.now(timezone.utc).isoformat()
    raw_payload = dict(row.plan_payload) if isinstance(row.plan_payload, dict) else {}
    meta = raw_payload.pop("_status_meta", None)
    status_val = "in_progress" if row.is_active else "planned"
    completed_at = None
    if isinstance(meta, dict):
        if meta.get("status") in ("planned", "in_progress", "completed"):
            status_val = str(meta["status"])
        if meta.get("completed_at"):
            completed_at = str(meta["completed_at"])

    return SavedItineraryOut(
        id=row.id,
        title=row.title,
        zone_path=row.zone_path,
        num_days=row.num_days,
        transport_mode=row.transport_mode,
        pace=row.pace,
        preset_id=row.preset_id,
        is_active=bool(row.is_active),
        status=status_val,  # type: ignore[arg-type]
        completed_at=completed_at,
        plan_payload=raw_payload,
        completed_site_ids=list(row.completed_site_ids or []),
        locked_site_ids=list(row.locked_site_ids or []),
        dropped_site_ids=list(row.dropped_site_ids or []),
        planned_weather_by_day=list(row.planned_weather_by_day or []),
        created_at=row.created_at.isoformat() if row.created_at else now_iso,
        updated_at=row.updated_at.isoformat() if row.updated_at else now_iso,
    )


@router.get("", response_model=SavedItineraryListResponse)
async def list_my_itineraries(
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SavedItineraryListResponse:
    stmt = (
        select(SavedItinerary)
        .where(SavedItinerary.user_id == user.id)
        .order_by(SavedItinerary.is_active.desc(), SavedItinerary.updated_at.desc())
    )
    rows = list((await db.execute(stmt)).scalars().all())
    return SavedItineraryListResponse(
        total=len(rows),
        items=[_serialize_saved(r) for r in rows],
    )


@router.post("", response_model=SavedItineraryOut, status_code=status.HTTP_201_CREATED)
async def save_my_itinerary(
    payload: SavedItineraryCreateRequest,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SavedItineraryOut:
    now = datetime.now(timezone.utc)
    if payload.is_active:
        await db.execute(
            update(SavedItinerary)
            .where(SavedItinerary.user_id == user.id)
            .values(is_active=False)
        )

    is_active_final = False if payload.status == "completed" else payload.is_active
    completed_at_val = (
        payload.completed_at or (now.isoformat() if payload.status == "completed" else None)
    )
    stored_payload = _merge_status_meta(payload.plan_payload, payload.status, completed_at_val)

    item_id = (payload.id or "").strip() or f"saved-itin-{uuid.uuid4().hex[:10]}"
    existing = await db.get(SavedItinerary, item_id)
    if existing is not None and existing.user_id == user.id:
        existing.title = payload.title.strip()
        existing.zone_path = payload.zone_path
        existing.num_days = payload.num_days
        existing.transport_mode = payload.transport_mode
        existing.pace = payload.pace
        existing.preset_id = payload.preset_id
        existing.is_active = is_active_final
        existing.plan_payload = stored_payload
        existing.completed_site_ids = list(payload.completed_site_ids)
        existing.locked_site_ids = list(payload.locked_site_ids)
        existing.dropped_site_ids = list(payload.dropped_site_ids)
        existing.planned_weather_by_day = list(payload.planned_weather_by_day)
        existing.updated_at = now
        await db.commit()
        await db.refresh(existing)
        return _serialize_saved(existing)

    row = SavedItinerary(
        id=item_id if existing is None else f"saved-itin-{uuid.uuid4().hex[:10]}",
        user_id=user.id,
        title=payload.title.strip(),
        zone_path=payload.zone_path,
        num_days=payload.num_days,
        transport_mode=payload.transport_mode,
        pace=payload.pace,
        preset_id=payload.preset_id,
        is_active=is_active_final,
        plan_payload=stored_payload,
        completed_site_ids=list(payload.completed_site_ids),
        locked_site_ids=list(payload.locked_site_ids),
        dropped_site_ids=list(payload.dropped_site_ids),
        planned_weather_by_day=list(payload.planned_weather_by_day),
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_saved(row)


@router.patch("/{itinerary_id}", response_model=SavedItineraryOut)
async def update_my_itinerary(
    itinerary_id: str,
    payload: SavedItineraryUpdateRequest,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SavedItineraryOut:
    row = await db.get(SavedItinerary, itinerary_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved itinerary not found")

    cur_serialized = _serialize_saved(row)
    next_status = payload.status or cur_serialized.status
    next_completed_at = payload.completed_at if payload.completed_at is not None else cur_serialized.completed_at
    if next_status == "completed":
        row.is_active = False
        if not next_completed_at:
            next_completed_at = datetime.now(timezone.utc).isoformat()
    elif payload.is_active is True:
        await db.execute(
            update(SavedItinerary)
            .where(SavedItinerary.user_id == user.id, SavedItinerary.id != row.id)
            .values(is_active=False)
        )
        row.is_active = True
        if next_status == "planned":
            next_status = "in_progress"
    elif payload.is_active is False:
        row.is_active = False

    if payload.title is not None:
        row.title = payload.title.strip()
    base_payload = payload.plan_payload if payload.plan_payload is not None else cur_serialized.plan_payload
    row.plan_payload = _merge_status_meta(base_payload, next_status, next_completed_at)
    if payload.completed_site_ids is not None:
        row.completed_site_ids = list(payload.completed_site_ids)
    if payload.locked_site_ids is not None:
        row.locked_site_ids = list(payload.locked_site_ids)
    if payload.dropped_site_ids is not None:
        row.dropped_site_ids = list(payload.dropped_site_ids)
    if payload.planned_weather_by_day is not None:
        row.planned_weather_by_day = list(payload.planned_weather_by_day)

    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return _serialize_saved(row)


@router.delete("/{itinerary_id}", status_code=status.HTTP_200_OK)
async def delete_my_itinerary(
    itinerary_id: str,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    row = await db.get(SavedItinerary, itinerary_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved itinerary not found")
    await db.delete(row)
    await db.commit()
    return {"deleted": True, "itinerary_id": itinerary_id}
