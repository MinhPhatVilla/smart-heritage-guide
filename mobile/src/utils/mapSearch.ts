import type { HeritageCategory, HeritageSite, NearbyRestaurant, SupportedLanguage } from '../types/heritage';
import { calculateDistanceMeters, normalizeVietnamese } from './geoUtils';
import { tripInfo, type Preference, type Point } from '../services/trip';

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
  const matches: { item: MapSuggestion; rank: number; distance: number; sortValue: number }[] = [];
  const seen = new Set<string>();

  // Keep GPS metrics intact for check-ins. The sheet and trip labels use the selected center.
  function addMatch(item: MapSuggestion, rank: number): boolean {
    const place = 'site' in item ? item.site : item.restaurant;
    const distance = filters?.area
      ? calculateDistanceMeters(...filters.area, place.lat, place.lng)
      : item.distanceMeters;
    if (radius > 0 && distance > radius) return false;
    if (filters?.rating && !(place.rating >= filters.rating)) return false;
    if (filters?.open) {
      const hours = 'site' in item ? item.site.translations.vi.openingHours : item.restaurant.openHours;
      if (!isOpen(hours || '', minutes)) return false;
    }
    let sortValue = distance;
    if (filters?.sort === 'rating') sortValue = -place.rating;
    if (filters?.sort === 'time') sortValue = tripInfo(filters.area ?? location, place, preference).seconds;
    matches.push({ item, rank, distance, sortValue });
    return true;
  }

  for (const entry of entries) {
    const { site } = entry;
    if (category !== 'all' && site.category !== category) continue;
    const local = site.translations[language] || site.translations.vi;
    if (!filters?.foodOnly && (!filters?.categories.length || filters.categories.includes(site.category))
      && (!filters?.unvisited || !visited?.has(site.id))
      && (!filters?.audio || local.audioScript?.some(line => line.trim()))) {
      const rank = !q ? 1 : Math.max(nameRank(local.name, q), nameRank(site.translations.vi.name, q))
        || Number([site.district, site.city, site.address, local.shortSummary]
          .some(value => normalizeVietnamese(value || '').includes(q)));
      if (rank) addMatch(entry, rank);
    }

    // A restaurant's parent landmark may be outside the selected radius.
    if (category !== 'all' || !showFood || filters?.audio || filters?.unvisited) continue;
    for (const restaurant of site.nearbyRestaurants || []) {
      const rank = !q ? 1 : nameRank(restaurant.name, q)
        || Number([restaurant.cuisine, restaurant.address, ...restaurant.specialtyDishes]
          .some(value => normalizeVietnamese(value).includes(q)));
      if (!rank) continue;
      const key = [normalizeVietnamese(restaurant.name), restaurant.lat.toFixed(4), restaurant.lng.toFixed(4)].join('|');
      if (seen.has(key)) continue;
      const distanceMeters = calculateDistanceMeters(...location, restaurant.lat, restaurant.lng);
      const item = { restaurant, parentSite: site, distanceMeters, parentName: local.name };
      if (addMatch(item, rank)) seen.add(key);
    }
  }

  matches.sort((a, b) => a.sortValue - b.sortValue || a.distance - b.distance);
  const items = matches.map(match => match.item);
  const sites: SiteWithMetrics[] = [];
  const restaurants: RestaurantSelection[] = [];
  for (const item of items) {
    if ('site' in item) sites.push(item);
    else restaurants.push(item);
  }

  // Stable sorting preserves the selected order within each text relevance tier.
  const suggestions = q
    ? matches.sort((a, b) => b.rank - a.rank).slice(0, 6).map(match => match.item)
    : items.slice(0, filters?.foodOnly ? 6 : 5);
  return { sites, restaurants, items, suggestions };
}
