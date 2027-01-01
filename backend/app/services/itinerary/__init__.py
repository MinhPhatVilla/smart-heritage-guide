"""Modular itinerary sub-package (travel, hard feasibility, Pareto filtering)."""

from app.services.itinerary.feasibility import (
    MAX_WAIT_BEFORE_OPEN_MINUTES,
    _is_restaurant_open_for_meal,
    _parse_restaurant_open_windows,
    compute_remaining_midtrip_budget,
    find_feasible_start_minute,
    is_point_inside_hazards,
)
from app.services.itinerary.pareto import filter_pareto_alternatives
from app.services.itinerary.travel import (
    ROAD_DETOUR_FACTOR,
    TRANSPORT_CONFIG,
    ItineraryTransportMode,
    _point_to_segment_distance_m,
    _rush_hour_multiplier,
    _segment_hazard_multiplier,
    estimate_travel,
)

__all__ = [
    "ItineraryTransportMode",
    "MAX_WAIT_BEFORE_OPEN_MINUTES",
    "ROAD_DETOUR_FACTOR",
    "TRANSPORT_CONFIG",
    "_is_restaurant_open_for_meal",
    "_parse_restaurant_open_windows",
    "_point_to_segment_distance_m",
    "_rush_hour_multiplier",
    "_segment_hazard_multiplier",
    "compute_remaining_midtrip_budget",
    "estimate_travel",
    "filter_pareto_alternatives",
    "find_feasible_start_minute",
    "is_point_inside_hazards",
]
