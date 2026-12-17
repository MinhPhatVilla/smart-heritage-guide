import type { HeritageCategory, HeritageSite, NearbyRestaurant, SupportedLanguage } from '../types/heritage';
import { calculateDistanceMeters, normalizeVietnamese } from './geoUtils';

export interface SiteWithMetrics {
  site: HeritageSite;
  distanceMeters: number;
  estimatedWalkingSeconds: number;
}

export interface RestaurantSelection {
  restaurant: NearbyRestaurant;
  parentSite: HeritageSite;
}

export type MapSuggestion = SiteWithMetrics | (RestaurantSelection & {
  distanceMeters: number;
  parentName: string;
});

function nameRank(name: string, query: string) {
  const value = normalizeVietnamese(name);
  return value === query ? 4 : value.startsWith(query) ? 3 : value.includes(query) ? 2 : 0;
}

export function searchMap(
  entries: SiteWithMetrics[],
  location: [number, number],
  language: SupportedLanguage,
  query: string,
  category: HeritageCategory | 'all',
  radius: number,
  showFood: boolean
) {
  const q = normalizeVietnamese(query);
  const sites: SiteWithMetrics[] = [];
  const restaurants: RestaurantSelection[] = [];
  const ranked: Array<{ rank: number; item: MapSuggestion }> = [];
  const seen = new Set<string>();
  const within = (meters: number) => radius <= 0 || meters <= radius;
  for (const entry of entries) {
    const { site } = entry;
    if (category !== 'all' && site.category !== category) continue;
    const local = site.translations[language] || site.translations.vi;
    if (within(entry.distanceMeters)) {
      const rank = !q ? 1 : Math.max(nameRank(local.name, q), nameRank(site.translations.vi.name, q))
        || Number([site.district, site.city, site.address, local.shortSummary]
          .some(value => normalizeVietnamese(value || '').includes(q)));
      if (rank) {
        sites.push(entry);
        if (q) ranked.push({ rank, item: entry });
      }
    }

    // A restaurant's parent landmark may be outside the selected radius.
    if (category !== 'all' || !showFood) continue;
    for (const restaurant of site.nearbyRestaurants || []) {
      const rank = !q ? 1 : nameRank(restaurant.name, q)
        || Number([restaurant.cuisine, restaurant.address, ...restaurant.specialtyDishes]
          .some(value => normalizeVietnamese(value).includes(q)));
      if (!rank) continue;
      const distanceMeters = q || radius > 0
        ? calculateDistanceMeters(location[0], location[1], restaurant.lat, restaurant.lng)
        : 0;
      if (!within(distanceMeters)) continue;
      const key = [normalizeVietnamese(restaurant.name), restaurant.lat.toFixed(4), restaurant.lng.toFixed(4)].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const food = { restaurant, parentSite: site };
      restaurants.push(food);
      if (q) ranked.push({ rank, item: { ...food, distanceMeters, parentName: local.name } });
    }
  }
  ranked.sort((a, b) => b.rank - a.rank || a.item.distanceMeters - b.item.distanceMeters);
  const suggestions: MapSuggestion[] = q
    ? ranked.slice(0, 6).map(result => result.item)
    : sites.slice(0, 5);
  return { sites, restaurants, suggestions };
}
