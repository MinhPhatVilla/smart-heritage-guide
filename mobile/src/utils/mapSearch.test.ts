import { describe, expect, it } from 'vitest';
import type { HeritageSite, NearbyRestaurant } from '../types/heritage';
import { getNearbySitesWithMetrics } from './geoUtils';
import { initialFilters, searchMap } from './mapSearch';

const origin: [number, number] = [10, 106];
const food = (id: string, lat: number) => ({
  id, name: 'Bếp Sài Gòn', lat, lng: 106, cuisine: 'Việt',
  specialtyDishes: ['Bún bò'], address: 'Đường Hoa',
} as NearbyRestaurant);
function site(id: string, lat: number, category: HeritageSite['category'], nearbyRestaurants: NearbyRestaurant[] = []) {
  return {
    id, lat, lng: 106, category, city: 'Sài Gòn', nearbyRestaurants,
    translations: { vi: { name: id, shortSummary: 'Khu trung tâm' } },
  } as HeritageSite;
}
const entries = getNearbySitesWithMetrics([
  site('Chùa', 10.001, 'temple'),
  site('Bảo tàng', 10.01, 'museum', [food('far', 10.06)]),
  site('Bảo tàng xa', 10.05, 'museum', [food('near', 10.002), food('duplicate', 10.002)]),
], ...origin);

describe('map search', () => {
  it.each(['', 'sai gon', 'trung tam', 'bảo tàng'])('combines category and radius for "%s"', query => {
    const results = searchMap(entries, origin, 'vi', query, 'museum', 3000, true);
    expect(results.sites.map(entry => entry.site.id)).toEqual(['Bảo tàng']);
    expect(results.suggestions).toEqual(results.sites);
    expect(results.restaurants).toEqual([]);
  });

  it('uses the restaurant location, deduplicates and returns food without a landmark pin', () => {
    const results = searchMap(entries, origin, 'vi', 'bun bo', 'all', 3000, true);
    expect(results.sites).toEqual([]);
    expect(results.restaurants.map(entry => entry.restaurant.id)).toEqual(['near']);
    expect(results.suggestions).toMatchObject([{ restaurant: { id: 'near' } }]);
  });

  it('ranks exact food names before partial site names, and nearest first for ties', () => {
    const mixed = getNearbySitesWithMetrics([
      ...entries.map(entry => entry.site), site('Bếp Sài Gòn xưa', 10.001, 'museum'),
    ], ...origin);
    const results = searchMap(mixed, origin, 'en', 'bep sai gon', 'all', 0, true);
    expect(results.suggestions).toMatchObject([
      { restaurant: { id: 'near' } }, { restaurant: { id: 'far' } }, { site: { id: 'Bếp Sài Gòn xưa' } },
    ]);
  });

  it('does not return a hidden restaurant or an unrelated parent', () => {
    expect(searchMap(entries, origin, 'vi', 'bun bo', 'all', 0, false))
      .toEqual({ sites: [], restaurants: [], items: [], suggestions: [] });
  });

  it('includes the boundary and returns no out-of-range fallback', () => {
    const distance = entries[1].distanceMeters;
    expect(searchMap(entries, origin, 'vi', '', 'museum', distance, true).sites).toHaveLength(1);
    expect(searchMap(entries, origin, 'vi', '', 'museum', distance - 1, true).suggestions).toEqual([]);
  });

  it('uses the map center for travel time without changing GPS distances', () => {
    const result = searchMap(entries, origin, 'vi', 'bao', 'all', 0, false,
      { ...initialFilters, area: [10.051, 106], sort: 'time' }, undefined, 'walking');
    expect(result.sites.map(row => row.site.id)).toEqual(['Bảo tàng xa', 'Bảo tàng']);
    expect(result.suggestions).toEqual(result.sites);
    expect(result.sites[0]).toBe(entries[2]);
    expect(result.sites[0].distanceMeters).toBeGreaterThan(5000);
  });

  it('ranks food-only suggestions by time from the selected center', () => {
    const result = searchMap(entries, origin, 'vi', '', 'all', 0, true,
      { ...initialFilters, area: [10.061, 106], foodOnly: true, sort: 'time' });
    expect(result.restaurants.map(row => row.restaurant.id)).toEqual(['far', 'near']);
    expect(result.suggestions).toEqual(result.restaurants);
  });

  it('sorts landmarks and restaurants together and respects the selected mode', () => {
    const mixed = getNearbySitesWithMetrics([
      site('Bảo tàng', 10.01, 'museum', [food('cafe', 10.02)]),
    ], ...origin);
    const filters = { ...initialFilters, food: true, sort: 'time' as const };
    const auto = searchMap(mixed, origin, 'vi', '', 'all', 0, true, filters);
    const walk = searchMap(mixed, origin, 'vi', '', 'all', 0, true, filters, undefined, 'walking');
    expect(auto.items).toMatchObject([{ restaurant: { id: 'cafe' } }, { site: { id: 'Bảo tàng' } }]);
    expect(walk.items).toMatchObject([{ site: { id: 'Bảo tàng' } }, { restaurant: { id: 'cafe' } }]);
  });

  it('keeps exact search suggestions first while sorting the sheet by rating', () => {
    const cafe = { ...food('cafe', 10.001), rating: 4.8 };
    const museum = { ...site('Bếp Sài Gòn xưa', 10.002, 'museum', [cafe]), rating: 4.9 };
    const result = searchMap(getNearbySitesWithMetrics([museum], ...origin), origin,
      'vi', 'bep sai gon', 'all', 0, true, { ...initialFilters, food: true, sort: 'rating' });
    expect(result.items).toMatchObject([{ site: museum }, { restaurant: cafe }]);
    expect(result.suggestions).toMatchObject([{ restaurant: cafe }, { site: museum }]);
  });
});
