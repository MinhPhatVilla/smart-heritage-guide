"""Dual-screen Demo Control Panel router (`/demo-control` & `/api/v1/demo/*`).

Includes `GET /api/v1/demo/explain` which runs the live recommendation, travel,
and mid-trip replanning algorithms against the real DB under the current demo
state so presenters can visually inspect every variable, intermediate formula,
decision-tree branch, and Pareto-filtered outcome in real time.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.entities import HeritageSite, Restaurant
from app.schemas.dto import WeatherContextDTO
from app.services.demo_sim_service import (
    DemoSimState,
    DemoSimUpdateRequest,
    build_demo_weather_context,
    get_demo_injected_hazards,
    get_demo_state,
    reset_demo_state,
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


@api_router.get("/explain")
async def explain_demo_algorithms(
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Run live Algorithms 1–3 on the current demo state and return a full explainable trace."""
    st = get_demo_state()
    sites = list(
        (await db.execute(select(HeritageSite).where(HeritageSite.is_deleted.is_(False)))).scalars().all()
    )
    restaurants = list((await db.execute(select(Restaurant))).scalars().all())
    hazards = get_demo_injected_hazards()

    # --- Effective input variables ---
    eff_weather = st.weather_condition or "clear"
    eff_prob = st.precipitation_prob if st.precipitation_prob is not None else (85 if eff_weather == "rain" else (95 if eff_weather == "storm" else 15))
    eff_wind = st.wind_kmh if st.wind_kmh is not None else (52.0 if eff_weather == "storm" else 12.0)
    eff_feels = st.feels_like_c if st.feels_like_c is not None else (39.0 if eff_weather == "extreme_heat" else 32.0)
    eff_traffic = float(st.traffic_delay_factor or 1.0)
    eff_drift = int(st.time_offset_minutes or 0)
    eff_prev_sev = st.previous_severity or "normal"

    # Hysteresis thresholds (exact same formulas as replan_multi_day_itinerary)
    in_warn_prev = eff_prev_sev in ("warning", "critical")
    rain_threshold = 60 if in_warn_prev else 70
    traffic_threshold = 1.55 if in_warn_prev else 1.65
    rain_triggered = eff_weather in ("rain", "storm") and eff_prob >= rain_threshold
    storm_triggered = eff_wind >= 45.0 or eff_weather == "storm"
    heat_triggered = eff_feels >= 37.0 and eff_weather in ("clear", "cloudy", "extreme_heat")
    traffic_triggered = eff_traffic >= traffic_threshold
    flood_triggered = any(h.get("hazard_type") == "flood" for h in hazards)

    # --- Algorithm 1: Live Ranking Trace (Origin: Chợ Bến Thành 10.7725, 106.6980) ---
    wx_dict = build_demo_weather_context()
    wx_dto = WeatherContextDTO(**wx_dict) if wx_dict else WeatherContextDTO(
        condition_kind="clear",
        temperature_c=30.5,
        apparent_temperature_c=32.0,
        rain_probability_percent=15,
        indoor_preferred=False,
        severity="normal",
    )
    indoor_mode = bool(wx_dto.indoor_preferred) or wx_dto.severity in ("rain_caution", "severe_storm")
    weights = compute_adaptive_user_weights(indoor_mode=indoor_mode, visited_count=0, preferred_count=0)

    rec_resp = rank_heritage_sites(
        sites,
        restaurants,
        lat=10.7725,
        lng=106.6980,
        language="vi",
        preferred_categories=[],
        visited_site_ids=[],
        max_results=5,
        current_hour=10.0,
        weather_context=wx_dto,
        active_hazards=hazards,
        use_mmr_diversity=True,
    )
    site_by_id = {str(s.id): s for s in sites}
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

    # --- Algorithm 2: Travel Sample (Chợ Bến Thành -> Dinh Độc Lập / Bảo tàng) ---
    dep_min = max(480, min(1140, 600 + eff_drift))  # baseline 10:00 + drift
    t_walk, d_walk = estimate_travel(10.7725, 106.6980, 10.7770, 106.6953, "walking", eff_traffic, dep_min, hazards)
    t_bike_base, d_bike = estimate_travel(10.7725, 106.6980, 10.7798, 106.6999, "motorbike", 1.0, 600, [])
    t_bike_live, _ = estimate_travel(10.7725, 106.6980, 10.7798, 106.6999, "motorbike", eff_traffic, dep_min, hazards)
    edge_mult_est = 1.85 if st.inject_q1_flood else (1.65 if st.inject_q1_jam else 1.0)

    # --- Algorithm 3: Live Replan Trace (Reference 2-day Q.1 trip starting 08:30, planned anchor 10:00) ---
    planned_anchor = "10:00"
    sim_cur_min = max(480, min(1140, parse_hhmm(planned_anchor, 600) + eff_drift))
    sim_cur_hhmm = format_hhmm(sim_cur_min)
    # Pick 4 reference Q.1 sites if available
    ref_ids = [
        sid
        for sid in ("dinh-doc-lap", "bao-tang-chung-tich-chien-tranh", "buu-dien-trung-tam-sai-gon", "cho-ben-thanh")
        if sid in site_by_id
    ]
    if len(ref_ids) < 3:
        ref_ids = [str(s.id) for s in sites[:4]]
    # Simulate 0 completed if heavy delay > 35p so shift_schedule_next_day fires cleanly, else 1 completed
    completed_demo = [] if (eff_drift > 35 or storm_triggered or flood_triggered) else ref_ids[:1]
    remaining_demo = [sid for sid in ref_ids if sid not in completed_demo]

    replan_res = replan_multi_day_itinerary(
        sites,
        restaurants,
        itinerary_id="demo-explain-trace",
        zone_path="hcm.core",
        num_days=2,
        current_day_index=1,
        current_time=sim_cur_hhmm,
        planned_current_time=planned_anchor,
        current_lat=10.7725,
        current_lng=106.6980,
        transport_mode="walking" if (eff_weather in ("rain", "storm") or eff_drift >= 25) else "motorbike",
        pace="balanced",
        day_start_time="08:30",
        day_end_time="17:30",
        budget_vnd=1_000_000,
        include_meals=True,
        completed_site_ids=completed_demo,
        planned_weather_by_day=["clear", "clear"],
        live_weather_by_day=[eff_weather, "clear"],
        precipitation_prob=eff_prob,
        wind_kmh=eff_wind,
        feels_like_c=eff_feels,
        traffic_delay_factor=eff_traffic,
        active_hazards=hazards,
        original_remaining_site_ids=remaining_demo,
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
            "name": "Nhánh 2: Nén thời lượng tham quan (× 0,78, sàn 0,68)",
            "rule": f"Δt ≥ +15 phút hoặc γ_global ≥ {traffic_threshold:.2f} (hiện Δt={eff_drift:+d}p, γ={eff_traffic:.2f}×)",
            "active": "visit_compression" in fired_strats,
        },
        {
            "id": "shift_schedule_next_day",
            "name": "Nhánh 3: Dời toàn bộ lịch sang ngày kế tiếp",
            "rule": "Chưa đi điểm nào & (Δt > +35p / bão / ngập / kẹt xe đạt ngưỡng)",
            "active": "shift_schedule_next_day" in fired_strats,
        },
        {
            "id": "cross_day_weather_swap",
            "name": "Nhánh 4: Đổi ngày theo thời tiết",
            "rule": "Còn ≥ 2 ngày & hôm nay mưa/bão trong khi ngày sau quang đãng",
            "active": "cross_day_weather_swap" in fired_strats,
        },
        {
            "id": "upgrade_transport_to_car",
            "name": "Nhánh 5: Chuyển Đi bộ → Ô tô / Taxi",
            "rule": "Đang đi bộ & (mưa/bão/ngập hoặc Δt ≥ +25 phút)",
            "active": "upgrade_transport_to_car" in fired_strats,
        },
    ]

    return {
        "state": st.model_dump(),
        "variables": {
            "delta_t_min": eff_drift,
            "current_time_sim": sim_cur_hhmm,
            "planned_anchor": planned_anchor,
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
        },
    }


DEMO_CONTROL_HTML = """<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DiGo — Bảng điều khiển & Giải thích Thuật toán trực tiếp</title>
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
    .wrap { max-width: 1220px; margin: 0 auto; }
    header {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 12px; margin-bottom: 16px;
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
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 9px; }
    .preset {
      text-align: left; padding: 10px 12px; border-radius: 11px; cursor: pointer;
      border: 1.5px solid var(--border); background: #fff; transition: all .14s ease;
    }
    .preset:hover { border-color: var(--accent); background: var(--accent-soft); transform: translateY(-1px); }
    .preset.danger:hover { border-color: var(--danger); background: var(--danger-bg); }
    .preset.warn:hover { border-color: var(--warn); background: var(--warn-bg); }
    .preset strong { display: block; font-size: 13px; color: var(--ink); margin-bottom: 2px; }
    .preset span { display: block; font-size: 11.5px; color: var(--muted); }
    .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
    .field label { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 600; margin-bottom: 4px; }
    .field input[type="range"], .field select { width: 100%; }
    .field select { padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border); font-size: 12.5px; }
    .checks { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; align-items: center; }
    .checks label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    button.btn {
      padding: 9px 16px; border-radius: 10px; border: none; font-size: 13px; font-weight: 700; cursor: pointer;
    }
    .btn-primary { background: var(--accent); color: #fff; }
    .btn-reset { background: #e5e7eb; color: #111827; }

    /* Live Explainable Algorithm Panels */
    .explain-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    @media (max-width: 900px) { .explain-grid { grid-template-columns: 1fr; } }
    .var-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
    .var-box {
      border: 1px solid var(--border); border-radius: 10px; padding: 9px 11px; background: #fbfdfc;
    }
    .var-box.hit { border-color: #d97706; background: #fffbeb; }
    .var-box.crit { border-color: #dc2626; background: #fef2f2; }
    .var-k { font-size: 11px; color: var(--muted); font-weight: 600; }
    .var-v { font-size: 16px; font-weight: 800; color: var(--ink); margin-top: 2px; }
    .var-note { font-size: 11px; color: var(--muted); margin-top: 2px; }

    .weight-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 12.5px; }
    .weight-lbl { width: 135px; font-weight: 600; }
    .weight-bar-bg { flex: 1; height: 10px; background: #e8efec; border-radius: 99px; overflow: hidden; }
    .weight-bar { height: 100%; background: var(--accent); border-radius: 99px; transition: width .25s ease; }
    .weight-bar.boost { background: #d97706; }
    .weight-val { width: 46px; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }

    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 8px; }
    th, td { padding: 7px 8px; border-bottom: 1px solid #e7eeea; text-align: left; }
    th { background: #f2f6f4; font-weight: 700; font-size: 12px; color: var(--muted); }
    .tag {
      display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 700;
    }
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

    .formula-box {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px; background: #f3f7f5; border: 1px solid var(--border);
      border-radius: 10px; padding: 10px 12px; margin: 8px 0; color: #10332a;
    }
    .decision-banner {
      padding: 11px 13px; border-radius: 11px; font-size: 13px; margin-bottom: 10px;
      border: 1px solid var(--border); background: #f8faf9;
    }
    .decision-banner.critical { background: var(--danger-bg); border-color: #fca5a5; color: #7f1d1d; }
    .decision-banner.warning { background: var(--warn-bg); border-color: #fcd34d; color: #78350f; }
    .decision-banner.opportunity { background: var(--ok-bg); border-color: #86efac; color: #14532d; }
    .alt-card {
      border: 1px solid var(--border); border-radius: 10px; padding: 9px 11px; margin-top: 7px; background: #fff;
    }
    .alt-card strong { font-size: 13px; color: var(--accent); }
    .alt-meta { font-size: 11.5px; color: var(--muted); margin-top: 3px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Bảng điều khiển &amp; Giải thích Thuật toán trực tiếp — DiGo</h1>
        <div class="sub">Chỉnh biến số ở đây → xem ngay <b>Giá trị biến → Công thức tính → Cây quyết định</b> trên màn chiếu, đồng thời điện thoại tự cập nhật sau ~2 giây.</div>
      </div>
      <div class="status-pill"><span id="statusDot" class="dot"></span><span id="statusText">Đang kết nối...</span></div>
    </header>

    <div class="card">
      <h2><span class="step-badge">1</span> Chọn kịch bản nhanh (hoặc kéo thanh trượt bên dưới)</h2>
      <div class="grid">
        <button class="preset" onclick="applyPreset('reset')">
          <strong>Trở về thực tế (Reset)</strong>
          <span>Tắt mô phỏng, điện thoại dùng dữ liệu thật.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('rain85')">
          <strong>Mưa lớn 85%</strong>
          <span>w_wea tăng 0,10→0,28 · Đổi sang điểm trong nhà.</span>
        </button>
        <button class="preset danger" onclick="applyPreset('storm_flood')">
          <strong>Bão 52 km/h + Ngập Q.1</strong>
          <span>h_safe = 0,25 · μ_edge = 1,85× · Né vùng ngập.</span>
        </button>
        <button class="preset" onclick="applyPreset('early20')">
          <strong>Đi sớm 20 phút (Δt = −20p)</strong>
          <span>Kích hoạt Nhánh 1: Thêm điểm vào thời gian dư.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('late25')">
          <strong>Trễ 25 phút + Kẹt xe 1,75×</strong>
          <span>Kích hoạt Nhánh 2 (Nén 0,78×) &amp; Nhánh 5 (Ô tô).</span>
        </button>
        <button class="preset danger" onclick="applyPreset('late45_unstarted')">
          <strong>Trễ 45 phút (chưa đi)</strong>
          <span>Kích hoạt Nhánh 3: Dời toàn bộ lịch sang ngày mai.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('heat39')">
          <strong>Nắng nóng cực đoan 39 °C</strong>
          <span>Vượt ngưỡng 37 °C → ưu tiên không gian mát.</span>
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
          <label><span>Độ lệch tiến độ Δt</span><span id="vOffset">0 phút</span></label>
          <input id="inOffset" type="range" min="-60" max="90" step="5" value="0" />
        </div>
        <div class="field">
          <label><span>Xác suất mưa P_rain</span><span id="vProb">15%</span></label>
          <input id="inProb" type="range" min="0" max="100" step="5" value="15" />
        </div>
        <div class="field">
          <label><span>Hệ số kẹt xe γ_global</span><span id="vTraffic">1.00×</span></label>
          <input id="inTraffic" type="range" min="1.0" max="2.4" step="0.05" value="1.0" />
        </div>
        <div class="field">
          <label><span>Tốc độ gió v_wind</span><span id="vWind">12 km/h</span></label>
          <input id="inWind" type="range" min="0" max="70" step="2" value="12" />
        </div>
        <div class="field">
          <label><span>Nhiệt độ cảm nhận T_feels</span><span id="vTemp">32 °C</span></label>
          <input id="inTemp" type="range" min="24" max="42" step="1" value="32" />
        </div>
      </div>
      <div class="checks">
        <label><input id="inFlood" type="checkbox" /> Vùng ngập nặng Q.1 (h_safe = 0,25 · μ_edge = 1,85×)</label>
        <label><input id="inJam" type="checkbox" /> Vùng kẹt xe nặng Bến Thành (μ_edge = 1,65×)</label>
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
        <button class="btn btn-primary" onclick="applyCustom()">Áp dụng &amp; Tính toán lại ngay</button>
        <button class="btn btn-reset" onclick="applyPreset('reset')">Reset về thực tế</button>
      </div>
    </div>

    <div class="card">
      <h2><span class="step-badge">2</span> Giá trị các biến số đang đưa vào thuật toán</h2>
      <div id="varsGrid" class="var-grid">Đang tải...</div>
    </div>

    <div class="explain-grid">
      <div class="card">
        <h2><span class="step-badge">3</span> Thuật toán 1: Trọng số thích nghi &amp; Top 5 xếp hạng (MMR λ = 0,78)</h2>
        <div class="formula-box">U_i = h_safe(i, H) · Σ w_k · S_k(i, u, C)   |   Chế độ: <strong id="alg1Mode">...</strong></div>
        <div id="weightsBox"></div>
        <table>
          <thead>
            <tr><th>#</th><th>Địa điểm (gốc Chợ Bến Thành)</th><th>Không gian</th><th>S_wea</th><th>Tổng U_i</th></tr>
          </thead>
          <tbody id="topSitesBody"></tbody>
        </table>
      </div>

      <div class="card">
        <h2><span class="step-badge">4</span> Thuật toán 2 &amp; 3: Di chuyển, Cây quyết định &amp; Kết quả Replan</h2>
        <div id="travelFormula" class="formula-box">...</div>
        <div id="decisionBanner" class="decision-banner">Đang tính toán...</div>
        <div id="branchesBox"></div>
        <div style="margin-top:10px;font-size:13px;font-weight:700;">Phương án sau lọc Pareto (gửi về điện thoại cho khách chọn):</div>
        <div id="altsBox"></div>
      </div>
    </div>
  </div>

  <script>
    const PRESETS = {
      rain85: {
        active: true, label: 'Mưa lớn 85%',
        weather_condition: 'rain', precipitation_prob: 85, wind_kmh: 24, feels_like_c: 28,
        time_offset_minutes: 0, traffic_delay_factor: 1.25, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      storm_flood: {
        active: true, label: 'Bão 52 km/h + Ngập Q.1',
        weather_condition: 'storm', precipitation_prob: 95, wind_kmh: 52, feels_like_c: 27,
        time_offset_minutes: 10, traffic_delay_factor: 1.75, previous_severity: 'normal',
        inject_q1_flood: true, inject_q1_jam: false
      },
      early20: {
        active: true, label: 'Đi sớm 20 phút (Δt = −20p)',
        weather_condition: 'clear', precipitation_prob: 10, wind_kmh: 10, feels_like_c: 31,
        time_offset_minutes: -20, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      late25: {
        active: true, label: 'Trễ 25 phút + Kẹt xe 1,75×',
        weather_condition: 'cloudy', precipitation_prob: 20, wind_kmh: 14, feels_like_c: 33,
        time_offset_minutes: 25, traffic_delay_factor: 1.75, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: true
      },
      late45_unstarted: {
        active: true, label: 'Trễ 45 phút (chưa khởi hành)',
        weather_condition: 'cloudy', precipitation_prob: 30, wind_kmh: 15, feels_like_c: 33,
        time_offset_minutes: 45, traffic_delay_factor: 1.3, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      heat39: {
        active: true, label: 'Nắng nóng cực đoan 39 °C',
        weather_condition: 'extreme_heat', precipitation_prob: 5, wind_kmh: 10, feels_like_c: 39,
        time_offset_minutes: 0, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      hyst_normal: {
        active: true, label: 'Hysteresis: Mưa 65% (từ Bình thường)',
        weather_condition: 'rain', precipitation_prob: 65, wind_kmh: 18, feels_like_c: 29,
        time_offset_minutes: 0, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      hyst_warn: {
        active: true, label: 'Hysteresis: Mưa 65% (đang Cảnh báo)',
        weather_condition: 'rain', precipitation_prob: 65, wind_kmh: 18, feels_like_c: 29,
        time_offset_minutes: 0, traffic_delay_factor: 1.0, previous_severity: 'warning',
        inject_q1_flood: false, inject_q1_jam: false
      }
    };

    const $ = (id) => document.getElementById(id);
    function syncLabels() {
      $('vWeather').textContent = $('inWeather').value;
      const off = Number($('inOffset').value);
      $('vOffset').textContent = (off > 0 ? '+' : '') + off + ' phút';
      $('vProb').textContent = $('inProb').value + '%';
      $('vTraffic').textContent = Number($('inTraffic').value).toFixed(2) + '×';
      $('vWind').textContent = $('inWind').value + ' km/h';
      $('vTemp').textContent = $('inTemp').value + ' °C';
    }
    ['inWeather','inOffset','inProb','inTraffic','inWind','inTemp'].forEach((id) => {
      $(id).addEventListener('input', syncLabels);
    });

    function venueTag(v) {
      if (v === 'indoor') return '<span class="tag tag-in">Trong nhà</span>';
      if (v === 'outdoor') return '<span class="tag tag-out">Ngoài trời</span>';
      return '<span class="tag tag-mix">Hỗn hợp</span>';
    }

    function renderExplain(data) {
      const st = data.state;
      const v = data.variables;
      const a1 = data.algorithm_1;
      const a2 = data.algorithm_2;
      const a3 = data.algorithm_3;

      $('statusDot').className = 'dot' + (st.active ? ' live' : '');
      $('statusText').textContent = st.active
        ? 'ĐANG MÔ PHỎNG (v' + st.version + '): ' + st.label
        : 'Chế độ thực tế (v' + st.version + ')';
      if (st.weather_condition) $('inWeather').value = st.weather_condition;
      $('inOffset').value = st.time_offset_minutes || 0;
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
        { k: 'Độ lệch tiến độ Δt', val: (v.delta_t_min > 0 ? '+' : '') + v.delta_t_min + ' phút', note: 'Kế hoạch ' + v.planned_anchor + ' → Thực tế ' + v.current_time_sim, cls: Math.abs(v.delta_t_min) >= 15 ? 'hit' : '' },
        { k: 'Xác suất mưa P_rain', val: v.precipitation_prob + '%', note: 'Ngưỡng: ' + v.rain_threshold + '% → ' + (v.rain_triggered ? 'ĐẠT (đổi lịch)' : 'Chưa đạt'), cls: v.rain_triggered ? 'hit' : '' },
        { k: 'Hệ số kẹt xe γ_global', val: v.gamma_global.toFixed(2) + '×', note: 'Ngưỡng: ' + v.traffic_threshold.toFixed(2) + '× → ' + (v.traffic_triggered ? 'ĐẠT' : 'Bình thường'), cls: v.traffic_triggered ? 'hit' : '' },
        { k: 'Cảnh báo đoạn μ_edge', val: v.mu_edge.toFixed(2) + '×', note: 'An toàn h_safe = ' + v.h_safe_flood_zone.toFixed(2), cls: v.mu_edge > 1.0 ? 'crit' : '' },
        { k: 'Gió / Nhiệt cảm nhận', val: v.wind_kmh + ' km/h · ' + v.feels_like_c + '°C', note: (v.storm_triggered ? 'BÃO (≥45) ' : '') + (v.heat_triggered ? 'NẮNG NÓNG (≥37°C)' : (!v.storm_triggered ? 'Trong ngưỡng an toàn' : '')), cls: v.storm_triggered ? 'crit' : (v.heat_triggered ? 'hit' : '') },
        { k: 'Vùng trễ Hysteresis', val: v.previous_severity, note: v.hysteresis_mode, cls: v.previous_severity !== 'normal' ? 'hit' : '' },
      ];
      $('varsGrid').innerHTML = varCards.map((c) =>
        '<div class="var-box ' + c.cls + '"><div class="var-k">' + c.k + '</div><div class="var-v">' + c.val + '</div><div class="var-note">' + c.note + '</div></div>'
      ).join('');

      // Panel 3: Algorithm 1
      $('alg1Mode').textContent = a1.indoor_mode ? 'ƯU TIÊN TRONG NHÀ (w_wea tăng lên 0,28)' : 'BÌNH THƯỜNG (w_wea = 0,10)';
      const wLabels = [
        ['dist', 'Khoảng cách (w_dist)'],
        ['nov', 'Độ mới (w_nov)'],
        ['sim', 'Sở thích (w_sim)'],
        ['rat', 'Đánh giá Bayes (w_rat)'],
        ['sta', 'Trạng thái mở (w_sta)'],
        ['wea', 'Thời tiết (w_wea)'],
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
      $('travelFormula').innerHTML =
        '<strong>Ước tính chặng mẫu (TT2):</strong> ' + a2.sample_leg + ' (' + Math.round(a2.distance_road_m) + 'm = 1,32×d_hav)<br/>' +
        'Xe máy bình thường: <strong>' + a2.motorbike_normal_min + ' phút</strong> → Hiện tại (kèm γ_global/μ_edge/μ_rush): <strong>' + a2.motorbike_live_min + ' phút</strong> · Đi bộ: <strong>' + a2.walking_live_min + ' phút</strong>';

      const diff = a3.diff_summary || {};
      const inB = Math.round((diff.indoor_ratio_before || 0) * 100);
      const inA = Math.round((diff.indoor_ratio_after || 0) * 100);
      const sev = a3.severity || 'info';
      const trigHtml = (a3.triggers || []).length
        ? a3.triggers.map((t) => '• <strong>' + t.title + '</strong> — ' + t.detail).join('<br/>')
        : '• Không có biến cố vượt ngưỡng → <strong>Giữ nguyên lịch trình hiện tại</strong>.';
      $('decisionBanner').className = 'decision-banner ' + sev;
      $('decisionBanner').innerHTML =
        '<strong>Quyết định TT3 [' + sev.toUpperCase() + '] · Thông báo khách: ' + (a3.should_notify_user ? 'CÓ' : 'KHÔNG') + '</strong><br/>' +
        trigHtml + '<br/>' +
        '<span style="font-size:12px;">Diff: Giữ <b>' + (diff.kept_site_ids || []).length + '</b> · Bỏ <b>' + (diff.removed_site_ids || []).length + '</b> · Thêm <b>' + (diff.added_site_ids || []).length + '</b> · Tỷ lệ trong nhà: <b>' + inB + '% → ' + inA + '%</b></span>';

      $('branchesBox').innerHTML = (a3.branches || []).map((b) =>
        '<div class="branch ' + (b.active ? 'on' : '') + '"><div class="branch-icon">' + (b.active ? '✅' : '⬜') + '</div><div><div class="branch-title">' + b.name + '</div><div class="branch-rule">' + b.rule + '</div></div></div>'
      ).join('');

      $('altsBox').innerHTML = (a3.alternatives || []).length
        ? a3.alternatives.map((a) =>
            '<div class="alt-card"><strong>' + a.strategy_id + '</strong> — ' + a.label +
            '<div class="alt-meta">Số điểm: <b>' + a.total_sites + '</b> · Tổng di chuyển: <b>' + a.total_travel_min + ' phút</b> · Chi phí dự kiến: <b>' + Number(a.estimated_total_vnd || 0).toLocaleString('vi-VN') + 'đ</b></div></div>'
          ).join('')
        : '<div style="font-size:12.5px;color:#566b63;margin-top:6px;">Không cần sinh phương án thay thế (lịch hiện tại đã tối ưu).</div>';
    }

    async function refreshExplain() {
      const res = await fetch('/api/v1/demo/explain');
      renderExplain(await res.json());
    }

    async function applyPreset(key) {
      if (key === 'reset') {
        await fetch('/api/v1/demo/reset', { method: 'POST' });
        await refreshExplain();
        return;
      }
      await fetch('/api/v1/demo/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(PRESETS[key]),
      });
      await refreshExplain();
    }

    async function applyCustom() {
      const body = {
        active: true,
        label: 'Tùy chỉnh (' + $('inWeather').value + ', Δt=' + $('inOffset').value + 'p)',
        weather_condition: $('inWeather').value,
        precipitation_prob: Number($('inProb').value),
        wind_kmh: Number($('inWind').value),
        feels_like_c: Number($('inTemp').value),
        time_offset_minutes: Number($('inOffset').value),
        traffic_delay_factor: Number($('inTraffic').value),
        previous_severity: $('inPrevSev').value || 'normal',
        inject_q1_flood: $('inFlood').checked,
        inject_q1_jam: $('inJam').checked,
      };
      await fetch('/api/v1/demo/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      await refreshExplain();
    }

    refreshExplain().catch((e) => {
      $('statusText').textContent = 'Lỗi kết nối: ' + e;
    });
  </script>
</body>
</html>
"""


@page_router.get("/demo-control", response_class=HTMLResponse)
async def demo_control_page() -> HTMLResponse:
    return HTMLResponse(content=DEMO_CONTROL_HTML)
