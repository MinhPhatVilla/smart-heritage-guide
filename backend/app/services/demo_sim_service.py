"""In-memory Demo Simulation state & active-itinerary sync for live dual-screen defense.

When `active` is False (default), ZERO overrides are applied and the system
behaves 100% identically to production. When controlled from the laptop panel
(`GET /demo-control`), weather, simulated phone clock (`simulated_time_hhmm`),
time drift, traffic delay, hysteresis state, and Quận 1 flood/traffic hazard
zones override live inputs. The phone also silently publishes its active
itinerary snapshot so the laptop inspector and the phone always compute on the
EXACT same itinerary (whether newly created or loaded from saved itineraries).
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

DemoWeatherKind = Literal["clear", "cloudy", "rain", "storm", "extreme_heat"]
DemoSeverityKind = Literal["normal", "warning", "critical"]


class DemoSimState(BaseModel):
    active: bool = False
    version: int = 0
    label: str = "Thực tế (không mô phỏng)"
    weather_condition: Optional[DemoWeatherKind] = None
    precipitation_prob: Optional[int] = Field(default=None, ge=0, le=100)
    wind_kmh: Optional[float] = Field(default=None, ge=0.0, le=150.0)
    feels_like_c: Optional[float] = Field(default=None, ge=15.0, le=50.0)
    time_offset_minutes: int = Field(default=0, ge=-120, le=180)
    simulated_time_hhmm: Optional[str] = None  # Explicit simulated clock on phone, e.g. "11:15"
    simulate_completed_count: Optional[int] = Field(default=None, ge=0, le=10)
    traffic_delay_factor: float = Field(default=1.0, ge=1.0, le=3.0)
    previous_severity: Optional[DemoSeverityKind] = None
    inject_q1_flood: bool = False
    inject_q1_jam: bool = False
    selected_itinerary_id: Optional[str] = None
    target_itinerary_id: Optional[str] = None
    completion_site_id: Optional[str] = None
    swap_out_site_id: Optional[str] = None
    swap_in_site_id: Optional[str] = None
    updated_at: str = ""


class DemoSimUpdateRequest(BaseModel):
    base_token: Optional[str] = None
    active: bool = True
    label: str = "Kịch bản mô phỏng"
    weather_condition: Optional[DemoWeatherKind] = None
    precipitation_prob: Optional[int] = Field(default=None, ge=0, le=100)
    wind_kmh: Optional[float] = Field(default=None, ge=0.0, le=150.0)
    feels_like_c: Optional[float] = Field(default=None, ge=15.0, le=50.0)
    time_offset_minutes: int = Field(default=0, ge=-120, le=180)
    simulated_time_hhmm: Optional[str] = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    simulate_completed_count: Optional[int] = Field(default=None, ge=0, le=10)
    traffic_delay_factor: float = Field(default=1.0, ge=1.0, le=3.0)
    previous_severity: Optional[DemoSeverityKind] = None
    inject_q1_flood: bool = False
    inject_q1_jam: bool = False
    selected_itinerary_id: Optional[str] = None
    target_itinerary_id: Optional[str] = None
    completion_site_id: Optional[str] = None
    swap_out_site_id: Optional[str] = None
    swap_in_site_id: Optional[str] = None


class ActiveItinerarySnapshot(BaseModel):
    """Lightweight mirror of the itinerary currently open on the user's phone."""

    itinerary_id: str
    title: str = "Lịch trình trên điện thoại"
    zone_path: str = "hcm.core"
    num_days: int = 1
    current_day_index: int = 1
    transport_mode: str = "motorbike"
    pace: str = "balanced"
    day_start_time: str = "08:30"
    day_end_time: str = "17:30"
    budget_vnd: Optional[int] = None
    include_meals: bool = True
    completed_site_ids: list[str] = Field(default_factory=list)
    locked_site_ids: list[str] = Field(default_factory=list)
    dropped_site_ids: list[str] = Field(default_factory=list)
    planned_weather_by_day: list[str] = Field(default_factory=list)
    remaining_site_ids: list[str] = Field(default_factory=list)
    planned_anchor_time: str = "08:30"
    current_lat: float = 10.7725
    current_lng: float = 106.6980
    days: list[dict[str, Any]] = Field(default_factory=list)
    stops_preview: list[dict[str, Any]] = Field(default_factory=list)
    synced_at: str = ""


_state = DemoSimState(updated_at=datetime.now(timezone.utc).isoformat())
_phone_snapshot: Optional[ActiveItinerarySnapshot] = None


def get_demo_state() -> DemoSimState:
    return _state


def update_demo_state(req: DemoSimUpdateRequest) -> DemoSimState:
    global _state
    clean_hhmm = (req.simulated_time_hhmm or "").strip() or None
    _state = DemoSimState(
        active=req.active,
        version=_state.version + 1,
        label=req.label,
        weather_condition=req.weather_condition,
        precipitation_prob=req.precipitation_prob,
        wind_kmh=req.wind_kmh,
        feels_like_c=req.feels_like_c,
        time_offset_minutes=req.time_offset_minutes,
        simulated_time_hhmm=clean_hhmm,
        simulate_completed_count=req.simulate_completed_count,
        traffic_delay_factor=req.traffic_delay_factor,
        previous_severity=req.previous_severity,
        inject_q1_flood=req.inject_q1_flood,
        inject_q1_jam=req.inject_q1_jam,
        selected_itinerary_id=req.selected_itinerary_id,
        target_itinerary_id=req.target_itinerary_id,
        completion_site_id=req.completion_site_id,
        swap_out_site_id=(req.swap_out_site_id or "").strip() or None,
        swap_in_site_id=(req.swap_in_site_id or "").strip() or None,
        updated_at=datetime.now(timezone.utc).isoformat(),
    )
    return _state


def notify_demo_applied(clock: str) -> DemoSimState:
    global _state
    _state = _state.model_copy(update={
        "version": _state.version + 1, "updated_at": datetime.now(timezone.utc).isoformat(),
        "completion_site_id": None, "simulate_completed_count": None,
        "swap_out_site_id": None, "swap_in_site_id": None,
        "time_offset_minutes": 0, "simulated_time_hhmm": clock,
    })
    return _state


def reset_demo_state() -> DemoSimState:
    global _state
    _state = DemoSimState(
        active=False,
        version=_state.version + 1,
        label="Thực tế (không mô phỏng)",
        selected_itinerary_id=_state.selected_itinerary_id,
        updated_at=datetime.now(timezone.utc).isoformat(),
    )
    return _state


def set_phone_itinerary_snapshot(snap: ActiveItinerarySnapshot) -> ActiveItinerarySnapshot:
    global _phone_snapshot
    snap.synced_at = datetime.now(timezone.utc).isoformat()
    _phone_snapshot = snap
    return _phone_snapshot


def get_phone_itinerary_snapshot() -> Optional[ActiveItinerarySnapshot]:
    return _phone_snapshot


def _circle_polygon(center_lat: float, center_lng: float, radius_m: float, steps: int = 20) -> list[list[float]]:
    km = radius_m / 1000.0
    dx = km / (111.320 * math.cos(math.radians(center_lat)))
    dy = km / 110.574
    pts: list[list[float]] = []
    for i in range(steps + 1):
        theta = (2.0 * math.pi * i) / steps
        pts.append([round(center_lat + dy * math.sin(theta), 6), round(center_lng + dx * math.cos(theta), 6)])
    return pts


def get_demo_injected_hazards() -> list[dict[str, Any]]:
    """Return synthetic District 1 flood/traffic hazard zones when active in demo mode."""
    st = _state
    if not st.active:
        return []
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=2)
    items: list[dict[str, Any]] = []
    if st.inject_q1_flood:
        lat, lng, rad = 10.7774, 106.6968, 380
        items.append(
            {
                "id": "demo-hazard-flood-q1",
                "hazard_type": "flood",
                "severity": "high",
                "title": "Ngập nặng khu vực Lê Duẩn – Dinh Độc Lập (Mô phỏng Demo)",
                "description": "Điểm ngập sâu kích hoạt hệ số an toàn h_safe = 0,25 và hệ số trễ đoạn μ_edge = 1,85.",
                "zone_path": "hcm.core",
                "center_lat": lat,
                "center_lng": lng,
                "radius_meters": rad,
                "polygon_coords": _circle_polygon(lat, lng, rad),
                "source": "admin",
                "report_count": 1,
                "verified": True,
                "created_at": now.isoformat(),
                "expires_at": expires.isoformat(),
                "active": True,
            }
        )
    if st.inject_q1_jam:
        lat, lng, rad = 10.7745, 106.6995, 420
        items.append(
            {
                "id": "demo-hazard-jam-q1",
                "hazard_type": "heavy_traffic",
                "severity": "high",
                "title": "Ùn tắc nghiêm trọng trục Chợ Bến Thành – Q.1 (Mô phỏng Demo)",
                "description": "Ùn tắc nặng kích hoạt hệ số trễ đoạn μ_edge = 1,65.",
                "zone_path": "hcm.core",
                "center_lat": lat,
                "center_lng": lng,
                "radius_meters": rad,
                "polygon_coords": _circle_polygon(lat, lng, rad),
                "source": "admin",
                "report_count": 1,
                "verified": True,
                "created_at": now.isoformat(),
                "expires_at": expires.isoformat(),
                "active": True,
            }
        )
    return items


def build_demo_weather_context() -> Optional[dict[str, Any]]:
    """Build WeatherContextDTO-compatible dict when demo weather override is active."""
    st = _state
    if not st.active or not st.weather_condition:
        return None
    cond = st.weather_condition
    if cond == "storm":
        return {
            "temperature_c": 26.0,
            "apparent_temperature_c": st.feels_like_c or 28.0,
            "humidity_percent": 92,
            "rain_probability_percent": st.precipitation_prob if st.precipitation_prob is not None else 95,
            "next_3h_rain_max_percent": st.precipitation_prob if st.precipitation_prob is not None else 95,
            "condition_kind": "storm",
            "condition_label": "Bão mạnh (Mô phỏng)",
            "indoor_preferred": True,
            "uv_index": 1.0,
            "wind_speed_kmh": st.wind_kmh if st.wind_kmh is not None else 52.0,
            "precipitation_mm": 24.0,
            "severity": "severe_storm",
        }
    if cond == "rain":
        prob = st.precipitation_prob if st.precipitation_prob is not None else 85
        indoor = prob >= 60
        return {
            "temperature_c": 27.0,
            "apparent_temperature_c": st.feels_like_c or 29.0,
            "humidity_percent": 88,
            "rain_probability_percent": prob,
            "next_3h_rain_max_percent": prob,
            "condition_kind": "rain",
            "condition_label": f"Mưa {prob}% (Mô phỏng)",
            "indoor_preferred": indoor,
            "uv_index": 2.0,
            "wind_speed_kmh": st.wind_kmh if st.wind_kmh is not None else 22.0,
            "precipitation_mm": 12.0 if prob >= 70 else 4.0,
            "severity": "rain_caution" if indoor else "normal",
        }
    if cond == "extreme_heat":
        feels = st.feels_like_c if st.feels_like_c is not None else 39.0
        return {
            "temperature_c": 36.5,
            "apparent_temperature_c": feels,
            "humidity_percent": 58,
            "rain_probability_percent": st.precipitation_prob if st.precipitation_prob is not None else 10,
            "next_3h_rain_max_percent": 10,
            "condition_kind": "clear",
            "condition_label": f"Nắng nóng {feels:.0f}°C (Mô phỏng)",
            "indoor_preferred": False,
            "uv_index": 10.0,
            "wind_speed_kmh": st.wind_kmh if st.wind_kmh is not None else 10.0,
            "precipitation_mm": 0.0,
            "severity": "normal",
        }
    return {
        "temperature_c": 30.5,
        "apparent_temperature_c": st.feels_like_c or 32.0,
        "humidity_percent": 65,
        "rain_probability_percent": st.precipitation_prob if st.precipitation_prob is not None else 10,
        "next_3h_rain_max_percent": 10,
        "condition_kind": cond,
        "condition_label": "Trời quang (Mô phỏng)" if cond == "clear" else "Nhiều mây (Mô phỏng)",
        "indoor_preferred": False,
        "uv_index": 5.0,
        "wind_speed_kmh": st.wind_kmh if st.wind_kmh is not None else 12.0,
        "precipitation_mm": 0.0,
        "severity": "normal",
    }
