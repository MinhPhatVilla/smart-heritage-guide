"""Preview corrected pins with python -m scripts.sync_site_coordinates [--apply]."""

import argparse
import asyncio
import json
from pathlib import Path

from sqlalchemy import select, update

from app.core.database import AsyncSessionLocal, engine
from app.models.entities import HeritageSite

REVIEWS = Path(__file__).resolve().parents[2] / "mobile/src/data/siteCoordinates.json"


async def sync(apply: bool) -> int:
    reviews = json.loads(REVIEWS.read_text(encoding="utf-8"))
    count = 0
    async with AsyncSessionLocal() as session:
        rows = await session.execute(
            select(HeritageSite.id, HeritageSite.lat, HeritageSite.lng).where(
                HeritageSite.id.in_(reviews), HeritageSite.is_deleted.is_(False)
            )
        )
        for site_id, lat, lng in rows.all():
            review = reviews[site_id]
            if [lat, lng] not in review["legacy"]:
                continue
            new_lat, new_lng = review["pin"]
            if not (8 <= new_lat <= 24 and 102 <= new_lng <= 118):
                raise ValueError(f"Invalid position for {site_id}")
            if apply:
                # Re-check both coordinates in the UPDATE in case an admin edited the site.
                result = await session.execute(
                    update(HeritageSite)
                    .where(
                        HeritageSite.id == site_id, HeritageSite.is_deleted.is_(False),
                        HeritageSite.lat == lat, HeritageSite.lng == lng,
                    )
                    .values(lat=new_lat, lng=new_lng)
                )
                if not result.rowcount:
                    continue
            count += 1
            print(f"{site_id}  {lat},{lng} -> {new_lat},{new_lng}")
        if apply:
            await session.commit()
    return count


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Commit reviewed changes in one transaction")
    args = parser.parse_args()
    try:
        count = await sync(args.apply)
        print("Updated" if args.apply else "Would update", count)
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
