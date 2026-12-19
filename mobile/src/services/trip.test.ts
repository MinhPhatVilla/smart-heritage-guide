import { afterEach, describe, expect, it, vi } from 'vitest';
import { tripMode, tripInfo, routeFor, tripLabel, type Point } from './trip';
import type { NearbyRestaurant } from '../types/heritage';
import { initialFilters, isOpen, searchMap } from '../utils/mapSearch';
import { getNearbySitesWithMetrics } from '../utils/geoUtils';
import { HERITAGE_SITES } from '../data/heritageSites';

const origin: Point = [10.78, 106.69];
const cafe = { id: 'cafe', name: 'Cà phê', lat: 10.79, lng: 106.69, rating: 4.2 } as NearbyRestaurant;

afterEach(() => { vi.unstubAllGlobals(); });

describe('Nearby trips', () => {
  it('respects explicit walking and car choices on either side of the automatic cutoff', () => {
    expect(tripMode(1500, 'auto')).toBe('walking');
    expect(tripMode(1501, 'auto')).toBe('motorbike');
    expect(tripMode(6000, 'walking')).toBe('walking');
    expect(tripMode(300, 'car')).toBe('car');
  });
  it('reuses an in-flight preview for directions but changes keys for mode and origin', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ routes: [{
      distance: 2100, duration: 850, geometry: { coordinates: [[106.69, 10.78], [106.69, 10.79]] },
    }] }) }));
    vi.stubGlobal('fetch', fetcher);
    const preview = routeFor(origin, cafe, 'auto');
    expect(routeFor([...origin], cafe, 'walking')).toBe(preview);
    expect(await preview).toMatchObject({ totalDistanceMeters: 2100, estimatedDurationSeconds: 850 });
    await routeFor(origin, cafe, 'car');
    await routeFor([10.781, 106.69], cafe, 'walking');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it('keeps an offline estimate consistent with the route and labels it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const info = tripInfo(origin, cafe, 'motorbike');
    const route = await routeFor(origin, cafe, 'motorbike');
    expect(route).toMatchObject({ totalDistanceMeters: info.meters, estimatedDurationSeconds: info.seconds, approximate: true });
    expect(tripLabel(info.meters, info.seconds, info.mode, true)).toMatch(/^~.*Xe máy/);
  });
  it('filters by map center but retains GPS distance and independent dining pins', () => {
    const site = { ...HERITAGE_SITES[0], lat: 10.79, lng: 106.69, nearbyRestaurants: [cafe] };
    const entries = getNearbySitesWithMetrics([site], ...origin);
    const f = { ...initialFilters, categories: [site.category], area: [10.79, 106.69] as Point };
    const result = searchMap(entries, origin, 'vi', '', 'all', 50, true, f);
    expect(result.sites[0].distanceMeters).toBeGreaterThan(1000);
    expect(result.restaurants).toHaveLength(1);
    const food = searchMap(entries, origin, 'vi', '', 'all', 50, true, { ...f, foodOnly: true });
    expect(food.sites).toHaveLength(0);
    expect(food.suggestions).toMatchObject([{ restaurant: { id: 'cafe' } }]);
  });
  it('handles overnight openings and excludes ambiguous schedules', () => {
    expect(isOpen('18:00 – 02:00', 60)).toBe(true);
    expect(isOpen('18:00 – 02:00', 120)).toBe(false);
    expect(isOpen('08:00 – 18:00 Thứ ba', 600)).toBe(false);
  });
});
