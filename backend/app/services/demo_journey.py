"""In-memory demo revisions. Never persist simulated visits as verified check-ins."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app.services.demo_sim_service import ActiveItinerarySnapshot, DemoSimState, DemoSimUpdateRequest
from app.services.itinerary_planner import format_hhmm, parse_hhmm

Row = dict[str, Any]


def normalize_days(days: list[Row]) -> list[Row]:
    """Saved Expo plans use camelCase. Planner output uses snake_case."""
    def normalize(row: Row) -> Row:
        return {''.join('_' + c.lower() if c.isupper() else c for c in k): v
                for k, v in row.items() if k != "timeline"}

    return [{"day_index": index, **normalize(day),
             "timeline": [normalize(item) for item in day.get("timeline") or []]}
            for index, day in enumerate(days, 1)]


def rows(days: list[Row], done: list[str]) -> list[Row]:
    return [
        {"day": day["day_index"], "shift": day.get("demo_shift", 0),
         "site_id": item.get("site_id"), "restaurant_id": item.get("restaurant_id"),
         "title": item.get("title"), "arrival": item.get("arrival_time"), "departure": item.get("departure_time"),
         "travel": item.get("travel_from_prev_minutes", 0), "duration": item.get("duration_minutes") or
         max(0, parse_hhmm(item.get("departure_time"), 0) - parse_hhmm(item.get("arrival_time"), 0)),
         "completed": item.get("site_id") in done}
        for day in days for item in day["timeline"]
    ]


@dataclass
class Journey:
    original: ActiveItinerarySnapshot
    current: ActiveItinerarySnapshot
    token: str = field(default_factory=lambda: uuid4().hex)
    history: list[Row] = field(default_factory=list)
    plan: Row | None = None
    pending: Row | None = None
    applied_version: int = -1
    trace: Row | None = None

    def view(self, version: int) -> Row:
        pending = self.pending if self.pending and self.pending["version"] == version else None
        return {
            "id": self.current.itinerary_id, "token": self.token, "version": version,
            "day": self.current.current_day_index,
            "before": rows(self.current.days, self.current.completed_site_ids),
            "original": rows(self.original.days, self.original.completed_site_ids),
            "completed": self.current.completed_site_ids,
            "applied": self.applied_version == version,
            "history": self.history,
            "options": [
                {"id": key, "label": choice["label"], "mode": choice["plan"]["transport_mode"],
                 "timeline": rows(choice["plan"]["days"], pending["completed"])}
                for key, choice in (pending["options"].items() if pending else [])
            ],
        }

    def mobile(self, version: int) -> Row:
        view = self.view(version)
        view["history"] = [{key: h[key] for key in ("id", "at", "actor", "strategy")} for h in self.history]
        return {**view, "plan": self.plan, "title": self.current.title,
                "variables": self.trace["variables"] if self.trace else {},
                "triggers": self.trace["algorithm_3"]["triggers"] if self.trace else [],
                "label": self.trace["state"]["label"] if self.trace else ""}


journeys: dict[str, Journey] = {}


def register(snapshot: ActiveItinerarySnapshot) -> Journey:
    snap = snapshot.model_copy(deep=True)
    if not snap.days:
        snap.days = [
            {"day_index": day, "timeline": [
                {"item_type": "site", "site_id": s.get("site_id"), "title": s.get("title"),
                 "arrival_time": s.get("arrival"), "departure_time": s.get("departure")}
                for s in snap.stops_preview if s.get("day", 1) == day
            ]}
            for day in range(1, snap.num_days + 1)
        ]
    # Completed stops in saved trips may not be a prefix (e.g. a historical check-in).
    # Keep the last known departure as the clock anchor, not the first arrival.
    done_today = [s for s in snap.stops_preview if s.get("day") == snap.current_day_index
                  and s.get("site_id") in snap.completed_site_ids and s.get("departure")]
    if done_today:
        snap.planned_anchor_time = done_today[-1]["departure"]
    existing = journeys.get(snap.itinerary_id)
    if existing and existing.plan is not None:
        return existing
    if existing and (existing.current.days == snap.days
                     and existing.current.current_day_index == snap.current_day_index
                     and existing.current.completed_site_ids == snap.completed_site_ids
                     and existing.current.locked_site_ids == snap.locked_site_ids
                     and existing.current.dropped_site_ids == snap.dropped_site_ids):
        return existing
    journey = Journey(snap, snap)
    journeys[snap.itinerary_id] = journey
    return journey


def checked(trip_id: str, token: str | None) -> Journey:
    journey = journeys.get(trip_id)
    if not journey or journey.token != token:
        raise HTTPException(409, "Lịch đã thay đổi. Hãy làm mới và chọn lại điểm.")
    return journey


def progress(snap: ActiveItinerarySnapshot, state: DemoSimState | DemoSimUpdateRequest) -> ActiveItinerarySnapshot:
    """Freeze the visited prefix and evaluate drift against the planned departure."""
    working = snap.model_copy(deep=True)
    if state.completion_site_id:
        selected_stop = next((s for s in snap.stops_preview if s.get("site_id") == state.completion_site_id), None)
        if selected_stop and selected_stop["day"] >= snap.current_day_index:
            working.current_day_index = selected_stop["day"]
    stops = [s for s in snap.stops_preview if s.get("day") == working.current_day_index and s.get("site_id")]
    completed = set(snap.completed_site_ids)
    count = state.simulate_completed_count
    selected = state.completion_site_id
    if selected:
        index = next((i for i, s in enumerate(stops) if s["site_id"] == selected), None)
        if index is None or selected in completed:
            raise HTTPException(409, "Điểm này đã hoàn thành hoặc không thuộc ngày đang xem.")
        count = index + 1
    if count is None or count == 0 or not stops:
        if state.swap_out_site_id:
            if state.swap_out_site_id in working.completed_site_ids:
                raise HTTPException(409, "Không thể đổi điểm đã hoàn thành.")
            if state.swap_out_site_id not in working.dropped_site_ids:
                working.dropped_site_ids.append(state.swap_out_site_id)
            working.locked_site_ids = [sid for sid in working.locked_site_ids if sid != state.swap_out_site_id]
            working.remaining_site_ids = [sid for sid in working.remaining_site_ids if sid != state.swap_out_site_id]
        if state.swap_in_site_id:
            working.dropped_site_ids = [sid for sid in working.dropped_site_ids if sid != state.swap_in_site_id]
        return working
    stop = stops[min(count, len(stops)) - 1]
    if stop["site_id"] in completed:
        return working
    planned = parse_hhmm(stop.get("departure") or "", -1)
    if planned < 0:
        raise HTTPException(422, "Điểm đã chọn chưa có giờ rời đi.")
    actual = (parse_hhmm(state.simulated_time_hhmm, -1) if state.simulated_time_hhmm
              else planned + state.time_offset_minutes)
    if not parse_hhmm(stop.get("arrival") or "", 0) < actual < 1440:
        raise HTTPException(422, "Giờ hoàn thành phải sau giờ đến và trong cùng ngày.")
    if any(parse_hhmm(s.get("departure") or "", 0) > actual for s in stops if s["site_id"] in completed):
        raise HTTPException(422, "Giờ hoàn thành không thể trước điểm đã đi gần nhất.")
    working.planned_anchor_time = stop["departure"]
    previous = [s["site_id"] for s in snap.stops_preview if s.get("day", 1) < working.current_day_index]
    working.completed_site_ids = list(dict.fromkeys([*snap.completed_site_ids, *previous, *[s["site_id"] for s in stops[:count]]]))
    working.remaining_site_ids = [sid for sid in snap.remaining_site_ids if sid not in working.completed_site_ids]
    for day in working.days:
        if day["day_index"] != working.current_day_index:
            continue
        for item in day["timeline"]:
            if item.get("site_id") == stop["site_id"]:
                item["departure_time"] = format_hhmm(actual)
                item["duration_minutes"] = actual - parse_hhmm(item["arrival_time"], actual)
                working.current_lat = item.get("lat") or snap.current_lat
                working.current_lng = item.get("lng") or snap.current_lng
    working.stops_preview = [r for r in rows(working.days, working.completed_site_ids) if r["site_id"]]
    if state.swap_out_site_id:
        if state.swap_out_site_id in working.completed_site_ids:
            raise HTTPException(409, "Không thể đổi điểm đã hoàn thành.")
        if state.swap_out_site_id not in working.dropped_site_ids:
            working.dropped_site_ids.append(state.swap_out_site_id)
        working.locked_site_ids = [sid for sid in working.locked_site_ids if sid != state.swap_out_site_id]
        working.remaining_site_ids = [sid for sid in working.remaining_site_ids if sid != state.swap_out_site_id]
    if state.swap_in_site_id:
        working.dropped_site_ids = [sid for sid in working.dropped_site_ids if sid != state.swap_in_site_id]
    return working


def combined_plan(snap: ActiveItinerarySnapshot, subplan: Row, strategy: str) -> Row:
    plan = deepcopy(subplan)
    day_idx = snap.current_day_index
    shift = max((d.get("demo_shift", 0) for d in snap.days), default=0)
    if strategy == "shift_schedule_next_day":
        shift += 1
    for day in plan["days"]:
        day["demo_shift"] = shift
    past = [deepcopy(d) for d in snap.days if d["day_index"] < day_idx]
    today = next((d["timeline"] for d in snap.days if d["day_index"] == day_idx), [])
    done = set(snap.completed_site_ids)
    last = max((i for i, item in enumerate(today) if item.get("site_id") in done), default=-1)
    frozen = [deepcopy(x) for x in today[:last + 1] if x.get("site_id") in done or x.get("item_type") == "meal"]
    if plan["days"]:
        plan["days"][0]["timeline"] = frozen + plan["days"][0]["timeline"]
    plan.update(itinerary_id=snap.itinerary_id, days=past + plan["days"], num_days=snap.num_days)
    for day in plan["days"]:
        items = day["timeline"]
        for i, item in enumerate(items, 1):
            item["order"] = i
        day["total_travel_minutes"] = sum(x.get("travel_from_prev_minutes") or 0 for x in items)
        day["total_visit_minutes"] = sum(x.get("duration_minutes") or 0 for x in items)
        day["total_distance_km"] = round(sum(x.get("travel_from_prev_meters") or 0 for x in items) / 1000, 2)
    all_items = [x for d in plan["days"] for x in d["timeline"]]
    summary = plan["summary"]
    for kind, total, price in [("site", "total_sites", "estimated_ticket_vnd"), ("meal", "total_meals", "estimated_food_vnd")]:
        items = [x for x in all_items if x.get("item_type") == kind]
        summary[total] = len(items)
        summary[price] = sum(x.get("estimated_cost_vnd") or 0 for x in items)
    summary["estimated_total_vnd"] = summary["estimated_ticket_vnd"] + summary["estimated_food_vnd"]
    summary["total_distance_km"] = round(sum(d["total_distance_km"] for d in plan["days"]), 2)
    return plan


def offer(journey: Journey, snap: ActiveItinerarySnapshot, state: DemoSimState, result: Row, variables: Row) -> None:
    if journey.applied_version == state.version or (journey.pending and journey.pending["version"] == state.version):
        return
    options = [{"strategy_id": "recommended", "label": "Lịch đề xuất", "plan": result["recommended_plan"]},
               *result["alternatives"]]
    journey.pending = {
        "version": state.version, "completed": snap.completed_site_ids, "snapshot": snap,
        "variables": variables, "triggers": result["triggers"],
        "options": {o["strategy_id"]: {"label": o["label"], "plan": combined_plan(snap, o["plan"], o["strategy_id"])}
                    for o in options},
    }


class CompletionRequest(BaseModel):
    itinerary_id: str
    site_id: str
    time: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    token: str | None = None
    version: int | None = None


class SwapRequest(BaseModel):
    itinerary_id: str
    drop_site_id: str | None = None
    add_site_id: str | None = None
    add_site_name: str | None = None
    drop_site_name: str | None = None
    token: str | None = None
    version: int | None = None


class ApplyRequest(BaseModel):
    itinerary_id: str
    token: str
    version: int
    strategy_id: str
    actor: Literal["panel", "phone"] = "panel"


def commit(req: ApplyRequest, state: DemoSimState) -> Journey:
    journey = checked(req.itinerary_id, req.token)
    pending = journey.pending
    if (not state.active or state.target_itinerary_id != req.itinerary_id or not pending
            or state.version != req.version or pending["version"] != req.version):
        raise HTTPException(409, "Đề xuất đã hết hiệu lực. Hãy tính lại trên lịch hiện tại.")
    choice = pending["options"].get(req.strategy_id)
    if not choice:
        raise HTTPException(422, "Không tìm thấy phương án.")
    plan = choice["plan"]
    snap = pending["snapshot"].model_copy(deep=True)
    snap.days = plan["days"]
    snap.transport_mode = plan["transport_mode"]
    snap.planned_weather_by_day = [d.get("weather_condition") or "clear" for d in snap.days]
    after = rows(snap.days, snap.completed_site_ids)
    snap.stops_preview = [r for r in after if r["site_id"]]
    snap.remaining_site_ids = [r["site_id"] for r in snap.stops_preview
                               if not r["completed"] and r["day"] >= snap.current_day_index]
    today = [r for r in snap.stops_preview if r["day"] == snap.current_day_index]
    done = [r for r in today if r["completed"]]
    snap.planned_anchor_time = (done[-1]["departure"] if done else
                                today[0]["arrival"] if today else snap.day_start_time)
    if not after and rows(journey.current.days, journey.current.completed_site_ids):
        raise HTTPException(422, "Không có điểm dừng khả thi. Hãy chọn phương án khác.")
    journey.history.append({
        "id": journey.token, "at": datetime.now(timezone.utc).isoformat(),
        "actor": req.actor, "strategy": choice["label"], "strategy_id": req.strategy_id,
        "inputs": state.model_dump(), "variables": pending["variables"], "triggers": pending["triggers"],
        "before": rows(journey.current.days, journey.current.completed_site_ids), "after": after,
        "mode_before": journey.current.transport_mode, "mode_after": snap.transport_mode,
    })
    journey.plan = plan
    journey.current = snap
    journey.pending = None
    journey.token = uuid4().hex
    journey.applied_version = state.version + 1
    return journey
