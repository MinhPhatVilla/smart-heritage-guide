"""Dual-screen Demo Control Panel router (`/demo-control` & `/api/v1/demo/*`).

Synchronizes the phone's active itinerary (newly created OR loaded from saved
itineraries) and server `saved_itineraries`, supports explicit simulated phone
time (`simulated_time_hhmm`), and renders standardized academic math notation.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models.entities import HeritageSite, Restaurant, SavedItinerary
from app.schemas.dto import WeatherContextDTO
from app.services import demo_journey as trips
from app.services.demo_sim_service import (
    notify_demo_applied,
    ActiveItinerarySnapshot,
    DemoSimState,
    DemoSimUpdateRequest,
    build_demo_weather_context,
    get_demo_injected_hazards,
    get_demo_state,
    get_phone_itinerary_snapshot,
    reset_demo_state,
    set_phone_itinerary_snapshot,
    update_demo_state,
)
from app.services.itinerary import estimate_travel
from app.services.itinerary_planner import (
    PACE_CONFIG,
    format_hhmm,
    parse_hhmm,
    replan_multi_day_itinerary,
)
from app.services.recommendation_service import (
    classify_site_venue_type,
    compute_adaptive_user_weights,
    rank_heritage_sites,
)

api_router = APIRouter(prefix="/demo", tags=["Demo Control"])
page_router = APIRouter(include_in_schema=False)


@api_router.get("/state", response_model=DemoSimState)
async def read_demo_state() -> DemoSimState:
    return get_demo_state()


@api_router.post("/state", response_model=DemoSimState)
async def set_demo_state(payload: DemoSimUpdateRequest) -> DemoSimState:
    if payload.target_itinerary_id:
        trip = trips.checked(payload.target_itinerary_id, payload.base_token)
        if payload.completion_site_id and not payload.simulated_time_hhmm:
            raise HTTPException(422, "Hãy nhập giờ hoàn thành.")
        if payload.completion_site_id and not any(
            s.get("site_id") == payload.completion_site_id for s in trip.current.stops_preview
        ):
            raise HTTPException(409, "Điểm không còn trong lịch trình.")
        preview = trips.progress(trip.current, payload)
        if payload.simulate_completed_count and not payload.simulated_time_hhmm and preview.completed_site_ids != trip.current.completed_site_ids:
            payload.simulated_time_hhmm = format_hhmm(parse_hhmm(preview.planned_anchor_time, 0) + payload.time_offset_minutes)
    elif payload.completion_site_id:
        raise HTTPException(422, "Hãy chọn lịch trình.")
    return update_demo_state(payload)


@api_router.post("/complete", response_model=DemoSimState)
async def finish_phone_stop(payload: trips.CompletionRequest) -> DemoSimState:
    st = get_demo_state()
    phone = get_phone_itinerary_snapshot()
    if not phone or phone.itinerary_id != payload.itinerary_id:
        raise HTTPException(409, "Chưa đồng bộ lịch trên điện thoại.")
    if payload.version is not None and payload.version != st.version:
        raise HTTPException(409, "Lịch đã thay đổi.")
    trip = trips.checked(payload.itinerary_id, payload.token) if payload.token else trips.register(phone)
    fields = st.model_dump() if st.active and st.target_itinerary_id == payload.itinerary_id else {}
    fields.update(
        selected_itinerary_id="__phone__", target_itinerary_id=payload.itinerary_id,
        base_token=trip.token, completion_site_id=payload.site_id,
        simulated_time_hhmm=payload.time, time_offset_minutes=0, simulate_completed_count=None,
        swap_out_site_id=None, swap_in_site_id=None,
        label=f"Hoàn thành lúc {payload.time}",
    )
    return await set_demo_state(DemoSimUpdateRequest(**fields))


@api_router.post("/swap", response_model=DemoSimState)
async def swap_phone_stop(payload: trips.SwapRequest) -> DemoSimState:
    """Allow phone UI during demo simulation to swap/insert a specific destination mid-trip."""
    if not payload.drop_site_id and not payload.add_site_id:
        raise HTTPException(422, "Cần chọn ít nhất một điểm bỏ hoặc điểm thay thế.")
    st = get_demo_state()
    phone = get_phone_itinerary_snapshot()
    if not phone or phone.itinerary_id != payload.itinerary_id:
        raise HTTPException(409, "Chưa đồng bộ lịch trên điện thoại.")
    if payload.version is not None and payload.version != st.version:
        raise HTTPException(409, "Lịch đã thay đổi.")
    trip = trips.checked(payload.itinerary_id, payload.token) if payload.token else trips.register(phone)
    fields = st.model_dump() if st.active and st.target_itinerary_id == payload.itinerary_id else {}
    if payload.drop_site_id and payload.add_site_id:
        lbl = f"Đổi giữa chuyến → {payload.add_site_name or payload.add_site_id}"
    elif payload.add_site_id:
        lbl = f"Chèn thêm điểm → {payload.add_site_name or payload.add_site_id}"
    else:
        lbl = f"Bỏ & tự đổi {payload.drop_site_name or payload.drop_site_id}"
    fields.update(
        active=True,
        selected_itinerary_id="__phone__",
        target_itinerary_id=payload.itinerary_id,
        base_token=trip.token,
        completion_site_id=None,
        simulate_completed_count=None,
        swap_out_site_id=payload.drop_site_id,
        swap_in_site_id=payload.add_site_id,
        label=lbl,
    )
    return await set_demo_state(DemoSimUpdateRequest(**fields))


@api_router.post("/apply")
async def apply_demo_plan(payload: trips.ApplyRequest) -> dict[str, Any]:
    trip = trips.commit(payload, get_demo_state())
    st = notify_demo_applied(trip.history[-1]["variables"]["current_time_sim"])
    return trip.mobile(st.version)


@api_router.get("/review")
async def read_demo_review(itinerary_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    st = get_demo_state()
    if not st.active or st.target_itinerary_id != itinerary_id:
        raise HTTPException(409, "Lịch đang mở khác lịch được chọn.")
    trip = trips.journeys.get(itinerary_id)
    if not trip or (not trip.pending and trip.applied_version != st.version) or (
        trip.pending and trip.pending["version"] != st.version
    ):
        await explain_demo_algorithms(st.selected_itinerary_id, db)
        trip = trips.journeys.get(itinerary_id)
    if not trip or get_demo_state().version != st.version:
        raise HTTPException(409, "Lịch đã thay đổi.")
    return trip.mobile(st.version)


@api_router.post("/reset", response_model=DemoSimState)
async def clear_demo_state() -> DemoSimState:
    trips.journeys.clear()
    return reset_demo_state()


@api_router.post("/active-itinerary", response_model=ActiveItinerarySnapshot)
async def sync_phone_active_itinerary(payload: ActiveItinerarySnapshot) -> ActiveItinerarySnapshot:
    """Silently mirror the itinerary currently open on the phone for dual-screen demo."""
    payload.days = trips.normalize_days(payload.days)
    return set_phone_itinerary_snapshot(payload)


def _snapshot_from_saved_row(row: SavedItinerary) -> ActiveItinerarySnapshot:
    payload = row.plan_payload or {}
    days = payload.get("days") or []
    first_day = days[0] if days else {}
    tl = first_day.get("timeline") or []
    completed = list(row.completed_site_ids or [])
    completed_set = set(completed)
    rem_ids: list[str] = []
    stops_preview: list[dict[str, Any]] = []
    anchor_time = "08:30"
    start_lat, start_lng = 10.7725, 106.6980

    for d in days:
        for it in (d.get("timeline") or []):
            item_type = it.get("item_type") or it.get("itemType")
            raw_sid = it.get("site_id") or it.get("siteId")
            if item_type == "site" and raw_sid:
                sid = str(raw_sid)
                if sid not in completed_set:
                    rem_ids.append(sid)
                stops_preview.append(
                    {
                        "day": d.get("day_index") or d.get("dayIndex") or 1,
                        "site_id": sid,
                        "title": it.get("title") or sid,
                        "arrival": it.get("arrival_time") or it.get("arrivalTime") or "",
                        "departure": it.get("departure_time") or it.get("departureTime") or "",
                        "completed": sid in completed_set,
                    }
                )
    if tl:
        first_site = next((x for x in tl if (x.get("item_type") or x.get("itemType")) == "site"), tl[0])
        anchor_time = str(first_site.get("arrival_time") or first_site.get("arrivalTime") or "08:30")
        if first_site.get("lat") and first_site.get("lng"):
            start_lat = float(first_site["lat"])
            start_lng = float(first_site["lng"])

    return ActiveItinerarySnapshot(
        itinerary_id=str(row.id),
        title=str(row.title or "Lịch trình đã lưu"),
        zone_path=str(row.zone_path or "hcm.core"),
        num_days=max(1, int(row.num_days or len(days) or 1)),
        current_day_index=1,
        transport_mode=str(row.transport_mode or "motorbike"),
        pace=str(row.pace or "balanced"),
        day_start_time=anchor_time,
        day_end_time="18:00",
        budget_vnd=None,
        include_meals=True,
        completed_site_ids=completed,
        locked_site_ids=list(row.locked_site_ids or []),
        dropped_site_ids=list(row.dropped_site_ids or []),
        planned_weather_by_day=list(row.planned_weather_by_day or ["clear"]),
        remaining_site_ids=rem_ids,
        planned_anchor_time=anchor_time,
        current_lat=start_lat,
        current_lng=start_lng,
        stops_preview=stops_preview,
        days=trips.normalize_days(days),
        synced_at=row.updated_at.isoformat() if row.updated_at else "",
    )


def _sample_snapshot(sites: list[HeritageSite]) -> ActiveItinerarySnapshot:
    wanted = ["dinh-doc-lap", "bao-tang-chung-tich-chien-tranh", "buu-dien-trung-tam-sai-gon", "cho-ben-thanh"]
    by_id = {str(site.id): site for site in sites}
    sample = [by_id[sid] for sid in wanted if sid in by_id] or sites[:4]
    items = []
    for index, site in enumerate(sample):
        start = 570 + 75 * index
        items.append({
            "item_type": "site", "site_id": str(site.id), "order": index + 1,
            "title": (site.translations.get("vi") or {}).get("name", str(site.id)),
            "lat": site.lat, "lng": site.lng, "arrival_time": format_hhmm(start),
            "departure_time": format_hhmm(start + 60), "duration_minutes": 60,
            "travel_from_prev_minutes": 15 if index else 0,
        })
    days = [{"day_index": 1, "timeline": items}, {"day_index": 2, "timeline": []}]
    return ActiveItinerarySnapshot(
        itinerary_id="demo-explain-trace", title="Lịch mẫu Quận 1", days=days, num_days=2,
        stops_preview=trips.rows(days, []), remaining_site_ids=[it["site_id"] for it in items],
        planned_anchor_time="09:30", transport_mode="walking", budget_vnd=1_000_000,
    )


@api_router.get("/explain")
async def explain_demo_algorithms(
    itinerary_id: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Run live Algorithms 1–3 on the synced phone itinerary (or selected saved itinerary)."""
    sites = list(
        (await db.execute(select(HeritageSite).where(HeritageSite.is_deleted.is_(False)))).scalars().all()
    )
    restaurants = list((await db.execute(select(Restaurant))).scalars().all())
    saved_rows = list(
        (await db.execute(select(SavedItinerary).order_by(desc(SavedItinerary.updated_at)).limit(15))).scalars().all()
    )
    hazards = get_demo_injected_hazards()
    site_by_id = {str(s.id): s for s in sites}

    # Build selectable itinerary list: [Phone live itinerary] + [DB saved itineraries]
    phone_snap = get_phone_itinerary_snapshot()
    available_itineraries: list[dict[str, Any]] = []
    if phone_snap is not None:
        available_itineraries.append(
            {
                "id": "__phone__",
                "source": "phone",
                "title": f"[Đang mở trên điện thoại] {phone_snap.title}",
                "num_days": phone_snap.num_days,
                "zone_path": phone_snap.zone_path,
                "stops_count": len(phone_snap.stops_preview),
            }
        )
    for row in saved_rows:
        available_itineraries.append(
            {
                "id": str(row.id),
                "source": "saved_db",
                "title": f"[Đã lưu] {row.title} ({row.num_days} ngày · {row.zone_path})",
                "num_days": int(row.num_days or 1),
                "zone_path": str(row.zone_path or "hcm"),
                "stops_count": len((row.plan_payload or {}).get("days") or []),
            }
        )

    st = get_demo_state()
    # Resolve target itinerary snapshot
    chosen_id = itinerary_id or st.selected_itinerary_id
    active_snap: Optional[ActiveItinerarySnapshot] = None
    active_source_label = "Mẫu mặc định Quận 1 (mở lịch trên điện thoại để tự đồng bộ)"
    if phone_snap is not None and chosen_id in ("__phone__", phone_snap.itinerary_id):
        active_snap = phone_snap
        active_source_label = f"Đồng bộ trực tiếp từ điện thoại: {phone_snap.title}"
    elif chosen_id and chosen_id != "__phone__":
        matched_row = next((r for r in saved_rows if str(r.id) == chosen_id), None)
        if matched_row is not None:
            active_snap = _snapshot_from_saved_row(matched_row)
            active_source_label = f"Lịch đã lưu trong CSDL: {matched_row.title}"
    if active_snap is None and phone_snap is not None:
        active_snap = phone_snap
        active_source_label = f"Đồng bộ trực tiếp từ điện thoại: {phone_snap.title}"
    elif active_snap is None and saved_rows:
        active_snap = _snapshot_from_saved_row(saved_rows[0])
        active_source_label = f"Lịch đã lưu gần nhất: {saved_rows[0].title}"

    trip = trips.register(active_snap or _sample_snapshot(sites))

    # Build candidate replacement sites for mid-trip swap dropdown on `/demo-control`
    in_plan_ids = {
        str(r.get("site_id")) for r in trip.current.stops_preview if r.get("site_id")
    } | set(trip.current.completed_site_ids)
    active_zone_prefix = (trip.current.zone_path or "hcm").split(".")[0]
    candidate_sites: list[dict[str, Any]] = []
    for s in sorted(sites, key=lambda x: (-float(x.rating or 0.0), -int(x.review_count or 0))):
        sid = str(s.id)
        if sid in in_plan_ids:
            continue
        szone = str(getattr(s, "zone_path", "") or "hcm.core")
        if active_zone_prefix and not szone.startswith(active_zone_prefix):
            continue
        vi_name = (s.translations.get("vi") or {}).get("name") or sid
        candidate_sites.append(
            {
                "site_id": sid,
                "name": str(vi_name),
                "venue_type": classify_site_venue_type(s),
                "zone_path": szone,
                "rating": round(float(s.rating or 4.5), 1),
            }
        )
        if len(candidate_sites) >= 50:
            break

    targeted = st.active and st.target_itinerary_id == trip.current.itinerary_id
    if targeted and trip.trace and (trip.trace["state"]["version"] == st.version or trip.applied_version == st.version):
        # A preview and its confirmation must use exactly the same optimizer output.
        return {
            **trip.trace, "state": st.model_dump(), "journey": trip.view(st.version),
            "itinerary_sync": {**trip.trace["itinerary_sync"], "available_itineraries": available_itineraries,
                               "phone_connected": phone_snap is not None,
                               "phone_itinerary_id": phone_snap.itinerary_id if phone_snap else None,
                               "transport_mode": trip.current.transport_mode,
                               "stops_preview": trip.current.stops_preview,
                               "candidate_sites": candidate_sites},
        }
    active_snap = trip.current
    if targeted or (st.active and not st.target_itinerary_id):
        active_snap = trips.progress(active_snap, st)

    # --- Effective input variables ---
    eff_weather = st.weather_condition or "clear"
    eff_prob = (
        st.precipitation_prob
        if st.precipitation_prob is not None
        else (85 if eff_weather == "rain" else (95 if eff_weather == "storm" else 15))
    )
    eff_wind = st.wind_kmh if st.wind_kmh is not None else (52.0 if eff_weather == "storm" else 12.0)
    eff_feels = st.feels_like_c if st.feels_like_c is not None else (39.0 if eff_weather == "extreme_heat" else 32.0)
    eff_traffic = float(st.traffic_delay_factor or 1.0)
    eff_prev_sev = st.previous_severity or "normal"

    planned_anchor = active_snap.planned_anchor_time
    planned_min = parse_hhmm(planned_anchor, 570)
    if st.simulated_time_hhmm:
        sim_cur_min = parse_hhmm(st.simulated_time_hhmm, planned_min)
        eff_drift = sim_cur_min - planned_min
    else:
        eff_drift = int(st.time_offset_minutes or 0)
        sim_cur_min = max(0, min(1439, planned_min + eff_drift))
    # A later scenario cannot schedule travel before an already accepted departure.
    earliest = max((parse_hhmm(r.get("departure"), 0) for r in trip.current.stops_preview
                    if r.get("day") == active_snap.current_day_index
                    and r.get("site_id") in trip.current.completed_site_ids), default=0)
    clock_adjusted = sim_cur_min < earliest
    sim_cur_min = max(sim_cur_min, earliest)
    eff_drift = sim_cur_min - planned_min
    sim_cur_hhmm = format_hhmm(sim_cur_min)

    # Hysteresis thresholds (exact same formulas as replan_multi_day_itinerary)
    in_warn_prev = eff_prev_sev in ("warning", "critical")
    rain_threshold = 60 if in_warn_prev else 70
    traffic_threshold = 1.55 if in_warn_prev else 1.65
    rain_triggered = eff_prob >= rain_threshold
    storm_triggered = eff_wind >= 45.0 or eff_weather == "storm"
    heat_triggered = eff_feels >= 37.0 and eff_weather in ("clear", "cloudy", "extreme_heat")
    traffic_triggered = eff_traffic >= traffic_threshold
    flood_triggered = any(h.get("hazard_type") == "flood" for h in hazards)

    # --- Algorithm 1: Live Ranking Trace ---
    origin_lat = active_snap.current_lat
    origin_lng = active_snap.current_lng
    wx_dict = build_demo_weather_context()
    wx_dto = (
        WeatherContextDTO(**wx_dict)
        if wx_dict
        else WeatherContextDTO(
            condition_kind="clear",
            temperature_c=30.5,
            apparent_temperature_c=32.0,
            rain_probability_percent=15,
            indoor_preferred=False,
            severity="normal",
        )
    )
    indoor_mode = bool(wx_dto.indoor_preferred) or wx_dto.severity in ("rain_caution", "severe_storm")
    weights = compute_adaptive_user_weights(indoor_mode=indoor_mode, visited_count=0, preferred_count=0)

    rec_resp = rank_heritage_sites(
        sites,
        restaurants,
        lat=origin_lat,
        lng=origin_lng,
        language="vi",
        preferred_categories=[],
        visited_site_ids=active_snap.completed_site_ids,
        max_results=5,
        current_hour=round(sim_cur_min / 60.0, 2),
        weather_context=wx_dto,
        active_hazards=hazards,
        use_mmr_diversity=True,
    )
    top_sites_trace: list[dict[str, Any]] = []
    for item in rec_resp.items[:5]:
        s_obj = site_by_id.get(item.site_id)
        vtype = item.venue_type or (classify_site_venue_type(s_obj) if s_obj is not None else "mixed")
        bd = item.score_breakdown
        top_sites_trace.append(
            {
                "site_id": item.site_id,
                "name": item.site_name,
                "venue_type": vtype,
                "score": round(float(item.score), 4),
                "distance_m": round(float(item.distance_meters), 0),
                "s_weather": round(float(getattr(bd, "weather", getattr(bd, "weather_score", 0.9))), 2) if bd else 0.9,
                "s_dist": round(float(getattr(bd, "distance", getattr(bd, "distance_score", 0.0))), 2) if bd else 0.0,
                "s_rating": round(float(getattr(bd, "rating", getattr(bd, "rating_score", 0.0))), 2) if bd else 0.0,
                "reasons": list(item.reasons[:2]),
            }
        )

    # --- Algorithm 2: Travel Sample ---
    t_walk, d_walk = estimate_travel(10.7725, 106.6980, 10.7770, 106.6953, "walking", eff_traffic, sim_cur_min, hazards)
    t_bike_base, d_bike = estimate_travel(10.7725, 106.6980, 10.7798, 106.6999, "motorbike", 1.0, 600, [])
    t_bike_live, _ = estimate_travel(10.7725, 106.6980, 10.7798, 106.6999, "motorbike", eff_traffic, sim_cur_min, hazards)
    edge_mult_est = 1.85 if st.inject_q1_flood else (1.65 if st.inject_q1_jam else 1.0)

    # --- Algorithm 3: Live Replan Trace on the ACTUAL synced / saved itinerary ---
    ref_remaining = list(active_snap.remaining_site_ids)
    ref_completed = list(active_snap.completed_site_ids)
    ref_locked = list(active_snap.locked_site_ids)
    ref_dropped = list(active_snap.dropped_site_ids)
    ref_force_add = (
        [st.swap_in_site_id]
        if (st.swap_in_site_id and (targeted or (st.active and not st.target_itinerary_id)))
        else []
    )
    ref_zone = active_snap.zone_path
    ref_days = active_snap.num_days
    ref_day_idx = active_snap.current_day_index
    ref_mode = active_snap.transport_mode if active_snap.transport_mode in ("walking", "motorbike", "car", "transit") else "motorbike"
    ref_pace = active_snap.pace if active_snap.pace in ("relaxed", "balanced", "packed") else "balanced"
    ref_start = active_snap.day_start_time
    ref_end = active_snap.day_end_time
    ref_budget = active_snap.budget_vnd
    ref_meals = active_snap.include_meals
    ref_planned_w = active_snap.planned_weather_by_day or ["clear"] * ref_days

    live_w_vec = list(ref_planned_w)
    while len(live_w_vec) < ref_days:
        live_w_vec.append("clear")
    live_w_vec[max(0, ref_day_idx - 1)] = eff_weather

    replan_res = replan_multi_day_itinerary(
        sites,
        restaurants,
        itinerary_id=active_snap.itinerary_id,
        zone_path=ref_zone,
        num_days=ref_days,
        current_day_index=ref_day_idx,
        current_time=sim_cur_hhmm,
        planned_current_time=planned_anchor,
        current_lat=origin_lat,
        current_lng=origin_lng,
        transport_mode=ref_mode,  # type: ignore[arg-type]
        pace=ref_pace,  # type: ignore[arg-type]
        day_start_time=ref_start,
        day_end_time=ref_end,
        budget_vnd=ref_budget,
        include_meals=ref_meals,
        completed_site_ids=ref_completed,
        locked_site_ids=ref_locked,
        dropped_site_ids=ref_dropped,
        force_add_site_ids=ref_force_add,
        planned_weather_by_day=ref_planned_w,  # type: ignore[arg-type]
        live_weather_by_day=live_w_vec,  # type: ignore[arg-type]
        precipitation_prob=eff_prob,
        wind_kmh=eff_wind,
        feels_like_c=eff_feels,
        traffic_delay_factor=eff_traffic,
        active_hazards=hazards,
        original_remaining_site_ids=ref_remaining,
        previous_severity=eff_prev_sev,
        language="vi",
    )

    alt_summary = []
    for alt in replan_res.get("alternatives") or []:
        pl = alt.get("plan") or {}
        sm = pl.get("summary") or {}
        days = pl.get("days") or []
        alt_summary.append(
            {
                "strategy_id": alt.get("strategy_id"),
                "label": alt.get("label"),
                "total_sites": sm.get("total_sites", 0),
                "total_travel_min": sum(int(d.get("total_travel_minutes", 0)) for d in days),
                "estimated_total_vnd": sm.get("estimated_total_vnd", 0),
            }
        )

    fired_strats = {a["strategy_id"] for a in alt_summary}
    branches = [
        {
            "id": "spare_time_bonus_stops",
            "name": "Nhánh 1: Thêm điểm vào thời gian trống",
            "rule": "Δt ≤ −15 phút hoặc đã đi ≥ 1 điểm & còn trống ≥ 75 phút",
            "active": "spare_time_bonus_stops" in fired_strats,
        },
        {
            "id": "visit_compression",
            "name": "Nhánh 2: Nén thời lượng tham quan (× 0,78 · sàn 0,68)",
            "rule": f"Δt ≥ +15 phút hoặc γ_global ≥ {traffic_threshold:.2f} (hiện Δt = {eff_drift:+d}p, γ = {eff_traffic:.2f}×)",
            "active": "visit_compression" in fired_strats,
        },
        {
            "id": "shift_schedule_next_day",
            "name": "Nhánh 3: Dời toàn bộ lịch sang ngày kế tiếp",
            "rule": f"Chưa đi điểm nào (hiện đã đi {len(ref_completed)}) & (Δt > +35p / bão / ngập / kẹt đạt ngưỡng)",
            "active": "shift_schedule_next_day" in fired_strats,
        },
        {
            "id": "cross_day_weather_swap",
            "name": "Nhánh 4: Đổi ngày theo thời tiết",
            "rule": f"Còn ≥ 2 ngày (hiện {ref_days} ngày) & hôm nay mưa/bão, ngày sau quang",
            "active": "cross_day_weather_swap" in fired_strats,
        },
        {
            "id": "upgrade_transport_to_car",
            "name": "Nhánh 5: Chuyển Đi bộ → Ô tô / Taxi có điều hòa",
            "rule": f"Đang đi bộ (hiện: {ref_mode}) & (mưa/bão/ngập, nắng nóng ≥ 37°C, hoặc Δt ≥ +25 phút)",
            "active": "upgrade_transport_to_car" in fired_strats,
        },
    ]

    # Build recalculated timeline preview (Day 1 of recommended_plan) so user sees exact shifted clock times!
    rec_days = (replan_res.get("recommended_plan") or {}).get("days") or []
    updated_timeline = [
        {
            "item_type": it.get("item_type"),
            "title": it.get("title"),
            "arrival_time": it.get("arrival_time"),
            "departure_time": it.get("departure_time"),
            "duration_minutes": it.get("duration_minutes"),
            "travel_minutes": it.get("travel_from_prev_minutes", 0),
        }
        for it in ((rec_days[0].get("timeline") or []) if rec_days else [])
    ]

    response = {
        "state": st.model_dump(),
        "itinerary_sync": {
            "active_source_label": active_source_label,
            "active_itinerary_id": active_snap.itinerary_id,
            "phone_connected": phone_snap is not None,
            "phone_itinerary_id": phone_snap.itinerary_id if phone_snap else None,
            "transport_mode": ref_mode,
            "num_days": ref_days,
            "zone_path": ref_zone,
            "completed_count": len(ref_completed),
            "stops_preview": trip.current.stops_preview,
            "candidate_sites": candidate_sites,
            "available_itineraries": available_itineraries,
        },
        "variables": {
            "delta_t_min": eff_drift,
            "current_time_sim": sim_cur_hhmm,
            "clock_adjusted": clock_adjusted,
            "planned_anchor": planned_anchor,
            "simulated_time_hhmm": st.simulated_time_hhmm,
            "weather_condition": eff_weather,
            "precipitation_prob": eff_prob,
            "rain_threshold": rain_threshold,
            "rain_triggered": rain_triggered,
            "wind_kmh": eff_wind,
            "storm_triggered": storm_triggered,
            "feels_like_c": eff_feels,
            "heat_triggered": heat_triggered,
            "gamma_global": eff_traffic,
            "traffic_threshold": traffic_threshold,
            "traffic_triggered": traffic_triggered,
            "mu_edge": edge_mult_est,
            "h_safe_flood_zone": 0.25 if st.inject_q1_flood else 1.0,
            "previous_severity": eff_prev_sev,
            "hysteresis_mode": "Đang cảnh báo (hạ ngưỡng 60% / 1,55×)" if in_warn_prev else "Bình thường (ngưỡng khởi phát 70% / 1,65×)",
            "visit_scale_compressed": max(0.68, round(PACE_CONFIG["balanced"]["visit_scale"] * 0.78, 2)),
        },
        "algorithm_1": {
            "indoor_mode": indoor_mode,
            "lambda_mmr": 0.78,
            "weights": weights,
            "top_sites": top_sites_trace,
        },
        "algorithm_2": {
            "road_detour_factor": 1.32,
            "sample_leg": "Chợ Bến Thành → Bưu điện TP.HCM / Dinh Độc Lập",
            "distance_road_m": d_bike,
            "motorbike_normal_min": t_bike_base,
            "motorbike_live_min": t_bike_live,
            "walking_live_min": t_walk,
            "walking_dist_m": d_walk,
        },
        "algorithm_3": {
            "severity": replan_res.get("severity"),
            "should_notify_user": replan_res.get("should_notify_user"),
            "triggers": replan_res.get("triggers") or [],
            "diff_summary": replan_res.get("diff_summary") or {},
            "branches": branches,
            "alternatives": alt_summary,
            "updated_timeline": updated_timeline,
        },
    }

    if targeted:
        trips.offer(trip, active_snap, st, replan_res, response["variables"])
        trip.trace = response
    return {**response, "journey": trip.view(st.version)}


DEMO_CONTROL_PATH = Path(__file__).with_name("demo_control.html")


@page_router.head("/demo-control", include_in_schema=False)
@page_router.get("/demo-control", response_class=HTMLResponse)
async def demo_control_page() -> FileResponse:
    headers = {"Cache-Control": "no-cache"}
    if settings.APP_ENV.lower() in ("development", "local"):
        headers["X-Demo-Reload"] = "1"
    return FileResponse(DEMO_CONTROL_PATH, media_type="text/html", headers=headers)
