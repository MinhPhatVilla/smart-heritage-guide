import type { HeritageSite, NearbyRestaurant, TravelMode, WalkingRouteResult } from '../types/heritage';
import { calculateDistanceMeters, formatDistance, roadSeconds } from '../utils/geoUtils';
import { fetchWalkingRoute } from './routingService';
import { siteEntrance } from '../utils/siteCoordinates';

export type Preference = 'auto' | TravelMode;
export type Point = [number, number];
export type Place = HeritageSite | NearbyRestaurant;
export function tripMode(meters: number, preference: Preference): TravelMode {
  if (preference !== 'auto') return preference;
  if (meters <= 1500) return 'walking';
  if (meters <= 35000) return 'motorbike';
  return 'car';
}

export function estimateTrip(straight: number, preference: Preference) {
  const mode = tripMode(straight, preference);
  const meters = Math.round(straight * (mode === 'walking' ? 1.25 : 1.3));
  return { mode, meters, seconds: roadSeconds(meters, mode), straight };
}

export function tripInfo(origin: Point, place: Place, preference: Preference) {
  const type = 'translations' in place ? 'heritage' : 'restaurant';
  const destination: Point = (type === 'heritage' && siteEntrance(place)) || [place.lat, place.lng];
  const estimate = estimateTrip(calculateDistanceMeters(...origin, ...destination), preference);
  const key = [...origin, ...destination, estimate.mode, type, place.id].join('|');
  return { ...estimate, destination, key };
}

const cache = new Map<string, { expires: number; route: Promise<WalkingRouteResult> }>();
export function routeFor(origin: Point, place: Place, preference: Preference) {
  const { mode, key, destination } = tripInfo(origin, place, preference);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.route;
  const heritage = 'translations' in place;
  const route = fetchWalkingRoute(origin, destination,
    heritage ? place.translations.vi.name : place.name,
    heritage ? 'heritage' : 'restaurant', place.id, mode);
  const entry = { expires: Date.now() + 120000, route };
  cache.set(key, entry);
  if (cache.size > 48) cache.delete(cache.keys().next().value!);
  route.then(result => {
    if (result.approximate) entry.expires = Date.now() + 15000;
  }, () => cache.delete(key));
  return route;
}

export function tripLabel(meters: number, seconds: number, mode: TravelMode, approximate: boolean, language = 'vi') {
  const labels: Record<string, string[]> = {
    vi: ['Đi bộ', 'Xe máy', 'Ô tô', 'phút'], en: ['Walk', 'Motorbike', 'Car', 'min'],
    fr: ['À pied', 'Moto', 'Voiture', 'min'], zh: ['步行', '摩托车', '汽车', '分钟'],
    ja: ['徒歩', 'バイク', '車', '分'],
  };
  const words = labels[language] || labels.vi;
  return (approximate ? '~' : '') + formatDistance(meters) + ' · ' +
    Math.max(1, Math.round(seconds / 60)) + ' ' + words[3] + ' · ' +
    words[mode === 'walking' ? 0 : mode === 'motorbike' ? 1 : 2];
}
