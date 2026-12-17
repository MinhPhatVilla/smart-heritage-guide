import { describe, expect, it } from 'vitest';
import type { HeritageSite, NearbyRestaurant } from '../types/heritage';
import { getNearbySitesWithMetrics } from './geoUtils';
import { searchMap } from './mapSearch';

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
      .toEqual({ sites: [], restaurants: [], suggestions: [] });
  });

  it('includes the boundary and returns no out-of-range fallback', () => {
    const distance = entries[1].distanceMeters;
    expect(searchMap(entries, origin, 'vi', '', 'museum', distance, true).sites).toHaveLength(1);
    expect(searchMap(entries, origin, 'vi', '', 'museum', distance - 1, true).suggestions).toEqual([]);
  });
});
