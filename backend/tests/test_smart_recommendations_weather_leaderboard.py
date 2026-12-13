"""Unit tests for 6-factor explainable scoring S(i), weather-aware tour planning, and 4-criteria leaderboard."""

from __future__ import annotations

from types import SimpleNamespace

from app.routers.leaderboard import _compute_heritage_score, _compute_tier_title
from app.schemas.dto import TourPlanRequest, WeatherContextDTO
from app.services.recommendation_service import (
    build_walking_tour,
    classify_site_venue_type,
    rank_heritage_sites,
)


def _make_site(
    site_id: str,
    name_vi: str,
    category: str,
    lat: float,
    lng: float,
    *,
    era: str = "Thế kỷ XIX",
    highlights: list[str] | None = None,
    rating: float = 4.7,
    review_count: int = 300,
):
    return SimpleNamespace(
        id=site_id,
        city="Quận 1 · TP.HCM",
        district="Quận 1",
        category=category,
        lat=lat,
        lng=lng,
        cover_image="https://example.com/site.jpg",
        rating=rating,
        review_count=review_count,
        recommended_visit_minutes=45,
        unesco_recognized=False,
        national_special_monument=False,
        translations={
            "vi": {
                "name": name_vi,
                "shortSummary": "Mô tả",
                "historicalEra": era,
                "openingHours": "07:30 - 17:30",
                "architecturalHighlights": highlights or ["Kiến trúc Pháp"],
                "audioScript": [],
            },
            "en": {
                "name": name_vi,
                "shortSummary": "Desc",
                "historicalEra": era,
                "openingHours": "07:30 - 17:30",
                "architecturalHighlights": highlights or ["French colonial"],
                "audioScript": [],
            },
        },
    )


def test_classify_site_venue_type():
    museum = _make_site("m1", "Bảo tàng Mỹ thuật TP.HCM", "museum", 10.77, 106.70)
    park = _make_site("o1", "Công viên Bến Bạch Đằng", "monument", 10.77, 106.70)
    temple = _make_site("t1", "Chùa Ngọc Hoàng", "temple", 10.79, 106.69)

    assert classify_site_venue_type(museum) == "indoor"
    assert classify_site_venue_type(park) == "outdoor"
    assert classify_site_venue_type(temple) == "mixed"


def test_six_factor_similarity_boosts_matching_journey_sites():
    visited_museum = _make_site(
        "m-visited",
        "Bảo tàng Chứng tích Chiến tranh",
        "museum",
        10.779,
        106.692,
        era="Thế kỷ XX",
        highlights=["Trưng bày lịch sử", "Không gian bảo tàng"],
    )
    cand_museum = _make_site(
        "m-cand",
        "Bảo tàng Mỹ thuật TP.HCM",
        "museum",
        10.770,
        106.699,
        era="Thế kỷ XX",
        highlights=["Trưng bày nghệ thuật", "Không gian bảo tàng"],
    )
    cand_temple = _make_site(
        "t-cand",
        "Chùa Vĩnh Nghiêm",
        "temple",
        10.770,
        106.699,
        era="Thế kỷ XVIII",
        highlights=["Mái ngói cong"],
    )

    resp = rank_heritage_sites(
        [visited_museum, cand_museum, cand_temple],
        [],
        lat=10.770,
        lng=106.699,
        visited_site_ids=["m-visited"],
        current_hour=10.0,
        max_results=3,
    )

    assert resp.items[0].site_id == "m-cand"
    assert resp.items[0].score_breakdown.similarity_score > resp.items[1].score_breakdown.similarity_score
    assert any("Bảo tàng Chứng tích Chiến tranh" in r for r in resp.items[0].reasons)


def test_six_factor_weather_boosts_indoor_sites_on_rain():
    indoor_site = _make_site("m-in", "Bảo tàng Lịch sử", "museum", 10.788, 106.705)
    outdoor_site = _make_site("o-out", "Công viên 30/4", "ancient_town", 10.788, 106.705)

    rain_ctx = WeatherContextDTO(
        temperature_c=27,
        apparent_temperature_c=29,
        humidity_percent=88,
        rain_probability_percent=85,
        next_3h_rain_max_percent=85,
        condition_kind="rain",
        condition_label="Mưa vừa đến lớn",
        indoor_preferred=True,
        precipitation_mm=12.0,
        severity="rain_caution",
    )

    resp = rank_heritage_sites(
        [outdoor_site, indoor_site],
        [],
        lat=10.788,
        lng=106.705,
        current_hour=10.0,
        weather_context=rain_ctx,
        max_results=2,
    )

    assert resp.weather_adapted is True
    assert resp.weather_severity == "rain_caution"
    assert resp.items[0].site_id == "m-in"
    assert resp.items[0].score_breakdown.weather_score == 1.0
    assert resp.items[1].score_breakdown.weather_score < 0.2


def test_build_walking_tour_prefers_sheltered_stops_when_raining():
    sites = [
        _make_site("m1", "Bảo tàng Mỹ thuật", "museum", 10.770, 106.699),
        _make_site("m2", "Bưu điện Thành phố", "museum", 10.780, 106.700),
        _make_site("o1", "Công viên Bến Bạch Đằng", "ancient_town", 10.771, 106.706),
        _make_site("o2", "Phố đi bộ Nguyễn Huệ", "ancient_town", 10.773, 106.704),
    ]
    rain_req = TourPlanRequest(
        lat=10.772,
        lng=106.700,
        available_minutes=120,
        start_hour=9,
        include_meal_stop=False,
        max_stops=2,
        target_date="2026-12-14",
        weather_context=WeatherContextDTO(
            condition_kind="rain",
            condition_label="Mưa vừa",
            rain_probability_percent=80,
            indoor_preferred=True,
            severity="rain_caution",
        ),
    )

    tour = build_walking_tour(sites, [], rain_req)
    assert tour.weather_adapted is True
    assert tour.target_date == "2026-12-14"
    assert all(s.venue_type in ("indoor", "mixed") for s in tour.stops if s.stop_type == "heritage")


def test_heritage_score_and_tier_titles():
    score_new = _compute_heritage_score(
        sites_count=1, unique_categories=1, badges_count=0, walking_meters=500, reviews_count=0
    )
    assert score_new == 120 + 80 + 20
    assert _compute_tier_title(score_new, 1) == "Người Khởi Hành"

    score_pro = _compute_heritage_score(
        sites_count=10, unique_categories=5, badges_count=4, walking_meters=12500, reviews_count=5
    )
    assert score_pro == 1200 + 400 + 400 + 500 + 150
    assert _compute_tier_title(score_pro, 10) == "Đại Sứ Di Sản"
