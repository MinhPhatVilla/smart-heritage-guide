"""Unit tests for the multi-provider Vietnam Geocoding & Reverse-Geocoding Proxy."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.schemas.dto import GeocodeReverseResponse, GeocodeSuggestionItem
from app.services import geocode_service


def test_extract_coords_from_google_maps_and_raw_strings() -> None:
    assert geocode_service.extract_coords_from_input("10.84921, 106.75372") == (10.84921, 106.75372)
    assert geocode_service.extract_coords_from_input(
        "https://www.google.com/maps/place/Test/@10.849215,106.753721,17z/data=!3m1!4b1"
    ) == (10.849215, 106.753721)
    assert geocode_service.extract_coords_from_input(
        "https://www.google.com/maps/place/Test/@10.80,106.70,15z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d10.849215!4d106.753721"
    ) == (10.849215, 106.753721)
    assert geocode_service.extract_coords_from_input(
        "https://maps.google.com/?q=10.7769,106.6953"
    ) == (10.7769, 106.6953)
    assert geocode_service.extract_coords_from_input("39 đường số 3 phường thủ đức") is None


@pytest.mark.asyncio
async def test_suggest_direct_google_maps_link_uses_reverse_geocode() -> None:
    geocode_service._suggest_cache.clear()
    fake_rev = GeocodeReverseResponse(
        lat=10.849215,
        lng=106.753721,
        short_address="39 Đường Số 3, Phường Trường Thọ, Thành phố Thủ Đức, TP.HCM",
        district_city="Thành phố Thủ Đức · TP.HCM",
        provider="arcgis",
    )
    with patch.object(
        geocode_service, "reverse_geocode_vietnam", new=AsyncMock(return_value=fake_rev)
    ):
        res = await geocode_service.suggest_vietnam_addresses(
            "https://maps.google.com/?q=10.849215,106.753721"
        )

    assert res.provider == "direct_coords"
    assert len(res.items) == 1
    assert res.items[0].lat == 10.849215
    assert res.items[0].lng == 106.753721
    assert res.items[0].match_quality == "exact"
    assert "39 Đường Số 3" in res.items[0].short_address


@pytest.mark.asyncio
async def test_suggest_prioritizes_exact_arcgis_house_number_and_dedupes() -> None:
    geocode_service._suggest_cache.clear()
    arcgis_mock = [
        GeocodeSuggestionItem(
            lat=10.84921,
            lng=106.75372,
            short_address="39 Đường Số 3, Thủ Đức, TP.HCM",
            display_name="39 Đường Số 3, Thủ Đức, TP.HCM",
            district_city="Thủ Đức · TP.HCM",
            match_quality="exact",
            provider="arcgis",
        )
    ]
    nominatim_mock = [
        GeocodeSuggestionItem(
            lat=10.84922,
            lng=106.75373,
            short_address="39 Đường Số 3, Thủ Đức, TP.HCM",
            display_name="39 Đường Số 3, Thủ Đức, TP.HCM",
            district_city="Thủ Đức · TP.HCM",
            match_quality="exact",
            provider="nominatim",
        ),
        GeocodeSuggestionItem(
            lat=10.85110,
            lng=106.75820,
            short_address="Đường Số 3, Linh Tây, Thủ Đức, TP.HCM",
            display_name="Đường Số 3, Linh Tây, Thủ Đức, TP.HCM",
            district_city="Thủ Đức · TP.HCM",
            match_quality="street",
            provider="nominatim",
        ),
    ]

    with (
        patch.object(geocode_service.settings, "GOONG_API_KEY", ""),
        patch.object(
            geocode_service, "_fetch_arcgis_suggestions", new=AsyncMock(return_value=arcgis_mock)
        ),
        patch.object(
            geocode_service,
            "_fetch_nominatim_suggestions",
            new=AsyncMock(return_value=nominatim_mock),
        ),
    ):
        res = await geocode_service.suggest_vietnam_addresses("39 đường số 3 thủ đức")

    assert res.provider == "arcgis"
    assert len(res.items) == 2
    assert res.items[0].match_quality == "exact"
    assert res.items[0].provider == "arcgis"
    assert res.items[1].match_quality == "street"
