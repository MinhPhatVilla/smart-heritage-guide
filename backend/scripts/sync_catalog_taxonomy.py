"""Idempotent CLI utility to sync all 97 Heritage Sites + standardized Tour Taxonomy into DB.

What it does:
1. Runs `seed_database()` so all 97 sites (core HCMC + Bình Dương + Vũng Tàu + Côn Đảo)
   and their curated restaurants are upserted with standardized `_tour_meta` and `meal_slots`.
2. Backfills `_tour_meta` & `recommended_visit_minutes` on any additional Admin/Editor-created
   sites already in the database, and backfills `meal_slots` on any restaurants lacking them.
3. Prints a per-zone coverage report across hierarchical geo-zones (`hcm.*`).

Usage:
    python -m scripts.sync_catalog_taxonomy
    python -m scripts.sync_catalog_taxonomy --embeddings
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections import Counter
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import select

from app.core.database import AsyncSessionLocal, init_db
from app.models.entities import HeritageSite, Restaurant
from app.services.tour_taxonomy import (
    extract_tour_meta_from_site,
    infer_restaurant_meal_slots,
    merge_tour_meta_into_translations,
)
from scripts.seed_supabase import seed_database


async def sync_catalog_and_backfill_taxonomy(
    *,
    generate_embeddings: bool = False,
    seed_demo_users: bool = True,
) -> dict[str, object]:
    await init_db()
    seed_stats = await seed_database(
        generate_embeddings=generate_embeddings,
        seed_demo_users=seed_demo_users,
    )

    zone_counts: Counter[str] = Counter()
    sites_backfilled = 0
    restaurants_backfilled = 0

    async with AsyncSessionLocal() as session:
        sites = list((await session.execute(select(HeritageSite))).scalars().all())
        for site in sites:
            had_meta = isinstance(site.translations, dict) and isinstance(
                site.translations.get("_tour_meta"), dict
            )
            meta = extract_tour_meta_from_site(site)
            zone_counts[str(meta.get("zone_path", "unknown"))] += 1
            if not had_meta:
                site.translations = merge_tour_meta_into_translations(site.translations, meta)
                site.recommended_visit_minutes = int(
                    meta.get("recommended_visit_minutes") or site.recommended_visit_minutes or 45
                )
                sites_backfilled += 1

        restaurants = list((await session.execute(select(Restaurant))).scalars().all())
        for rest in restaurants:
            if not rest.meal_slots:
                rest.meal_slots = infer_restaurant_meal_slots(
                    name=rest.name,
                    cuisine=rest.cuisine,
                    specialty_dishes=list(rest.specialty_dishes or []),
                    open_hours=rest.open_hours,
                )
                restaurants_backfilled += 1

        await session.commit()

    return {
        "seed": seed_stats,
        "total_sites_in_db": sum(zone_counts.values()),
        "zones": dict(sorted(zone_counts.items())),
        "extra_sites_backfilled": sites_backfilled,
        "extra_restaurants_backfilled": restaurants_backfilled,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Sync 97-site catalog and standardized Tour Taxonomy metadata into DB."
    )
    parser.add_argument(
        "--embeddings",
        action="store_true",
        help="Also generate Gemini embeddings for RAG chunks when GEMINI_API_KEY is set.",
    )
    parser.add_argument(
        "--no-demo-users",
        action="store_true",
        help="Skip seeding default demo/admin accounts.",
    )
    args = parser.parse_args()
    result = asyncio.run(
        sync_catalog_and_backfill_taxonomy(
            generate_embeddings=args.embeddings,
            seed_demo_users=not args.no_demo_users,
        )
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
