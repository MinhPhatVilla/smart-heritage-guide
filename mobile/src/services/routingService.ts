import { RouteStep, TravelMode, WalkingRouteResult } from '../types/heritage';
import {
  calculateDistanceMeters,
  roadSeconds,
} from '../utils/geoUtils';

/**
 * Thứ tự nguồn chỉ đường đa phương tiện (Đi bộ · Xe máy · Ô tô):
 * 1. Backend Routing Proxy (`POST /api/v1/routing/walking`) — có cache DB + OSRM/Goong server-side
 * 2. FOSSGIS OSRM (`routed-foot` cho Đi bộ, `routed-car` cho Xe máy / Ô tô)
 * 3. Goong Direction API (`bike` / `car` nếu có EXPO_PUBLIC_GOONG_API_KEY)
 * 4. Tuyến nội suy offline theo tốc độ phương tiện — để ứng dụng vẫn chạy mượt khi mất mạng
 */

const FOSSGIS_FOOT_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const FOSSGIS_CAR_URL = 'https://routing.openstreetmap.de/routed-car/route/v1/driving';
const GOONG_DIRECTION_URL = 'https://rsapi.goong.io/v2/direction';
const DEFAULT_BACKEND_URL = 'http://localhost:8000';
const BACKEND_PROXY_TIMEOUT_MS = 4500;
const REQUEST_TIMEOUT_MS = 6000;

const MODE_VERB_VI: Record<TravelMode, string> = {
  walking: 'đi bộ',
  motorbike: 'chạy xe máy',
  car: 'lái ô tô',
};

export type RouteSource = Omit<
  WalkingRouteResult,
  'origin' | 'destination' | 'targetName' | 'targetType' | 'targetId'
>;

interface OsrmStep {
  name?: string;
  distance?: number;
  duration?: number;
  maneuver?: {
    type?: string;
    modifier?: string;
  };
}

interface OsrmResponse {
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      coordinates?: [number, number][];
    };
    legs?: Array<{
      steps?: OsrmStep[];
    }>;
  }>;
}

interface GoongStep {
  distance?: { value?: number };
  html_instructions?: string;
  maneuver?: string;
}

interface GoongDirectionResponse {
  routes?: Array<{
    overview_polyline?: { points?: string };
    legs?: Array<{
      distance?: { value?: number };
      duration?: { value?: number };
      steps?: GoongStep[];
    }>;
  }>;
}

function getGoongApiKey(): string {
  if (typeof process === 'undefined' || !process.env) return '';
  return (process.env.EXPO_PUBLIC_GOONG_API_KEY || '').trim();
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Giải mã Google Encoded Polyline (precision 5) => mảng [lat, lng] */
export function decodePolyline(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    coords.push([lat / 1e5, lng / 1e5]);
  }
  return coords;
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function maneuverFromModifier(modifier: string): RouteStep['maneuverType'] {
  if (modifier.includes('left')) return 'turn-left';
  if (modifier.includes('right')) return 'turn-right';
  return 'straight';
}

// A single point or invalid lat/lng cannot be drawn as a route by either map engine.
function usablePath(points: unknown): points is [number, number][] {
  return Array.isArray(points) && points.length >= 2 &&
    points.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Math.abs(p[0]) <= 90 &&
      Number.isFinite(p[1]) && Math.abs(p[1]) <= 180) &&
    points.some(p => p[0] !== points[0][0] || p[1] !== points[0][1]);
}

/** 1. FOSSGIS OSRM — profile đi bộ (`foot`) hoặc cơ giới (`driving` cho xe máy/ô tô) */
async function fetchFromFossgisFoot(
  origin: [number, number],
  destination: [number, number],
  targetName: string,
  travelMode: TravelMode = 'walking'
): Promise<RouteSource | null> {
  const [lat1, lng1] = origin;
  const [lat2, lng2] = destination;
  const baseUrl = travelMode === 'walking' ? FOSSGIS_FOOT_URL : FOSSGIS_CAR_URL;
  const data = await fetchJsonWithTimeout<OsrmResponse>(
    `${baseUrl}/${lng1},${lat1};${lng2},${lat2}?overview=full&geometries=geojson&steps=true`
  );
  const route = data?.routes?.[0];
  if (!Array.isArray(route?.geometry?.coordinates) || !route.distance || route.distance <= 0) return null;
  const coordinates = route.geometry.coordinates.map(c => [c?.[1], c?.[0]]);
  if (!usablePath(coordinates)) return null;

  const durationScale = travelMode === 'motorbike' ? 1.08 : 1.0;
  const verb = MODE_VERB_VI[travelMode] || 'đi bộ';

  const rawSteps: OsrmStep[] = route.legs?.[0]?.steps || [];
  const steps: RouteStep[] = rawSteps
    .filter((s) => (s.distance || 0) > 0 || s.maneuver?.type === 'arrive')
    .slice(0, 8)
    .map((step, idx, arr) => {
      const road = step.name ? ` đường ${step.name}` : ' tuyến phố tiếp theo';
      const modifier = step.maneuver?.modifier || '';
      const isFirst = idx === 0;
      const isLast = idx === arr.length - 1 || step.maneuver?.type === 'arrive';
      let maneuverType: RouteStep['maneuverType'] = maneuverFromModifier(modifier);
      let instruction = `Đi tiếp theo${road}`;
      if (isFirst) {
        maneuverType = 'depart';
        instruction = `Bắt đầu ${verb} vào${road}`;
      } else if (isLast) {
        maneuverType = 'arrive';
        instruction = `Đến nơi: ${targetName}`;
      } else if (maneuverType === 'turn-left') {
        instruction = `Rẽ trái vào${road}`;
      } else if (maneuverType === 'turn-right') {
        instruction = `Rẽ phải vào${road}`;
      }
      return {
        instruction,
        distanceMeters: Math.max(5, Math.round(step.distance || 0)),
        durationSeconds: Math.max(5, Math.round((step.duration || 0) * durationScale)),
        maneuverType,
      };
    });

  return {
    coordinates,
    totalDistanceMeters: Math.round(route.distance ?? 0),
    estimatedDurationSeconds: Math.round((route.duration ?? 0) * durationScale),
    steps,
    travelMode,
  };
}

/** 2. Goong Direction API (dự phòng) — chọn phương tiện `bike` / `car` tương ứng */
async function fetchFromGoong(
  origin: [number, number],
  destination: [number, number],
  targetName: string,
  travelMode: TravelMode = 'walking'
): Promise<RouteSource | null> {
  const apiKey = getGoongApiKey();
  if (!apiKey) return null;

  const vehicle = travelMode === 'car' ? 'car' : 'bike';
  const data = await fetchJsonWithTimeout<GoongDirectionResponse>(
    `${GOONG_DIRECTION_URL}?origin=${origin[0]},${origin[1]}&destination=${destination[0]},${destination[1]}&vehicle=${vehicle}&api_key=${encodeURIComponent(apiKey)}`
  );
  const route = data?.routes?.[0];
  const leg = route?.legs?.[0];
  if (!route || !leg) return null;

  const encoded = route.overview_polyline?.points;
  const coordinates = encoded ? decodePolyline(encoded) : [];
  if (!usablePath(coordinates)) return null;

  const totalDistanceMeters = Math.round(leg.distance?.value ?? 0);
  if (!totalDistanceMeters) return null;

  const estimatedDurationSeconds =
    travelMode === 'walking'
      ? Math.round(totalDistanceMeters / 1.25)
      : Math.round(leg.duration?.value || roadSeconds(totalDistanceMeters, travelMode));

  const rawSteps: GoongStep[] = leg.steps || [];
  const steps: RouteStep[] = rawSteps.slice(0, 8).map((step, idx, arr) => {
    const distanceMeters = Math.max(5, Math.round(step.distance?.value ?? 0));
    const text = stripHtml(step.html_instructions || '') || 'Đi tiếp theo tuyến phố';
    const maneuverType: RouteStep['maneuverType'] =
      idx === 0
        ? 'depart'
        : idx === arr.length - 1
          ? 'arrive'
          : maneuverFromModifier(String(step.maneuver || ''));
    return {
      instruction: idx === arr.length - 1 ? `${text} · Đến nơi: ${targetName}` : text,
      distanceMeters,
      durationSeconds:
        travelMode === 'walking'
          ? Math.round(distanceMeters / 1.25)
          : roadSeconds(distanceMeters, travelMode),
      maneuverType,
    };
  });

  return {
    coordinates,
    totalDistanceMeters,
    estimatedDurationSeconds,
    steps,
    travelMode,
  };
}

/** 3. Tuyến nội suy offline */
export function buildFallbackRoute(
  origin: [number, number],
  destination: [number, number],
  targetName: string,
  travelMode: TravelMode = 'walking'
): RouteSource {
  const [lat1, lng1] = origin;
  const [lat2, lng2] = destination;
  const straightDist = calculateDistanceMeters(lat1, lng1, lat2, lng2);
  const factor = travelMode === 'walking' ? 1.25 : 1.3;
  const totalDistanceMeters = Math.round(straightDist * factor);
  const estimatedDurationSeconds = roadSeconds(totalDistanceMeters, travelMode);

  const coordinates: [number, number][] = [];
  const segments = 8;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    coordinates.push([
      lat1 + (lat2 - lat1) * t,
      lng1 + (lng2 - lng1) * t,
    ]);
  }

  const verb = MODE_VERB_VI[travelMode] || 'đi bộ';
  return {
    coordinates,
    totalDistanceMeters,
    estimatedDurationSeconds,
    travelMode,
    approximate: true,
    steps: [
      {
        instruction: `Di chuyển (${verb}) theo hướng ${targetName} (tuyến nội suy offline)`,
        distanceMeters: totalDistanceMeters,
        durationSeconds: estimatedDurationSeconds,
        maneuverType: 'depart',
      },
      {
        instruction: `Đến nơi: ${targetName}`,
        distanceMeters: 0,
        durationSeconds: 0,
        maneuverType: 'arrive',
      },
    ],
  };
}

interface BackendRouteStepDTO {
  instruction?: string;
  distance_meters?: number;
  duration_seconds?: number;
  maneuver_type?: RouteStep['maneuverType'];
}

interface BackendWalkingRouteResponse {
  coordinates?: [number, number][];
  total_distance_meters?: number;
  estimated_duration_seconds?: number;
  steps?: BackendRouteStepDTO[];
  provider?: 'tomtom' | 'osrm' | 'goong' | 'fallback';
  cached?: boolean;
  traffic_delay_seconds?: number;
  traffic_length_meters?: number;
}

function getBackendProxyBaseUrl(): string {
  if (typeof process === 'undefined' || !process.env) {
    return DEFAULT_BACKEND_URL;
  }
  const explicit = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim();
  // Trong môi trường unit test (Vitest) không cấu hình biến môi trường, bỏ qua proxy
  // để không can thiệp vào các bài test OSRM/Goong trực tiếp.
  if (!explicit && (process.env.VITEST || process.env.NODE_ENV === 'test')) {
    return '';
  }
  let base = (explicit || DEFAULT_BACKEND_URL).replace(/\/+$/, '');
  try {
    const loc = (globalThis as { location?: { hostname?: string } }).location;
    if (loc && (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1')) {
      const m = base.match(
        /^https?:\/\/(10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/
      );
      if (m) {
        base = `http://${loc.hostname}${m[2] || ':8000'}`;
      }
    }
  } catch {
    // Ignore non-browser environments
  }
  return base;
}

/** 0. Backend Routing Proxy (`POST /api/v1/routing/walking`) — ưu tiên khi máy chủ khả dụng */
async function fetchFromBackendProxy(
  origin: [number, number],
  destination: [number, number],
  targetName: string,
  targetType: 'heritage' | 'restaurant',
  targetId: string,
  travelMode: TravelMode = 'walking'
): Promise<RouteSource | null> {
  const baseUrl = getBackendProxyBaseUrl();
  if (!baseUrl) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BACKEND_PROXY_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/api/v1/routing/walking`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        origin_lat: origin[0],
        origin_lng: origin[1],
        dest_lat: destination[0],
        dest_lng: destination[1],
        target_id: targetId,
        target_name: targetName,
        target_type: targetType,
        language: 'vi',
        travel_mode: travelMode,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const data = (await response.json()) as BackendWalkingRouteResponse;
    // The proxy can return an estimate when its provider is unavailable.
    // Try the device's route providers before settling for an offline line.
    if (data?.provider === 'fallback' || !usablePath(data?.coordinates) ||
        !data.total_distance_meters || data.total_distance_meters <= 0) return null;
    const coordinates = data.coordinates;
    const steps: RouteStep[] = (data.steps || []).map((step, idx, arr) => ({
      instruction: step.instruction || `Di chuyển theo hướng ${targetName}`,
      distanceMeters: Math.max(0, Math.round(step.distance_meters ?? 0)),
      durationSeconds: Math.max(0, Math.round(step.duration_seconds ?? 0)),
      maneuverType:
        step.maneuver_type ||
        (idx === 0 ? 'depart' : idx === arr.length - 1 ? 'arrive' : 'straight'),
    }));

    return {
      coordinates,
      totalDistanceMeters: Math.round(data.total_distance_meters ?? 0),
      estimatedDurationSeconds: Math.round(data.estimated_duration_seconds || 0),
      steps,
      travelMode,
      provider: data.provider,
      trafficDelaySeconds: Math.max(0, Math.round(data.traffic_delay_seconds ?? 0)),
      trafficLengthMeters: Math.max(0, Math.round(data.traffic_length_meters ?? 0)),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function anchorRouteEndpoints(
  coordinates: [number, number][],
  origin: [number, number],
  destination: [number, number]
): [number, number][] {
  if (!coordinates.length) {
    return [origin, destination];
  }
  const anchored: [number, number][] = coordinates.map((pt) => [pt[0], pt[1]]);
  const startGap = calculateDistanceMeters(
    origin[0],
    origin[1],
    anchored[0][0],
    anchored[0][1]
  );
  if (startGap > 3 && startGap <= 500) {
    anchored.unshift([origin[0], origin[1]]);
  }
  const last = anchored[anchored.length - 1];
  const endGap = calculateDistanceMeters(
    last[0],
    last[1],
    destination[0],
    destination[1]
  );
  if (endGap > 3 && endGap <= 500) {
    anchored.push([destination[0], destination[1]]);
  }
  return anchored;
}

/**
 * Lấy lộ trình đa phương tiện (Đi bộ / Xe máy / Ô tô) từ vị trí người dùng tới di tích / quán ăn
 */
export async function fetchWalkingRoute(
  origin: [number, number],
  destination: [number, number],
  targetName: string,
  targetType: 'heritage' | 'restaurant',
  targetId: string,
  travelMode: TravelMode = 'walking'
): Promise<WalkingRouteResult> {
  const source =
    (await fetchFromBackendProxy(
      origin,
      destination,
      targetName,
      targetType,
      targetId,
      travelMode
    )) ??
    (await fetchFromFossgisFoot(origin, destination, targetName, travelMode)) ??
    (await fetchFromGoong(origin, destination, targetName, travelMode)) ??
    buildFallbackRoute(origin, destination, targetName, travelMode);

  const anchoredCoords = anchorRouteEndpoints(
    source.coordinates,
    origin,
    destination
  );

  return {
    origin,
    destination,
    targetName,
    targetType,
    targetId,
    travelMode,
    ...source,
    coordinates: anchoredCoords,
    estimatedDurationSeconds:
      source.estimatedDurationSeconds || roadSeconds(source.totalDistanceMeters, travelMode),
  };
}
