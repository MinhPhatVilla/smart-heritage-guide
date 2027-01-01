"""Unified Hard Feasibility checks: opening windows, restaurant hours, hazards & remaining budget."""

from __future__ import annotations

import re
from typing import Any, Callable, Optional, Sequence

from app.services.geo_service import haversine_meters

MAX_WAIT_BEFORE_OPEN_MINUTES = 20


def _parse_restaurant_open_windows(open_hours: str) -> list[tuple[int, int]]:
    """Parse Vietnamese restaurant open_hours (e.g. '06:30 – 13:30', '07:00-11:00, 16:00-21:00') into minute windows."""
    raw = (open_hours or "").strip().lower()
    if not raw or "24/7" in raw or "24h" in raw or "cả ngày" in raw:
        return [(0, 1440)]
    matches = re.findall(r"(\d{1,2})\s*[:h]\s*(\d{2})\s*[–\-~đến]+\s*(\d{1,2})\s*[:h]\s*(\d{2})", raw)
    if not matches:
        return [(360, 1380)]
    windows: list[tuple[int, int]] = []
    for h1, m1, h2, m2 in matches:
        s_min = int(h1) * 60 + int(m1)
        e_min = int(h2) * 60 + int(m2)
        if e_min <= s_min:
            e_min += 1440  # overnight restaurant (e.g. 18:00 - 02:00)
        windows.append((s_min, e_min))
    return windows


def _is_restaurant_open_for_meal(open_hours: str, meal_start: int, meal_dur: int) -> bool:
    """Hard feasibility check: restaurant must stay open for the full meal duration."""
    windows = _parse_restaurant_open_windows(open_hours)
    end_min = meal_start + meal_dur
    return any(w_start <= meal_start and end_min <= w_end for w_start, w_end in windows)


def is_point_inside_hazards(
    lat: float,
    lng: float,
    hazards: Sequence[dict[str, Any]],
    *,
    blocking_types: tuple[str, ...] = ("flood", "storm", "road_closure"),
) -> Optional[dict[str, Any]]:
    """Return the first active blocking hazard covering `(lat, lng)`, or None if safe."""
    for haz in hazards:
        htype = str(haz.get("hazard_type") or haz.get("hazardType") or "")
        if htype not in blocking_types:
            continue
        sev = str(haz.get("severity") or "medium")
        if htype == "flood" and sev == "low":
            # Low-severity reference risk previews do not hard-block dry trips
            continue
        h_lat = float(haz.get("center_lat") if haz.get("center_lat") is not None else haz.get("centerLat", 0.0))
        h_lng = float(haz.get("center_lng") if haz.get("center_lng") is not None else haz.get("centerLng", 0.0))
        h_rad = float(haz.get("radius_meters") if haz.get("radius_meters") is not None else haz.get("radiusMeters", 350))
        if haversine_meters(lat, lng, h_lat, h_lng) <= h_rad:
            return haz
    return None


def find_feasible_start_minute(
    arrival_min: int,
    visit_minutes: int,
    opening_windows: Sequence[Sequence[int]],
    day_end_min: int,
    max_wait_min: int = MAX_WAIT_BEFORE_OPEN_MINUTES,
) -> Optional[int]:
    """Check if a site can be visited within one of its opening windows without excessive wait."""
    windows = opening_windows or [[0, 1440]]
    for win in windows:
        open_m, close_m = int(win[0]), int(win[1])
        if arrival_min > close_m:
            continue
        wait = max(0, open_m - arrival_min)
        if wait > max_wait_min:
            continue
        start_m = max(arrival_min, open_m)
        if start_m + visit_minutes <= close_m and start_m + visit_minutes <= day_end_min + 10:
            return start_m
    return None


def compute_remaining_midtrip_budget(
    budget_vnd: Optional[int],
    raw_sites: Sequence[Any],
    completed_ids: set[str],
    cur_time_min: int,
    include_meals: bool,
    remaining_days: int,
    ticket_extractor: Callable[[Any], int],
) -> Optional[int]:
    """Subtract spent tickets (completed stops) & passed meal slots today from total budget."""
    if budget_vnd is None or budget_vnd <= 0:
        return budget_vnd
    spent_tickets = 0
    if completed_ids:
        for s in raw_sites:
            sid = str(getattr(s, "id", ""))
            if sid in completed_ids:
                spent_tickets += ticket_extractor(s)
    passed_meals = 0
    if include_meals and completed_ids:
        if cur_time_min >= 540:  # past breakfast
            passed_meals += 1
        if cur_time_min >= 810:  # past lunch
            passed_meals += 1
    avg_meal_est = int(round((budget_vnd * 0.55) / max(1, (remaining_days + (1 if completed_ids else 0)) * 2.5)))
    spent_meals = passed_meals * min(120000, max(45000, avg_meal_est))
    return max(0, int(budget_vnd) - spent_tickets - spent_meals)
