import type { HeritageSite } from '../types/heritage';
import reviewed from '../data/siteCoordinates.json';

type Position = Pick<HeritageSite, 'lat' | 'lng'>;
type SitePoint = Position & Pick<HeritageSite, 'id'>;
interface Review {
  pin: number[];
  legacy: number[][];
  entrance?: number[];
  osm: string;
}

const reviews = new Map<string, Review>(Object.entries(reviewed));

// The catalogue only covers Vietnam. Reject empty/zero coordinates, transposed
// longitude and latitude and points outside the country's bounding box.
export function validSitePoint({ lat, lng }: Position): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= 8 && lat <= 24 && lng >= 102 && lng <= 118;
}

function matches(site: Position, [lat, lng]: number[]): boolean {
  return Math.abs(site.lat - lat) < 1e-7 && Math.abs(site.lng - lng) < 1e-7;
}

// Only replace known seed values. A subsequently edited position wins.
export function reviewedSite<T extends SitePoint>(site: T): T {
  const review = reviews.get(site.id);
  if (!review?.legacy.some(point => matches(site, point))) return site;
  const [lat, lng] = review.pin;
  return { ...site, lat, lng };
}

export function siteEntrance(site: SitePoint): [number, number] | undefined {
  const review = reviews.get(site.id);
  if (!review?.entrance || !matches(site, review.pin)) return undefined;
  const [lat, lng] = review.entrance;
  return [lat, lng];
}
