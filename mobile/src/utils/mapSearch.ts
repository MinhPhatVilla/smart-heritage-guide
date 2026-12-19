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

import { roadSeconds } from './geoUtils';
import { tripMode, type Preference, type Point } from '../services/trip';

export interface MapFilters {
  categories: HeritageCategory[];
  food: boolean;
  foodOnly: boolean;
  radius: number;
  rating: number;
  unvisited: boolean;
  audio: boolean;
  open: boolean;
  sort?: 'distance' | 'rating' | 'time';
  area?: Point;
}
export const initialFilters: MapFilters = {
  categories: [], food: false, foodOnly: false, radius: 0, rating: 0,
  unvisited: false, audio: false, open: false, sort: undefined,
};

export function isOpen(hours: string, minutes: number) {
  if (/^24\/7$/i.test(hours.trim())) return true;
  const match = /^(\d{1,2})[:h](\d{2})\s*[-–—]\s*(\d{1,2})[:h](\d{2})(?:\s+(?:hàng ngày|daily))?$/i.exec(hours.trim());
  if (!match) return false;
  const start = +match[1] * 60 + +match[2], end = +match[3] * 60 + +match[4];
  if (start >= 1440 || end > 1440 || +match[2] >= 60 || +match[4] >= 60) return false;
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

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
  showFood: boolean,
  filters?: MapFilters,
  visited?: ReadonlyMap<string, unknown>,
  preference: Preference = 'auto',
  now = Date.now()
) {
  const minutes = (Math.floor(now / 60000) + 420) % 1440;
  const q = normalizeVietnamese(query);
  const sites: SiteWithMetrics[] = [];
  const restaurants: RestaurantSelection[] = [];
  const ranked: Array<{ rank: number; item: MapSuggestion }> = [];
  const seen = new Set<string>();
  const within = (meters: number, place: HeritageSite | NearbyRestaurant) => {
    const centerDistance = filters?.area
      ? calculateDistanceMeters(...filters.area, place.lat, place.lng) : meters;
    return (radius <= 0 || centerDistance <= radius) &&
      (!filters?.rating || place.rating >= filters.rating) &&
      (!filters?.open || isOpen(('translations' in place ? place.translations.vi.openingHours : place.openHours) || '', minutes));
  };
  for (const entry of entries) {
    const { site } = entry;
    if (category !== 'all' && site.category !== category) continue;
    const local = site.translations[language] || site.translations.vi;
    if (!filters?.foodOnly && (!filters?.categories.length || filters.categories.includes(site.category))
      && (!filters?.unvisited || !visited?.has(site.id))
      && (!filters?.audio || local.audioScript?.some(line => line.trim()))
      && within(entry.distanceMeters, site)) {
      const rank = !q ? 1 : Math.max(nameRank(local.name, q), nameRank(site.translations.vi.name, q))
        || Number([site.district, site.city, site.address, local.shortSummary]
          .some(value => normalizeVietnamese(value || '').includes(q)));
      if (rank) {
        sites.push(entry);
        if (q) ranked.push({ rank, item: entry });
      }
    }

    // A restaurant's parent landmark may be outside the selected radius.
    if (category !== 'all' || !showFood || filters?.audio || filters?.unvisited) continue;
    for (const restaurant of site.nearbyRestaurants || []) {
      const rank = !q ? 1 : nameRank(restaurant.name, q)
        || Number([restaurant.cuisine, restaurant.address, ...restaurant.specialtyDishes]
          .some(value => normalizeVietnamese(value).includes(q)));
      if (!rank) continue;
      const distanceMeters = calculateDistanceMeters(...location, restaurant.lat, restaurant.lng);
      if (!within(distanceMeters, restaurant)) continue;
      const key = [normalizeVietnamese(restaurant.name), restaurant.lat.toFixed(4), restaurant.lng.toFixed(4)].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const food = { restaurant, parentSite: site };
      restaurants.push(food);
      if (q || filters?.foodOnly) ranked.push({ rank, item: { ...food, distanceMeters, parentName: local.name } });
    }
  }
  function score(item: MapSuggestion) {
    const place = 'site' in item ? item.site : item.restaurant;
    if (filters?.sort === 'rating') return -place.rating;
    if (filters?.sort === 'time') {
      const mode = tripMode(item.distanceMeters, preference);
      return roadSeconds(item.distanceMeters * (mode === 'walking' ? 1.25 : 1.3), mode);
    }
    return filters?.area ? calculateDistanceMeters(...filters.area, place.lat, place.lng) : item.distanceMeters;
  }
  const compare = (a: MapSuggestion, b: MapSuggestion) => score(a) - score(b) || a.distanceMeters - b.distanceMeters;
  if (filters) {
    sites.sort(compare);
    const refPoint = filters.area || location;
    restaurants.sort((a, b) => {
      if (filters.sort === 'rating') return b.restaurant.rating - a.restaurant.rating;
      const da = calculateDistanceMeters(...refPoint, a.restaurant.lat, a.restaurant.lng);
      const db = calculateDistanceMeters(...refPoint, b.restaurant.lat, b.restaurant.lng);
      if (filters.sort === 'time') {
        const ma = tripMode(da, preference);
        const mb = tripMode(db, preference);
        return (
          roadSeconds(da * (ma === 'walking' ? 1.25 : 1.3), ma) -
          roadSeconds(db * (mb === 'walking' ? 1.25 : 1.3), mb)
        );
      }
      return da - db;
    });
  }
  ranked.sort((a, b) => b.rank - a.rank || compare(a.item, b.item));
  if (filters?.foodOnly) {
    restaurants.length = 0;
    for (const { item } of ranked) {
      if ('restaurant' in item) restaurants.push(item);
    }
  }
  const suggestions: MapSuggestion[] = q || filters?.foodOnly
    ? ranked.slice(0, 6).map(result => result.item)
    : sites.slice(0, 5);
  return { sites, restaurants, suggestions };
}
