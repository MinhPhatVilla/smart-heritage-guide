"""Unit tests for the algorithmic upgrades across Pillars 1–3:
- Algorithm 1: Per-User Adaptive Weights, Real-Time Hazard Penalty, MMR Diversity Re-ranking
- Algorithm 2: Time-Dependent Rush-Hour Speed, Per-Edge Hazard Segment Delay, Multi-Slot Pool
- Algorithm 3: Schedule Drift (Early / Mild Overstay + Visit Compression / Heavy Overstay)
"""

from __future__ import annotations

from types import SimpleNamespace

from app.services.itinerary_planner import (
    estimate_travel,
    parse_hhmm,
    plan_multi_day_itinerary,
    replan_multi_day_itinerary,
)
from app.services.recommendation_service import (
    compute_adaptive_user_weights,
    mmr_rerank_sites,
    rank_heritage_sites,
)


def _mock_site(
    sid: str,
    name: str,
    lat: float,
    lng: float,
    category: str = "museum",
    rating: float = 4.7,
    district: str = "Quận 1",
    opening: str = "08:00 - 17:00",
):
    return SimpleNamespace(
        id=sid,
        city="TP. Hồ Chí Minh",
        district=district,
        lat=lat,
        lng=lng,
        category=category,
        venue_type="indoor" if category == "museum" else "outdoor",
        cover_image="",
        rating=rating,
        review_count=120,
        unesco_recognized=False,
        national_special_monument=(sid == "s1"),
        recommended_visit_minutes=60,
        ticket_price="40.000đ",
        translations={
            "vi": {
                "name": name,
                "openingHours": opening,
                "shortSummary": name,
                "highlights": [category],
            }
        },
    )


def test_adaptive_user_weights_convex_and_personalized():
    cold = compute_adaptive_user_weights(indoor_mode=False, visited_count=0)
    exp = compute_adaptive_user_weights(indoor_mode=False, visited_count=6)
    long_range = compute_adaptive_user_weights(
        indoor_mode=False, visited_count=2, avg_journey_distance_m=9000.0
    )

    assert abs(sum(cold.values()) - 1.0) <= 0.002
    assert abs(sum(exp.values()) - 1.0) <= 0.002
    assert abs(sum(long_range.values()) - 1.0) <= 0.002
    # Experienced explorer leans more on learned similarity
    assert exp["sim"] > cold["sim"]
    # Long-range traveler relaxes distance penalty in favor of rating/similarity
    assert long_range["dist"] < cold["dist"]
    assert long_range["rat"] > cold["rat"]


def test_recommendation_hazard_penalty_and_mmr_diversity():
    sites = [
        _mock_site("m1", "Bảo tàng A", 10.7770, 106.6950, category="museum", rating=4.8),
        _mock_site("m2", "Bảo tàng B", 10.7772, 106.6952, category="museum", rating=4.79),
        _mock_site("m3", "Bảo tàng C", 10.7774, 106.6954, category="museum", rating=4.78),
        _mock_site("t1", "Chùa Ngọc Hoàng", 10.7920, 106.6980, category="temple", rating=4.75, district="Quận 1"),
        _mock_site("f1", "Điểm bị ngập nặng", 10.7769, 106.6951, category="monument", rating=4.9),
    ]
    flood_hazard = [
        {
            "hazard_type": "flood",
            "severity": "high",
            "title": "Ngập sâu đường Nguyễn Hữu Cảnh",
            "center_lat": 10.7769,
            "center_lng": 106.6951,
            "radius_meters": 50,
            "active": True,
        }
    ]
    res = rank_heritage_sites(
        sites,
        [],
        lat=10.7770,
        lng=106.6950,
        max_results=4,
        current_hour=10.0,
        active_hazards=flood_hazard,
        use_mmr_diversity=True,
    )
    ids = [it.site_id for it in res.items]
    # Flooded site must be heavily penalized (not #1)
    assert ids[0] != "f1"
    # MMR promotes the temple ahead of the 3rd duplicate museum
    assert "t1" in ids[:3]

    # Verify mmr_rerank_sites keeps #1 strictly untouched
    reranked = mmr_rerank_sites(res.items, max_results=3, lambda_rel=0.78)
    assert reranked[0].site_id == res.items[0].site_id


def test_time_dependent_rush_hour_and_per_edge_hazard_delay():
    # Midday off-peak (14:00 = 840) vs evening rush hour (17:30 = 1050) for car
    offpeak_min, _ = estimate_travel(10.7769, 106.6953, 10.8050, 106.7200, "car", departure_minute=840)
    rush_min, _ = estimate_travel(10.7769, 106.6953, 10.8050, 106.7200, "car", departure_minute=1050)
    assert rush_min > offpeak_min

    # Per-edge hazard sitting right on the midpoint of the route segment
    mid_hazard = [
        {
            "hazard_type": "heavy_traffic",
            "severity": "high",
            "center_lat": 10.7910,
            "center_lng": 106.7076,
            "radius_meters": 500,
            "active": True,
        }
    ]
    hazard_min, _ = estimate_travel(
        10.7769, 106.6953, 10.8050, 106.7200, "car", departure_minute=840, active_hazards=mid_hazard
    )
    assert hazard_min > offpeak_min


def test_replan_schedule_drift_early_and_overstay():
    sites = [
        _mock_site("s1", "Dinh Độc Lập", 10.7770, 106.6953, category="museum"),
        _mock_site("s2", "Bảo tàng Chứng tích", 10.7795, 106.6921, category="museum"),
        _mock_site("s3", "Bưu điện Trung tâm", 10.7798, 106.6999, category="monument"),
        _mock_site("s4", "Chùa Bà Thiên Hậu", 10.7530, 106.6610, category="temple"),
    ]

    # 1. Early departure / ahead of schedule (-45 min)
    early_res = replan_multi_day_itinerary(
        sites,
        [],
        itinerary_id="test-early",
        zone_path="hcm.core",
        num_days=1,
        current_day_index=1,
        current_time="09:45",
        planned_current_time="10:30",
        current_lat=10.7770,
        current_lng=106.6953,
        transport_mode="motorbike",
        pace="balanced",
        completed_site_ids=["s1"],
        original_remaining_site_ids=["s2", "s3", "s4"],
    )
    early_types = {t["type"] for t in early_res["triggers"]}
    early_alts = {a["strategy_id"] for a in early_res["alternatives"]}
    assert "schedule_ahead" in early_types
    assert "spare_time_bonus_stops" in early_alts

    # 2. Mild overstay (+25 min) -> triggers visit_compression alternative
    mild_res = replan_multi_day_itinerary(
        sites,
        [],
        itinerary_id="test-mild",
        zone_path="hcm.core",
        num_days=1,
        current_day_index=1,
        current_time="10:25",
        planned_current_time="10:00",
        current_lat=10.7770,
        current_lng=106.6953,
        transport_mode="motorbike",
        pace="balanced",
        completed_site_ids=["s1"],
        original_remaining_site_ids=["s2", "s3", "s4"],
    )
    mild_types = {t["type"] for t in mild_res["triggers"]}
    alt_ids = {a["strategy_id"] for a in mild_res["alternatives"]}
    assert "schedule_overstay_mild" in mild_types
    assert "visit_compression" in alt_ids

    # 3. Heavy delay when Day 1 has NOT started (0 completed) -> shifts entire schedule to next day
    shift_res = replan_multi_day_itinerary(
        sites,
        [],
        itinerary_id="test-shift-all",
        zone_path="hcm.core",
        num_days=2,
        current_day_index=1,
        current_time="11:30",
        planned_current_time="08:00",
        current_lat=10.7770,
        current_lng=106.6953,
        transport_mode="motorbike",
        pace="balanced",
        completed_site_ids=[],
        original_remaining_site_ids=["s1", "s2", "s3", "s4"],
    )
    shift_types = {t["type"] for t in shift_res["triggers"]}
    shift_alts = {a["strategy_id"] for a in shift_res["alternatives"]}
    assert "schedule_overstay_heavy" in shift_types
    assert "shift_schedule_next_day" in shift_alts
    assert "next_day_spillover" not in shift_alts


def test_strict_opening_hours_and_zero_overlap_with_meals():
    sites = [
        _mock_site("morning-only", "Di tích chỉ mở buổi sáng", 10.7770, 106.6953, category="museum", opening="08:00 - 11:00"),
        _mock_site("split-hours", "Dinh mở 2 ca", 10.7785, 106.6970, category="monument", opening="08:00 - 11:30, 13:00 - 16:30"),
        _mock_site("afternoon-ok", "Bảo tàng cả ngày", 10.7798, 106.6999, category="museum", opening="08:00 - 17:00"),
    ]
    restaurants = [
        SimpleNamespace(
            id="r-bf",
            site_id="morning-only",
            name="Phở Sáng",
            cuisine="Phở",
            rating=4.7,
            price_range="60.000đ - 80.000đ",
            lat=10.7771,
            lng=106.6954,
            meal_slots=["breakfast"],
            image_url="",
        ),
        SimpleNamespace(
            id="r-lu",
            site_id="split-hours",
            name="Cơm Trưa",
            cuisine="Cơm tấm",
            rating=4.8,
            price_range="70.000đ - 95.000đ",
            lat=10.7786,
            lng=106.6971,
            meal_slots=["lunch"],
            image_url="",
        ),
    ]
    plan = plan_multi_day_itinerary(
        sites,
        restaurants,
        num_days=1,
        zone_path="hcm.core",
        start_lat=10.7770,
        start_lng=106.6953,
        transport_mode="walking",
        pace="balanced",
        day_start_time="08:00",
        day_end_time="17:30",
        include_meals=True,
    )
    tl = plan["days"][0]["timeline"]
    assert len(tl) >= 2

    # 1. Strict non-overlapping chronology: arrival[k] >= departure[k-1]
    for prev_it, cur_it in zip(tl, tl[1:]):
        assert parse_hhmm(cur_it["arrival_time"], 0) >= parse_hhmm(prev_it["departure_time"], 0)

    # 2. Strict opening-window compliance for every scheduled heritage site
    for it in tl:
        if it["item_type"] != "site":
            continue
        arr = parse_hhmm(it["arrival_time"], 0)
        dep = parse_hhmm(it["departure_time"], 0)
        if it["site_id"] == "morning-only":
            assert 480 <= arr < dep <= 660
        elif it["site_id"] == "split-hours":
            assert (480 <= arr < dep <= 690) or (780 <= arr < dep <= 990)
        elif it["site_id"] == "afternoon-ok":
            assert 480 <= arr < dep <= 1020


def test_restaurant_open_hours_hard_feasibility():
    from app.services.itinerary_planner import _is_restaurant_open_for_meal

    assert _is_restaurant_open_for_meal("06:30 – 13:30", 690, 55) is True   # 11:30 - 12:25 fits
    assert _is_restaurant_open_for_meal("06:30 – 13:30", 785, 55) is False  # 13:05 - 14:00 exceeds 13:30
    assert _is_restaurant_open_for_meal("18:00 - 02:00", 1320, 60) is True  # overnight 22:00 - 23:00 fits
    assert _is_restaurant_open_for_meal("07:00-11:00, 16:00-21:00", 720, 55) is False  # closed at noon
    assert _is_restaurant_open_for_meal("07:00-11:00, 16:00-21:00", 1080, 60) is True  # 18:00 - 19:00 fits


def test_remaining_midtrip_budget_subtracts_completed_stops():
    from app.services.itinerary_planner import _compute_remaining_midtrip_budget

    sites = [
        _mock_site("s-paid-1", "Bảo tàng A", 10.777, 106.695, category="museum"),
        _mock_site("s-paid-2", "Dinh B", 10.779, 106.697, category="monument"),
    ]
    sites[0].ticket_price = "65.000đ"
    sites[1].ticket_price = "40.000đ"

    rem_none = _compute_remaining_midtrip_budget(500_000, sites, set(), 540, True, 1)
    assert rem_none == 500_000

    rem_after = _compute_remaining_midtrip_budget(500_000, sites, {"s-paid-1"}, 840, True, 1)
    assert rem_after is not None
    assert rem_after < 500_000 - 65_000  # ticket + passed breakfast & lunch subtracted


def test_replan_walking_in_rain_proposes_car_upgrade_and_pareto_prunes_dominated():
    from app.services.itinerary_planner import _filter_pareto_alternatives

    sites = [
        _mock_site("s-1", "Bảo tàng A", 10.777, 106.695, category="museum"),
        _mock_site("s-2", "Bảo tàng B", 10.785, 106.705, category="museum"),
        _mock_site("s-3", "Chùa C", 10.768, 106.688, category="temple"),
        _mock_site("s-4", "Dinh D", 10.773, 106.698, category="monument"),
    ]
    replan = replan_multi_day_itinerary(
        sites,
        [],
        itinerary_id="walk-rain-car",
        zone_path="hcm.core",
        num_days=1,
        current_day_index=1,
        current_time="10:30",
        planned_current_time="10:00",
        current_lat=10.777,
        current_lng=106.695,
        transport_mode="walking",
        pace="balanced",
        day_start_time="08:00",
        day_end_time="18:00",
        budget_vnd=400_000,
        include_meals=False,
        completed_site_ids=["s-1"],
        planned_weather_by_day=["clear"],
        live_weather_by_day=["rain"],
        precipitation_prob=85,
        original_remaining_site_ids=["s-2", "s-3", "s-4"],
    )
    strat_ids = [a["strategy_id"] for a in replan["alternatives"]]
    assert "upgrade_transport_to_car" in strat_ids

    # Pareto dominance unit check
    rec = {
        "summary": {"total_sites": 3, "estimated_total_vnd": 100_000},
        "days": [{"total_travel_minutes": 25, "timeline": [{"item_type": "site", "site_id": "s-2"}]}],
    }
    dominated_alt = {
        "strategy_id": "visit_compression",
        "label": "Dominated",
        "plan": {
            "summary": {"total_sites": 2, "estimated_total_vnd": 120_000},
            "days": [{"total_travel_minutes": 35, "timeline": [{"item_type": "site", "site_id": "s-3"}]}],
        },
    }
    distinct_alt = {
        "strategy_id": "upgrade_transport_to_car",
        "label": "Car",
        "plan": {
            "summary": {"total_sites": 3, "estimated_total_vnd": 100_000},
            "days": [{"total_travel_minutes": 12, "timeline": [{"item_type": "site", "site_id": "s-2"}]}],
        },
    }
    filtered = _filter_pareto_alternatives(rec, [dominated_alt, distinct_alt])
    assert [a["strategy_id"] for a in filtered] == ["upgrade_transport_to_car"]

    # Extreme heat (>= 37°C) on a walking trip MUST also propose air-conditioned car upgrade!
    heat_replan = replan_multi_day_itinerary(
        sites,
        [],
        itinerary_id="walk-extreme-heat",
        zone_path="hcm.core",
        num_days=1,
        current_day_index=1,
        current_time="10:00",
        planned_current_time="10:00",
        current_lat=10.777,
        current_lng=106.695,
        transport_mode="walking",
        pace="balanced",
        day_start_time="08:00",
        day_end_time="18:00",
        include_meals=False,
        completed_site_ids=["s-1"],
        planned_weather_by_day=["clear"],
        live_weather_by_day=["extreme_heat"],
        feels_like_c=39.0,
        original_remaining_site_ids=["s-2", "s-3", "s-4"],
    )
    heat_strats = [a["strategy_id"] for a in heat_replan["alternatives"]]
    assert "upgrade_transport_to_car" in heat_strats
