"""Two-screen demo tests with an isolated local catalogue."""
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.core import database as database
from app.main import create_app
from app.services import demo_sim_service as simulation
from app.services import demo_journey as trips
from scripts.seed_supabase import seed_database
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


@pytest.fixture
def client(monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite://")
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def seed():
        async with engine.begin() as conn:
            await conn.run_sync(database.Base.metadata.create_all)
        async with sessions() as db:
            await seed_database(session=db, generate_embeddings=False, seed_demo_users=False)

    async def get_session():
        async with sessions() as db:
            yield db

    monkeypatch.setattr(simulation, "_state", simulation.DemoSimState())
    monkeypatch.setattr(simulation, "_phone_snapshot", None)
    monkeypatch.setattr(trips, "journeys", {})
    app = create_app()
    app.dependency_overrides[database.get_db] = get_session
    with patch("app.main.initialize_database", side_effect=seed), patch("app.main.close_db", side_effect=engine.dispose):
        with TestClient(app, base_url="http://testserver/api/v1/demo/") as c:
            yield c


def scenario(journey, **params):
    return dict(target_itinerary_id=journey["id"], base_token=journey["token"], **params)


def accept(journey, actor="panel", index=0):
    return dict(itinerary_id=journey["id"], token=journey["token"], actor=actor,
                version=journey["version"], strategy_id=journey["options"][index]["id"])


def test_panel_and_phone_share_revisions(client):
    first = client.get("explain").json()["journey"]
    stop = first["before"][0]
    assert stop["departure"] == "10:30"
    invalid = scenario(first, completion_site_id=stop["site_id"], simulated_time_hhmm="09:29")
    assert client.post("state", json=invalid).status_code == 422
    assert client.post("state", json={**invalid, "simulated_time_hhmm": "25:13"}).status_code == 422
    assert client.post("state", json={**invalid, "simulated_time_hhmm": "10:55"}).is_success
    preview = client.get("explain").json()
    assert preview["variables"]["delta_t_min"] == 25
    journey = preview["journey"]
    review = client.get("review", params={"itinerary_id": first["id"]}).json()
    assert review["options"] == journey["options"]
    assert client.get("review?itinerary_id=other").status_code == 409
    assert journey["options"][0]["timeline"][0]["departure"] == "10:55"
    assert journey["options"][0]["timeline"][0]["completed"]
    payload = accept(review, "phone")
    result = client.post("apply", json=payload).json()
    assert result["applied"] and len(result["history"]) == 1
    assert result["history"][0]["actor"] == "phone"
    assert client.post("apply", json=payload).status_code == 409
    next_trip = client.get("explain").json()["journey"]
    assert next_trip["before"] == result["before"] == next_trip["history"][0]["after"]
    assert next_trip["history"][0]["id"] == result["history"][0]["id"]
    assert next_trip["original"] == first["before"]
    assert client.post("state", json=scenario(first)).status_code == 409
    assert client.post("state", json=scenario(next_trip, weather_condition="rain", precipitation_prob=85)).is_success
    next_preview = client.get("explain").json()
    assert next_preview["variables"]["planned_anchor"] == "10:55"
    options = next_preview["journey"]["options"]
    assert len(options) > 1
    client.post("apply", json=accept(next_preview["journey"], index=1)).raise_for_status()
    final = client.get("explain").json()["journey"]
    assert final["history"][1]["before"] == final["history"][0]["after"]
    assert final["history"][1]["after"] == options[1]["timeline"]
    assert sum(row["site_id"] == stop["site_id"] for row in final["before"]) == 1
    client.post("reset")
    assert client.get("explain").json()["journey"]["before"] == first["before"]


def test_phone_snapshot_and_early_finish(client):
    base = client.get("explain").json()["journey"]["before"]
    payload = {"itinerary_id": "test-phone", "stops_preview": base,
               "remaining_site_ids": [r["site_id"] for r in base]}
    client.post("active-itinerary", json=payload).raise_for_status()
    original = client.get("explain").json()["journey"]
    update = scenario(original, selected_itinerary_id="__phone__", completion_site_id=base[1]["site_id"],
                      simulated_time_hhmm="11:25", time_offset_minutes=25)
    client.post("state", json=update).raise_for_status()
    review = client.get("review?itinerary_id=test-phone").json()
    assert client.get("explain").json()["variables"]["delta_t_min"] == -20
    applied = client.post("apply", json=accept(review)).json()
    assert applied["completed"] == [base[0]["site_id"], base[1]["site_id"]]
    client.post("active-itinerary", json=payload).raise_for_status()
    assert client.get("explain").json()["journey"]["before"] == applied["before"]


def test_exact_completion_from_phone_preserves_meals_and_previous_days(client):
    stops = client.get("explain").json()["journey"]["before"][:3]
    stops[1]["day"] = stops[2]["day"] = 2

    def site(s):
        return {"itemType": "site", "siteId": s["site_id"], "title": s["title"],
                "arrivalTime": s["arrival"], "departureTime": s["departure"]}

    meal = {"itemType": "meal", "restaurantId": "cafe", "title": "Ăn sáng",
            "arrivalTime": "08:00", "departureTime": "08:30", "durationMinutes": 30}
    client.post("active-itinerary", json={
        "itinerary_id": "live", "num_days": 2, "stops_preview": stops,
        "remaining_site_ids": [r["site_id"] for r in stops],
        "days": [{"dayIndex": 1, "timeline": [site(stops[0])]},
                 {"dayIndex": 2, "timeline": [meal, site(stops[1]), site(stops[2])]}],
    }).raise_for_status()
    request = {"itinerary_id": "live", "site_id": stops[1]["site_id"], "time": "11:32"}
    client.post("complete", json=request).raise_for_status()
    review = client.get("review?itinerary_id=live").json()
    assert client.get("explain").json()["variables"]["delta_t_min"] == -13
    accepted = client.post("apply", json=accept(review, "phone")).json()
    assert accepted["day"] == 2
    assert accepted["plan"]["days"][1]["timeline"][0]["restaurant_id"] == "cafe"
    assert accepted["before"][0]["day"] == 1
    assert accepted["before"][2]["departure"] == "11:32"
    assert client.post("complete", json=request).status_code == 409
