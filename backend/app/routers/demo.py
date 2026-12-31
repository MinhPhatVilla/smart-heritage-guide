"""Dual-screen Demo Control Panel router (`/demo-control` & `/api/v1/demo/*`).

Synchronizes the phone's active itinerary (newly created OR loaded from saved
itineraries) and server `saved_itineraries`, supports explicit simulated phone
time (`simulated_time_hhmm`), and renders standardized academic math notation.
"""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import HTMLResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.entities import HeritageSite, Restaurant, SavedItinerary
from app.schemas.dto import WeatherContextDTO
from app.services.demo_sim_service import (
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
    return update_demo_state(payload)


@api_router.post("/reset", response_model=DemoSimState)
async def clear_demo_state() -> DemoSimState:
    return reset_demo_state()


@api_router.post("/active-itinerary", response_model=ActiveItinerarySnapshot)
async def sync_phone_active_itinerary(payload: ActiveItinerarySnapshot) -> ActiveItinerarySnapshot:
    """Silently mirror the itinerary currently open on the phone for dual-screen demo."""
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
        stops_preview=stops_preview[:12],
        synced_at=row.updated_at.isoformat() if row.updated_at else "",
    )


@api_router.get("/explain")
async def explain_demo_algorithms(
    itinerary_id: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Run live Algorithms 1–3 on the synced phone itinerary (or selected saved itinerary)."""
    st = get_demo_state()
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

    # Resolve target itinerary snapshot
    chosen_id = itinerary_id or st.selected_itinerary_id
    active_snap: Optional[ActiveItinerarySnapshot] = None
    active_source_label = "Mẫu mặc định Quận 1 (mở lịch trên điện thoại để tự đồng bộ)"
    if chosen_id == "__phone__" and phone_snap is not None:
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

    planned_anchor = active_snap.planned_anchor_time if active_snap else "09:30"
    planned_min = parse_hhmm(planned_anchor, 570)
    if st.simulated_time_hhmm:
        sim_cur_min = parse_hhmm(st.simulated_time_hhmm, planned_min)
        eff_drift = sim_cur_min - planned_min
    else:
        eff_drift = int(st.time_offset_minutes or 0)
        sim_cur_min = max(360, min(1380, planned_min + eff_drift))
    sim_cur_hhmm = format_hhmm(sim_cur_min)

    # Hysteresis thresholds (exact same formulas as replan_multi_day_itinerary)
    in_warn_prev = eff_prev_sev in ("warning", "critical")
    rain_threshold = 60 if in_warn_prev else 70
    traffic_threshold = 1.55 if in_warn_prev else 1.65
    rain_triggered = eff_weather in ("rain", "storm") and eff_prob >= rain_threshold
    storm_triggered = eff_wind >= 45.0 or eff_weather == "storm"
    heat_triggered = eff_feels >= 37.0 and eff_weather in ("clear", "cloudy", "extreme_heat")
    traffic_triggered = eff_traffic >= traffic_threshold
    flood_triggered = any(h.get("hazard_type") == "flood" for h in hazards)

    # --- Algorithm 1: Live Ranking Trace ---
    origin_lat = active_snap.current_lat if active_snap else 10.7725
    origin_lng = active_snap.current_lng if active_snap else 106.6980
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
        visited_site_ids=active_snap.completed_site_ids if active_snap else [],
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
    if active_snap is not None:
        ref_remaining = list(active_snap.remaining_site_ids)
        ref_completed = list(active_snap.completed_site_ids)
        ref_locked = list(active_snap.locked_site_ids)
        ref_dropped = list(active_snap.dropped_site_ids)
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
        # Support explicit overstay simulation ("user already visited first N stops and stayed overtime")
        if st.active and st.simulate_completed_count is not None:
            all_order = [str(x["site_id"]) for x in active_snap.stops_preview if x.get("site_id")]
            if not all_order:
                all_order = list(active_snap.completed_site_ids) + list(active_snap.remaining_site_ids)
            if not all_order:
                all_order = [str(s.id) for s in sites[:4]]
            n_done = min(len(all_order), int(st.simulate_completed_count))
            ref_completed = all_order[:n_done]
            ref_remaining = [sid for sid in all_order if sid not in set(ref_completed)]
            if n_done > 0 and n_done - 1 < len(active_snap.stops_preview):
                dep_at = active_snap.stops_preview[n_done - 1].get("departure")
                if dep_at:
                    planned_anchor = str(dep_at)
                    planned_min = parse_hhmm(planned_anchor, planned_min)
                    if not st.simulated_time_hhmm:
                        sim_cur_min = max(360, min(1380, planned_min + eff_drift))
                        sim_cur_hhmm = format_hhmm(sim_cur_min)
    else:
        ref_ids = [
            sid
            for sid in ("dinh-doc-lap", "bao-tang-chung-tich-chien-tranh", "buu-dien-trung-tam-sai-gon", "cho-ben-thanh")
            if sid in site_by_id
        ] or [str(s.id) for s in sites[:4]]
        if st.active and st.simulate_completed_count is not None:
            n_done = min(len(ref_ids), int(st.simulate_completed_count))
            ref_completed = ref_ids[:n_done]
        else:
            ref_completed = [] if (eff_drift > 35 or storm_triggered or flood_triggered) else ref_ids[:1]
        ref_remaining = [sid for sid in ref_ids if sid not in ref_completed]
        ref_locked, ref_dropped = [], []
        ref_zone, ref_days, ref_day_idx = "hcm.core", 2, 1
        ref_mode = "walking" if (eff_weather in ("rain", "storm", "extreme_heat") or eff_drift >= 25) else "motorbike"
        ref_pace, ref_start, ref_end, ref_budget, ref_meals = "balanced", "08:30", "17:30", 1_000_000, True
        ref_planned_w = ["clear", "clear"]

    live_w_vec = list(ref_planned_w)
    while len(live_w_vec) < ref_days:
        live_w_vec.append("clear")
    live_w_vec[max(0, ref_day_idx - 1)] = eff_weather

    replan_res = replan_multi_day_itinerary(
        sites,
        restaurants,
        itinerary_id=active_snap.itinerary_id if active_snap else "demo-explain-trace",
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

    return {
        "state": st.model_dump(),
        "itinerary_sync": {
            "active_source_label": active_source_label,
            "active_itinerary_id": active_snap.itinerary_id if active_snap else None,
            "phone_connected": phone_snap is not None,
            "transport_mode": ref_mode,
            "num_days": ref_days,
            "zone_path": ref_zone,
            "completed_count": len(ref_completed),
            "stops_preview": active_snap.stops_preview if active_snap else [],
            "available_itineraries": available_itineraries,
        },
        "variables": {
            "delta_t_min": eff_drift,
            "current_time_sim": sim_cur_hhmm,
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


DEMO_CONTROL_HTML = """<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DiGo — Bảng điều khiển &amp; Giải thích Thuật toán trực tiếp</title>
  <style>
    :root {
      --bg: #f4f7f5; --card: #ffffff; --ink: #122620; --muted: #566b63;
      --accent: #166e53; --accent-soft: #e6f4ee; --border: #d9e3de;
      --warn: #b45309; --warn-bg: #fef3c7; --danger: #b91c1c; --danger-bg: #fee2e2;
      --ok: #15803d; --ok-bg: #dcfce7;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 20px; background: var(--bg); color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.45;
    }
    .wrap { max-width: 1240px; margin: 0 auto; }
    header {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 12px; margin-bottom: 14px;
    }
    h1 { margin: 0; font-size: 21px; letter-spacing: -0.02em; }
    .sub { color: var(--muted); font-size: 13px; margin-top: 2px; }
    .status-pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px;
      border-radius: 999px; font-size: 13px; font-weight: 700;
      border: 1px solid var(--border); background: var(--card);
    }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: #9ca3af; }
    .dot.live { background: #16a34a; box-shadow: 0 0 0 4px rgba(22,163,74,.18); }
    .card {
      background: var(--card); border: 1px solid var(--border); border-radius: 14px;
      padding: 16px; margin-bottom: 14px; box-shadow: 0 2px 10px rgba(18,38,32,0.04);
    }
    .card h2 { margin: 0 0 10px; font-size: 15px; display: flex; align-items: center; gap: 8px; }
    .step-badge {
      display: inline-flex; align-items: center; justify-content: center;
      width: 22px; height: 22px; border-radius: 6px; background: var(--accent);
      color: #fff; font-size: 12px; font-weight: 800;
    }
    .sync-bar {
      display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between;
      padding: 10px 12px; border-radius: 10px; background: #f2f8f5; border: 1px solid #cce3d8;
      margin-bottom: 12px;
    }
    .sync-bar select {
      min-width: 290px; max-width: 100%; padding: 7px 10px; border-radius: 8px;
      border: 1px solid var(--border); font-size: 13px; font-weight: 600; background: #fff;
    }
    .stops-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .stop-chip {
      font-size: 11.5px; padding: 3px 9px; border-radius: 999px;
      border: 1px solid var(--border); background: #fff;
    }
    .stop-chip.done { background: var(--ok-bg); border-color: #86efac; color: var(--ok); text-decoration: line-through; }

    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(205px, 1fr)); gap: 9px; }
    .preset {
      text-align: left; padding: 10px 12px; border-radius: 11px; cursor: pointer;
      border: 1.5px solid var(--border); background: #fff; transition: all .14s ease;
    }
    .preset:hover { border-color: var(--accent); background: var(--accent-soft); transform: translateY(-1px); }
    .preset.danger:hover { border-color: var(--danger); background: var(--danger-bg); }
    .preset.warn:hover { border-color: var(--warn); background: var(--warn-bg); }
    .preset strong { display: block; font-size: 13px; color: var(--ink); margin-bottom: 2px; }
    .preset span { display: block; font-size: 11.5px; color: var(--muted); }

    .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .field label { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 600; margin-bottom: 4px; }
    .field input[type="range"], .field select, .field input[type="time"] { width: 100%; }
    .field select, .field input[type="time"] {
      padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border); font-size: 13px; background: #fff;
    }
    .time-quick { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; }
    .time-quick button {
      font-size: 11px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border);
      background: #f8faf9; cursor: pointer; font-weight: 600;
    }
    .time-quick button:hover { background: var(--accent-soft); border-color: var(--accent); }
    .checks { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; align-items: center; }
    .checks label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    button.btn {
      padding: 9px 16px; border-radius: 10px; border: none; font-size: 13px; font-weight: 700; cursor: pointer;
    }
    .btn-primary { background: var(--accent); color: #fff; }
    .btn-reset { background: #e5e7eb; color: #111827; }

    /* Standardized academic math styling */
    .math-box {
      font-family: "Cambria Math", "Times New Roman", Georgia, serif;
      font-size: 14.5px; background: #f8fbf9; border: 1px solid var(--border);
      border-left: 3.5px solid var(--accent); border-radius: 9px;
      padding: 10px 14px; margin: 8px 0; color: #0f2922; line-height: 1.75;
    }
    .math-box var { font-style: italic; font-weight: 600; }
    .math-box sub, .math-box sup { font-size: 0.74em; line-height: 0; }
    .frac {
      display: inline-flex; flex-direction: column; align-items: center;
      vertical-align: middle; margin: 0 3px; font-size: 0.9em; line-height: 1.15;
    }
    .frac .num { border-bottom: 1px solid #0f2922; padding: 0 4px 1px; }
    .frac .den { padding: 1px 4px 0; }

    .explain-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    @media (max-width: 920px) { .explain-grid { grid-template-columns: 1fr; } }
    .var-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 8px; }
    .var-box { border: 1px solid var(--border); border-radius: 10px; padding: 9px 11px; background: #fbfdfc; }
    .var-box.hit { border-color: #d97706; background: #fffbeb; }
    .var-box.crit { border-color: #dc2626; background: #fef2f2; }
    .var-k { font-size: 11.5px; color: var(--muted); font-weight: 600; }
    .var-v { font-size: 16px; font-weight: 800; color: var(--ink); margin-top: 2px; }
    .var-note { font-size: 11px; color: var(--muted); margin-top: 2px; }

    .weight-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 12.5px; }
    .weight-lbl { width: 155px; font-weight: 600; }
    .weight-bar-bg { flex: 1; height: 10px; background: #e8efec; border-radius: 99px; overflow: hidden; }
    .weight-bar { height: 100%; background: var(--accent); border-radius: 99px; transition: width .25s ease; }
    .weight-bar.boost { background: #d97706; }
    .weight-val { width: 46px; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }

    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 8px; }
    th, td { padding: 7px 8px; border-bottom: 1px solid #e7eeea; text-align: left; }
    th { background: #f2f6f4; font-weight: 700; font-size: 12px; color: var(--muted); }
    .tag { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .tag-in { background: var(--ok-bg); color: var(--ok); }
    .tag-out { background: var(--warn-bg); color: var(--warn); }
    .tag-mix { background: #e0f2fe; color: #0369a1; }

    .branch {
      display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px;
      border-radius: 10px; border: 1px solid var(--border); margin-bottom: 7px; background: #fafcfb;
    }
    .branch.on { border-color: var(--accent); background: var(--accent-soft); }
    .branch-icon { font-size: 14px; line-height: 1.3; }
    .branch-title { font-size: 13px; font-weight: 700; }
    .branch-rule { font-size: 11.5px; color: var(--muted); }

    .decision-banner {
      padding: 11px 13px; border-radius: 11px; font-size: 13px; margin-bottom: 10px;
      border: 1px solid var(--border); background: #f8faf9;
    }
    .decision-banner.critical { background: var(--danger-bg); border-color: #fca5a5; color: #7f1d1d; }
    .decision-banner.warning { background: var(--warn-bg); border-color: #fcd34d; color: #78350f; }
    .decision-banner.opportunity { background: var(--ok-bg); border-color: #86efac; color: #14532d; }
    .alt-card { border: 1px solid var(--border); border-radius: 10px; padding: 9px 11px; margin-top: 7px; background: #fff; }
    .alt-card strong { font-size: 13px; color: var(--accent); }
    .alt-meta { font-size: 11.5px; color: var(--muted); margin-top: 3px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Bảng điều khiển &amp; Giải thích Thuật toán trực tiếp — DiGo</h1>
        <div class="sub">Đồng bộ trực tiếp với lịch trình đang mở trên điện thoại &amp; danh sách lịch đã lưu · Có thể giả lập cả <b>giờ hệ thống trên điện thoại</b>.</div>
      </div>
      <div class="status-pill"><span id="statusDot" class="dot"></span><span id="statusText">Đang kết nối...</span></div>
    </header>

    <div class="card">
      <h2><span class="step-badge">1</span> Lịch trình đồng bộ &amp; Bảng điều khiển biến số</h2>
      <div class="sync-bar">
        <div>
          <div style="font-size:12px;color:var(--muted);font-weight:600;">Lịch trình đang dùng để tính toán &amp; đối chiếu:</div>
          <div id="syncSourceText" style="font-size:13.5px;font-weight:700;color:var(--accent);margin-top:2px;">Đang tải...</div>
          <div id="stopsPreview" class="stops-chips"></div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <select id="inItinerarySelect" onchange="onSelectItinerary()"></select>
          <button class="btn btn-reset" style="padding:7px 11px;font-size:12px;" onclick="refreshExplain()">Làm mới</button>
        </div>
      </div>

      <div class="grid">
        <button class="preset" onclick="applyPreset('reset')">
          <strong>Trở về thực tế (Reset)</strong>
          <span>Tắt mô phỏng, điện thoại dùng giờ &amp; thời tiết thật.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('rain85')">
          <strong>Mưa lớn 85%</strong>
          <span><i>w</i><sub>wea</sub> tăng 0,10→0,28 · Đổi điểm ngoài trời.</span>
        </button>
        <button class="preset danger" onclick="applyPreset('storm_flood')">
          <strong>Bão 52 km/h + Ngập Q.1</strong>
          <span><i>h</i><sub>safe</sub> = 0,25 · <i>μ</i><sub>edge</sub> = 1,85× · Né ngập.</span>
        </button>
        <button class="preset" onclick="applyPreset('early20')">
          <strong>Đi sớm 20 phút (Δ<i>t</i> = −20p)</strong>
          <span>Kích hoạt Nhánh 1: Thêm điểm vào thời gian dư.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('late25')">
          <strong>Trễ 25 phút + Kẹt xe 1,75×</strong>
          <span>Kích hoạt Nhánh 2 (Nén 0,78×) &amp; Nhánh 5 (Ô tô).</span>
        </button>
        <button class="preset danger" onclick="applyPreset('late45_unstarted')">
          <strong>Trễ 45 phút (chưa khởi hành)</strong>
          <span>Kích hoạt Nhánh 3: Dời toàn bộ lịch sang ngày mai.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('overstay_stop1')">
          <strong>Đã tới điểm #1 &amp; ở lại lố 25p</strong>
          <span>Khóa điểm #1 đã đi · Tự dời toàn bộ mốc giờ phía sau.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('heat39')">
          <strong>Nắng nóng 39 °C (đổi sang Ô tô)</strong>
          <span>Không ép đi bộ dưới nắng gắt → đề xuất Ô tô điều hòa.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('lunch_break')">
          <strong>Giả giờ điện thoại: 11:15</strong>
          <span>Sát giờ nghỉ trưa 11:30 → kiểm tra ca mở cửa.</span>
        </button>
        <button class="preset" onclick="applyPreset('hyst_normal')">
          <strong>Hysteresis: Mưa 65% (Bình thường)</strong>
          <span>65% &lt; ngưỡng 70% → CHƯA đổi lịch.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('hyst_warn')">
          <strong>Hysteresis: Mưa 65% (Đang cảnh báo)</strong>
          <span>65% ≥ ngưỡng 60% → DUY TRÌ cảnh báo.</span>
        </button>
      </div>

      <div class="controls" style="margin-top:14px;">
        <div class="field">
          <label><span>Giả lập đồng hồ điện thoại (<i>t</i><sub>thực tế</sub>)</span><span id="vClock">Theo Δt</span></label>
          <input id="inClock" type="time" />
          <div class="time-quick">
            <button type="button" onclick="setQuickClock('')">Theo Δt</button>
            <button type="button" onclick="setQuickClock('08:30')">08:30</button>
            <button type="button" onclick="setQuickClock('11:15')">11:15</button>
            <button type="button" onclick="setQuickClock('14:00')">14:00</button>
            <button type="button" onclick="setQuickClock('16:40')">16:40</button>
          </div>
        </div>
        <div class="field">
          <label><span>Độ lệch tiến độ Δ<i>t</i> (khi không cố định giờ)</span><span id="vOffset">0 phút</span></label>
          <input id="inOffset" type="range" min="-60" max="90" step="5" value="0" />
        </div>
        <div class="field">
          <label><span>Thời tiết</span><span id="vWeather">clear</span></label>
          <select id="inWeather">
            <option value="clear">Quang đãng (clear)</option>
            <option value="cloudy">Nhiều mây (cloudy)</option>
            <option value="rain">Mưa (rain)</option>
            <option value="storm">Bão mạnh (storm)</option>
            <option value="extreme_heat">Nắng nóng cực đoan (extreme_heat)</option>
          </select>
        </div>
        <div class="field">
          <label><span>Xác suất mưa <i>P</i><sub>rain</sub></span><span id="vProb">15%</span></label>
          <input id="inProb" type="range" min="0" max="100" step="5" value="15" />
        </div>
        <div class="field">
          <label><span>Hệ số kẹt xe <i>γ</i><sub>global</sub></span><span id="vTraffic">1.00×</span></label>
          <input id="inTraffic" type="range" min="1.0" max="2.4" step="0.05" value="1.0" />
        </div>
        <div class="field">
          <label><span>Gió <i>v</i><sub>wind</sub> / Nhiệt <i>T</i><sub>feels</sub></span><span id="vWindTemp">12 km/h · 32°C</span></label>
          <div style="display:flex;gap:6px;">
            <input id="inWind" type="range" min="0" max="70" step="2" value="12" title="Tốc độ gió (km/h)" />
            <input id="inTemp" type="range" min="24" max="42" step="1" value="32" title="Nhiệt độ cảm nhận (°C)" />
          </div>
        </div>
      </div>

      <div class="checks">
        <label><input id="inFlood" type="checkbox" /> Vùng ngập nặng Q.1 (<i>h</i><sub>safe</sub> = 0,25 · <i>μ</i><sub>edge</sub> = 1,85×)</label>
        <label><input id="inJam" type="checkbox" /> Vùng kẹt xe nặng Bến Thành (<i>μ</i><sub>edge</sub> = 1,65×)</label>
        <label>
          Trạng thái trước (Hysteresis):
          <select id="inPrevSev" style="margin-left:6px;padding:4px 8px;border-radius:6px;border:1px solid #ccc;">
            <option value="normal">normal (ngưỡng 70% / 1,65×)</option>
            <option value="warning">warning (hạ còn 60% / 1,55×)</option>
            <option value="critical">critical (hạ còn 60% / 1,55×)</option>
          </select>
        </label>
      </div>
      <div class="actions">
        <button class="btn btn-primary" onclick="applyCustom()">Gửi sang điện thoại &amp; Tính toán ngay</button>
        <button class="btn btn-reset" onclick="applyPreset('reset')">Reset về thực tế</button>
      </div>
    </div>

    <div class="card">
      <h2><span class="step-badge">2</span> Giá trị các biến số đầu vào &amp; kiểm tra ngưỡng</h2>
      <div id="varsGrid" class="var-grid">Đang tải...</div>
    </div>

    <div class="explain-grid">
      <div class="card">
        <h2><span class="step-badge">3</span> Thuật toán 1: Xếp hạng điểm đến &amp; Đa dạng hóa MMR</h2>
        <div class="math-box">
          <var>U</var><sub><var>i</var></sub> = <var>h</var><sub>safe</sub>(<var>i</var>, <var>H</var>) ·
          &sum;<sub><var>k</var>=1</sub><sup>6</sup> <var>w</var><sub><var>k</var></sub><sup>(<var>u</var>)</sup>(<var>C</var>) · <var>S</var><sub><var>k</var></sub>(<var>i</var>, <var>u</var>, <var>C</var>)
          <br/>
          <var>i</var><sup>*</sup> = arg max [ &lambda;<sub>MMR</sub> · <var>U</var><sub><var>i</var></sub> &minus; (1 &minus; &lambda;<sub>MMR</sub>) · max<sub><var>j</var>&isin;<var>R</var></sub> Sim(<var>i</var>, <var>j</var>) ], &nbsp; &lambda;<sub>MMR</sub> = 0,78
          <div style="font-family:system-ui,sans-serif;font-size:12px;margin-top:4px;color:var(--accent);">Chế độ hiện tại: <strong id="alg1Mode">...</strong></div>
        </div>
        <div id="weightsBox"></div>
        <table>
          <thead>
            <tr><th>#</th><th>Địa điểm (từ vị trí hiện tại)</th><th>Không gian</th><th><i>S</i><sub>wea</sub></th><th><i>U</i><sub><i>i</i></sub></th></tr>
          </thead>
          <tbody id="topSitesBody"></tbody>
        </table>
      </div>

      <div class="card">
        <h2><span class="step-badge">4</span> Thuật toán 2 &amp; 3: Di chuyển, Cây quyết định &amp; Kết quả Replan</h2>
        <div class="math-box">
          <var>t</var><sub>move</sub>(<var>A</var>, <var>B</var>, <var>t</var><sub>dep</sub>) =
          <span class="frac"><span class="num">1,32 · <var>d</var><sub>hav</sub> · 60</span><span class="den">1000 · <var>v</var><sub><var>p</var></sub></span></span>
          · min(3,2;&nbsp; max(&gamma;<sub>global</sub>, &mu;<sub>edge</sub>) · &mu;<sub>rush</sub>(<var>t</var><sub>dep</sub>)) + <var>t</var><sub>wait</sub>
          <br/>
          &Delta;<var>t</var> = <var>t</var><sub>thực tế</sub> &minus; <var>t</var><sub>kế hoạch</sub>
          <div id="travelEval" style="font-family:system-ui,sans-serif;font-size:12px;margin-top:4px;color:var(--ink);">...</div>
        </div>
        <div id="decisionBanner" class="decision-banner">Đang tính toán...</div>
        <div id="branchesBox"></div>
        <div style="margin-top:10px;font-size:13px;font-weight:700;">Lịch giờ mới sau khi thuật toán tự động tính lại (Ngày hiện tại):</div>
        <table>
          <thead><tr><th>Giờ mới</th><th>Điểm tham quan / Bữa ăn</th><th>Di chuyển</th><th>Thời lượng</th></tr></thead>
          <tbody id="updatedTimelineBody"></tbody>
        </table>
        <div style="margin-top:10px;font-size:13px;font-weight:700;">Phương án sau lọc Pareto 4 mục tiêu (gửi sang điện thoại):</div>
        <div id="altsBox"></div>
      </div>
    </div>
  </div>

  <script>
    const PRESETS = {
      rain85: {
        active: true, label: 'Mưa lớn 85%',
        weather_condition: 'rain', precipitation_prob: 85, wind_kmh: 24, feels_like_c: 28,
        time_offset_minutes: 0, simulated_time_hhmm: null, traffic_delay_factor: 1.25, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      storm_flood: {
        active: true, label: 'Bão 52 km/h + Ngập Q.1',
        weather_condition: 'storm', precipitation_prob: 95, wind_kmh: 52, feels_like_c: 27,
        time_offset_minutes: 10, simulated_time_hhmm: null, traffic_delay_factor: 1.75, previous_severity: 'normal',
        inject_q1_flood: true, inject_q1_jam: false
      },
      early20: {
        active: true, label: 'Đi sớm 20 phút (Δt = −20p)',
        weather_condition: 'clear', precipitation_prob: 10, wind_kmh: 10, feels_like_c: 31,
        time_offset_minutes: -20, simulated_time_hhmm: null, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      late25: {
        active: true, label: 'Trễ 25 phút + Kẹt xe 1,75×',
        weather_condition: 'cloudy', precipitation_prob: 20, wind_kmh: 14, feels_like_c: 33,
        time_offset_minutes: 25, simulated_time_hhmm: null, traffic_delay_factor: 1.75, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: true
      },
      late45_unstarted: {
        active: true, label: 'Trễ 45 phút (chưa khởi hành)',
        weather_condition: 'cloudy', precipitation_prob: 30, wind_kmh: 15, feels_like_c: 33,
        time_offset_minutes: 45, simulated_time_hhmm: null, traffic_delay_factor: 1.3, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      overstay_stop1: {
        active: true, label: 'Đã đến điểm #1 & ở lại lố 25 phút',
        weather_condition: 'clear', precipitation_prob: 10, wind_kmh: 12, feels_like_c: 32,
        time_offset_minutes: 25, simulated_time_hhmm: null, simulate_completed_count: 1,
        traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      heat39: {
        active: true, label: 'Nắng nóng cực đoan 39 °C (đề xuất Ô tô)',
        weather_condition: 'extreme_heat', precipitation_prob: 5, wind_kmh: 10, feels_like_c: 39,
        time_offset_minutes: 0, simulated_time_hhmm: null, simulate_completed_count: null,
        traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      lunch_break: {
        active: true, label: 'Giả đồng hồ 11:15 (sát giờ nghỉ trưa 11:30)',
        weather_condition: 'clear', precipitation_prob: 10, wind_kmh: 12, feels_like_c: 33,
        time_offset_minutes: 0, simulated_time_hhmm: '11:15', traffic_delay_factor: 1.15, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      hyst_normal: {
        active: true, label: 'Hysteresis: Mưa 65% (từ Bình thường)',
        weather_condition: 'rain', precipitation_prob: 65, wind_kmh: 18, feels_like_c: 29,
        time_offset_minutes: 0, simulated_time_hhmm: null, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      hyst_warn: {
        active: true, label: 'Hysteresis: Mưa 65% (đang Cảnh báo)',
        weather_condition: 'rain', precipitation_prob: 65, wind_kmh: 18, feels_like_c: 29,
        time_offset_minutes: 0, simulated_time_hhmm: null, traffic_delay_factor: 1.0, previous_severity: 'warning',
        inject_q1_flood: false, inject_q1_jam: false
      }
    };

    const $ = (id) => document.getElementById(id);
    function setQuickClock(hhmm) {
      $('inClock').value = hhmm;
      syncLabels();
    }
    function syncLabels() {
      $('vWeather').textContent = $('inWeather').value;
      const off = Number($('inOffset').value);
      $('vOffset').textContent = (off > 0 ? '+' : '') + off + ' phút';
      $('vProb').textContent = $('inProb').value + '%';
      $('vTraffic').textContent = Number($('inTraffic').value).toFixed(2) + '×';
      $('vWindTemp').textContent = $('inWind').value + ' km/h · ' + $('inTemp').value + '°C';
      $('vClock').textContent = $('inClock').value ? ('Cố định ' + $('inClock').value) : 'Theo Δt';
    }
    ['inWeather','inOffset','inProb','inTraffic','inWind','inTemp','inClock'].forEach((id) => {
      $(id).addEventListener('input', syncLabels);
    });

    function venueTag(v) {
      if (v === 'indoor') return '<span class="tag tag-in">Trong nhà</span>';
      if (v === 'outdoor') return '<span class="tag tag-out">Ngoài trời</span>';
      return '<span class="tag tag-mix">Hỗn hợp</span>';
    }

    function renderExplain(data) {
      const st = data.state;
      const sync = data.itinerary_sync || {};
      const v = data.variables;
      const a1 = data.algorithm_1;
      const a2 = data.algorithm_2;
      const a3 = data.algorithm_3;

      $('statusDot').className = 'dot' + (st.active ? ' live' : '');
      $('statusText').textContent = st.active
        ? 'ĐANG MÔ PHỎNG (v' + st.version + '): ' + st.label
        : 'Chế độ thực tế (v' + st.version + ')';

      // Itinerary selector
      $('syncSourceText').textContent = sync.active_source_label || '';
      const sel = $('inItinerarySelect');
      const avail = sync.available_itineraries || [];
      const curVal = st.selected_itinerary_id || (sync.phone_connected ? '__phone__' : (avail[0] ? avail[0].id : ''));
      sel.innerHTML = avail.length
        ? avail.map((it) => '<option value="' + it.id + '"' + (it.id === curVal ? ' selected' : '') + '>' + it.title + '</option>').join('')
        : '<option value="">(Mặc định Q.1 — hãy mở/lưu lịch trên app)</option>';

      $('stopsPreview').innerHTML = (sync.stops_preview || []).map((s) =>
        '<span class="stop-chip ' + (s.completed ? 'done' : '') + '">N' + s.day + ' · ' + s.arrival + ' ' + s.title + '</span>'
      ).join('');

      if (st.weather_condition) $('inWeather').value = st.weather_condition;
      $('inOffset').value = st.time_offset_minutes || 0;
      $('inClock').value = st.simulated_time_hhmm || '';
      $('inProb').value = v.precipitation_prob;
      $('inTraffic').value = v.gamma_global;
      $('inWind').value = v.wind_kmh;
      $('inTemp').value = v.feels_like_c;
      $('inFlood').checked = !!st.inject_q1_flood;
      $('inJam').checked = !!st.inject_q1_jam;
      $('inPrevSev').value = v.previous_severity || 'normal';
      syncLabels();

      // Panel 2: Variables
      const varCards = [
        { k: 'Đồng hồ &amp; Độ lệch &Delta;<i>t</i>', val: v.current_time_sim + ' (' + (v.delta_t_min > 0 ? '+' : '') + v.delta_t_min + 'p)', note: 'Mốc kế hoạch ' + v.planned_anchor + (v.simulated_time_hhmm ? ' · Giờ giả lập cố định' : ''), cls: Math.abs(v.delta_t_min) >= 15 ? 'hit' : '' },
        { k: 'Xác suất mưa <i>P</i><sub>rain</sub>', val: v.precipitation_prob + '%', note: 'Ngưỡng ' + v.rain_threshold + '% → ' + (v.rain_triggered ? 'ĐẠT (đổi lịch)' : 'Chưa đạt'), cls: v.rain_triggered ? 'hit' : '' },
        { k: 'Kẹt xe toàn cục &gamma;<sub>global</sub>', val: v.gamma_global.toFixed(2) + '×', note: 'Ngưỡng ' + v.traffic_threshold.toFixed(2) + '× → ' + (v.traffic_triggered ? 'ĐẠT' : 'Bình thường'), cls: v.traffic_triggered ? 'hit' : '' },
        { k: 'Cảnh báo đoạn &mu;<sub>edge</sub>', val: v.mu_edge.toFixed(2) + '×', note: 'An toàn <i>h</i><sub>safe</sub> = ' + v.h_safe_flood_zone.toFixed(2), cls: v.mu_edge > 1.0 ? 'crit' : '' },
        { k: 'Gió <i>v</i><sub>wind</sub> / Nhiệt <i>T</i><sub>feels</sub>', val: v.wind_kmh + ' km/h · ' + v.feels_like_c + '°C', note: (v.storm_triggered ? 'BÃO (≥45) ' : '') + (v.heat_triggered ? 'NẮNG NÓNG (≥37°C)' : (!v.storm_triggered ? 'Trong ngưỡng an toàn' : '')), cls: v.storm_triggered ? 'crit' : (v.heat_triggered ? 'hit' : '') },
        { k: 'Vùng trễ Hysteresis', val: v.previous_severity, note: v.hysteresis_mode, cls: v.previous_severity !== 'normal' ? 'hit' : '' },
      ];
      $('varsGrid').innerHTML = varCards.map((c) =>
        '<div class="var-box ' + c.cls + '"><div class="var-k">' + c.k + '</div><div class="var-v">' + c.val + '</div><div class="var-note">' + c.note + '</div></div>'
      ).join('');

      // Panel 3: Algorithm 1
      $('alg1Mode').textContent = a1.indoor_mode ? 'ƯU TIÊN TRONG NHÀ (w_wea tăng 0,10 → 0,28)' : 'BÌNH THƯỜNG (w_wea = 0,10)';
      const wLabels = [
        ['dist', 'Khoảng cách (<i>w</i><sub>dist</sub>)'],
        ['nov', 'Độ mới (<i>w</i><sub>nov</sub>)'],
        ['sim', 'Sở thích (<i>w</i><sub>sim</sub>)'],
        ['rat', 'Đánh giá Bayes (<i>w</i><sub>rat</sub>)'],
        ['sta', 'Trạng thái mở (<i>w</i><sub>sta</sub>)'],
        ['wea', 'Thời tiết (<i>w</i><sub>wea</sub>)'],
      ];
      $('weightsBox').innerHTML = wLabels.map(([k, lbl]) => {
        const val = Number(a1.weights[k] || 0);
        const pct = Math.min(100, Math.round(val * 300));
        const boost = (k === 'wea' && a1.indoor_mode) ? ' boost' : '';
        return '<div class="weight-row"><div class="weight-lbl">' + lbl + '</div><div class="weight-bar-bg"><div class="weight-bar' + boost + '" style="width:' + pct + '%"></div></div><div class="weight-val">' + val.toFixed(2) + '</div></div>';
      }).join('');

      $('topSitesBody').innerHTML = a1.top_sites.map((s, idx) =>
        '<tr><td><strong>' + (idx + 1) + '</strong></td><td><strong>' + s.name + '</strong><div style="font-size:11px;color:#566b63">' + (s.reasons[0] || '') + '</div></td><td>' + venueTag(s.venue_type) + '</td><td>' + s.s_weather.toFixed(2) + '</td><td><strong>' + s.score.toFixed(4) + '</strong></td></tr>'
      ).join('');

      // Panel 4: Algorithm 2 & 3
      $('travelEval').innerHTML =
        'Chặng mẫu: <b>' + a2.sample_leg + '</b> (' + Math.round(a2.distance_road_m) + ' m) → Xe máy bình thường <b>' +
        a2.motorbike_normal_min + 'p</b> · Hiện tại <b>' + a2.motorbike_live_min + 'p</b> · Đi bộ <b>' + a2.walking_live_min + 'p</b>';

      const diff = a3.diff_summary || {};
      const inB = Math.round((diff.indoor_ratio_before || 0) * 100);
      const inA = Math.round((diff.indoor_ratio_after || 0) * 100);
      const sev = a3.severity || 'info';
      const trigHtml = (a3.triggers || []).length
        ? a3.triggers.map((t) => '• <strong>' + t.title + '</strong> — ' + t.detail).join('<br/>')
        : '• Không có biến cố vượt ngưỡng → <strong>Giữ nguyên lịch trình hiện tại</strong>.';
      $('decisionBanner').className = 'decision-banner ' + sev;
      $('decisionBanner').innerHTML =
        '<strong>Quyết định TT3 [' + sev.toUpperCase() + '] · Thông báo điện thoại: ' + (a3.should_notify_user ? 'CÓ' : 'KHÔNG') + '</strong><br/>' +
        trigHtml + '<br/>' +
        '<span style="font-size:12px;">Diff: Giữ <b>' + (diff.kept_site_ids || []).length + '</b> · Bỏ <b>' + (diff.removed_site_ids || []).length + '</b> · Thêm <b>' + (diff.added_site_ids || []).length + '</b> · Trong nhà: <b>' + inB + '% → ' + inA + '%</b></span>';

      $('branchesBox').innerHTML = (a3.branches || []).map((b) =>
        '<div class="branch ' + (b.active ? 'on' : '') + '"><div class="branch-icon">' + (b.active ? '✅' : '⬜') + '</div><div><div class="branch-title">' + b.name + '</div><div class="branch-rule">' + b.rule + '</div></div></div>'
      ).join('');

      $('updatedTimelineBody').innerHTML = (a3.updated_timeline || []).length
        ? a3.updated_timeline.map((it) =>
            '<tr><td><strong>' + it.arrival_time + ' – ' + it.departure_time + '</strong></td><td>' +
            (it.item_type === 'meal' ? '🍜 ' : '📍 ') + it.title + '</td><td>' +
            (it.travel_minutes || 0) + 'p</td><td>' + (it.duration_minutes || 0) + 'p</td></tr>'
          ).join('')
        : '<tr><td colspan="4" style="color:#566b63">Không còn điểm khả thi trong hôm nay (xem phương án Dời sang ngày mai bên dưới).</td></tr>';

      $('altsBox').innerHTML = (a3.alternatives || []).length
        ? a3.alternatives.map((a) =>
            '<div class="alt-card"><strong>' + a.strategy_id + '</strong> — ' + a.label +
            '<div class="alt-meta">Số điểm: <b>' + a.total_sites + '</b> · Tổng di chuyển: <b>' + a.total_travel_min + ' phút</b> · Chi phí dự kiến: <b>' + Number(a.estimated_total_vnd || 0).toLocaleString('vi-VN') + 'đ</b></div></div>'
          ).join('')
        : '<div style="font-size:12.5px;color:#566b63;margin-top:6px;">Không cần sinh phương án thay thế (lịch hiện tại đã tối ưu).</div>';
    }

    async function refreshExplain(selectedId) {
      const q = selectedId ? ('?itinerary_id=' + encodeURIComponent(selectedId)) : '';
      const res = await fetch('/api/v1/demo/explain' + q);
      renderExplain(await res.json());
    }

    async function onSelectItinerary() {
      const id = $('inItinerarySelect').value || null;
      await refreshExplain(id);
    }

    async function applyPreset(key) {
      const selId = $('inItinerarySelect').value || null;
      if (key === 'reset') {
        await fetch('/api/v1/demo/reset', { method: 'POST' });
        await refreshExplain(selId);
        return;
      }
      await fetch('/api/v1/demo/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({}, PRESETS[key], { selected_itinerary_id: selId })),
      });
      await refreshExplain(selId);
    }

    async function applyCustom() {
      const selId = $('inItinerarySelect').value || null;
      const clock = ($('inClock').value || '').trim() || null;
      const body = {
        active: true,
        label: 'Tùy chỉnh (' + $('inWeather').value + (clock ? ', ' + clock : ', Δt=' + $('inOffset').value + 'p') + ')',
        weather_condition: $('inWeather').value,
        precipitation_prob: Number($('inProb').value),
        wind_kmh: Number($('inWind').value),
        feels_like_c: Number($('inTemp').value),
        time_offset_minutes: Number($('inOffset').value),
        simulated_time_hhmm: clock,
        traffic_delay_factor: Number($('inTraffic').value),
        previous_severity: $('inPrevSev').value || 'normal',
        inject_q1_flood: $('inFlood').checked,
        inject_q1_jam: $('inJam').checked,
        selected_itinerary_id: selId,
      };
      await fetch('/api/v1/demo/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      await refreshExplain(selId);
    }

    refreshExplain().catch((e) => {
      $('statusText').textContent = 'Lỗi kết nối: ' + e;
    });
    // Auto-refresh list every 5s in case user opens a new itinerary on the phone
    setInterval(() => {
      const selId = $('inItinerarySelect').value || null;
      refreshExplain(selId).catch(() => {});
    }, 5000);
  </script>
</body>
</html>
"""


@page_router.get("/demo-control", response_class=HTMLResponse)
async def demo_control_page() -> HTMLResponse:
    return HTMLResponse(content=DEMO_CONTROL_HTML)
