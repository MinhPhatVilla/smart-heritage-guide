import { HeritageSite } from '../types/heritage';

export interface WebHomeStats {
  totalSites: number;
  totalRestaurants: number;
  unescoCount: number;
  nationalSpecialCount: number;
}

/**
 * Compute live headline counters for the Web Home page from the active catalog.
 */
export function computeWebHomeStats(sites: HeritageSite[]): WebHomeStats {
  let totalRestaurants = 0;
  let unescoCount = 0;
  let nationalSpecialCount = 0;

  for (const site of sites) {
    if (Array.isArray(site.nearbyRestaurants)) {
      totalRestaurants += site.nearbyRestaurants.length;
    }
    if (site.unescoRecognized) {
      unescoCount += 1;
    }
    if (site.nationalSpecialMonument) {
      nationalSpecialCount += 1;
    }
  }

  return {
    totalSites: sites.length,
    totalRestaurants,
    unescoCount,
    nationalSpecialCount,
  };
}

/**
 * Pick top featured heritage sites for the Web Home showcase:
 * prioritizes UNESCO sites, National Special Monuments, then highest rating & review count.
 */
export function selectFeaturedWebSites(
  sites: HeritageSite[],
  limit = 6
): HeritageSite[] {
  if (!Array.isArray(sites) || sites.length === 0 || limit <= 0) {
    return [];
  }

  const scored = sites.map((site, originalIndex) => {
    const rating = Number.isFinite(site.rating) ? site.rating : 0;
    const reviews = Number.isFinite(site.reviewCount) ? site.reviewCount : 0;
    const hasCover = Boolean(site.coverImage && site.coverImage.trim().length > 0);
    const tierScore =
      (site.unescoRecognized ? 200 : 0) +
      (site.nationalSpecialMonument ? 120 : 0) +
      (hasCover ? 30 : 0);
    const popularityScore = rating * 10 + Math.min(reviews, 5000) / 500;
    return {
      site,
      originalIndex,
      score: tierScore + popularityScore,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.originalIndex - b.originalIndex;
  });

  return scored.slice(0, limit).map((item) => item.site);
}

const DEFAULT_FALLBACK_COORDS: [number, number] = [10.7769, 106.7009];

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Pick the heritage site closest to the user's current GPS coordinates
 * (preferring sites with a valid coverImage) for the seamless Hero backdrop.
 */
export function findNearestWebSite(
  sites: HeritageSite[],
  userLocation?: [number, number] | null
): HeritageSite | null {
  if (!Array.isArray(sites) || sites.length === 0) return null;

  const [originLat, originLng] =
    userLocation &&
    Number.isFinite(userLocation[0]) &&
    Number.isFinite(userLocation[1])
      ? userLocation
      : DEFAULT_FALLBACK_COORDS;

  const withCover = sites.filter(
    (site) => Boolean(site.coverImage && site.coverImage.trim().length > 0)
  );
  const pool = withCover.length > 0 ? withCover : sites;

  let nearest = pool[0];
  let bestDist = Number.POSITIVE_INFINITY;

  for (const site of pool) {
    if (!Number.isFinite(site.lat) || !Number.isFinite(site.lng)) continue;
    const dist = haversineMeters(originLat, originLng, site.lat, site.lng);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = site;
    }
  }

  return nearest;
}
