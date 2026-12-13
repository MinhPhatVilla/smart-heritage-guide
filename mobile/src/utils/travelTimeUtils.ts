import { TravelMode } from '../types/heritage';

/**
 * Urban road detour factor over straight-line Haversine distance (~1.28x in Vietnamese cities).
 */
export const ROAD_DETOUR_FACTOR = 1.28;

/** Realistic urban speeds (meters per minute) */
export const TRAVEL_SPEED_MPM: Record<TravelMode, number> = {
  walking: 75, // 4.5 km/h
  motorbike: 467, // ~28 km/h urban average
  car: 600, // ~36 km/h urban / 42 km/h highway
};

/** Maximum realistic single-leg distance (meters) per travel mode in tour planning */
export const MAX_LEG_DISTANCE_M: Record<TravelMode, number> = {
  walking: 3500, // <= 3.5 km per walking leg
  motorbike: 25000, // <= 25 km per motorbike leg
  car: 80000, // <= 80 km per car leg
};

/** Maximum fraction of total tour budget allowed for travel time */
export const MAX_TRAVEL_TIME_RATIO = 0.4;

/** Default Saigon central anchor (District 1 — Ben Thanh / Independence Palace) */
export const SAIGON_CENTER_COORDS: [number, number] = [10.7769, 106.7009];

/** If user's live GPS is farther than 15 km from all heritage sites, default to remote pre-planning */
export const REMOTE_GPS_THRESHOLD_M = 15000;

export interface TourOriginPreset {
  id: string;
  label: string;
  coords: [number, number];
}

export const TOUR_ORIGIN_PRESETS: TourOriginPreset[] = [
  { id: 'q1_center', label: 'Trung tâm Quận 1', coords: [10.7769, 106.7009] },
  { id: 'cho_lon', label: 'Chợ Lớn · Quận 5', coords: [10.754, 106.6634] },
  { id: 'ben_nha_rong', label: 'Bến Nhà Rồng · Q4', coords: [10.7683, 106.7068] },
  { id: 'binh_thanh', label: 'Bình Thạnh', coords: [10.8019, 106.6974] },
  { id: 'tan_son_nhat', label: 'Sân bay Tân Sơn Nhất', coords: [10.8185, 106.6588] },
];

export function estimateRoadDistanceMeters(straightMeters: number): number {
  if (!Number.isFinite(straightMeters) || straightMeters <= 0) return 0;
  return Math.round(straightMeters * ROAD_DETOUR_FACTOR);
}

export function estimateTravelMinutesByMode(
  straightMeters: number,
  mode: TravelMode
): number {
  if (!Number.isFinite(straightMeters) || straightMeters <= 0) return 1;
  const roadMeters = estimateRoadDistanceMeters(straightMeters);
  const speed = TRAVEL_SPEED_MPM[mode] || TRAVEL_SPEED_MPM.walking;
  return Math.max(1, Math.round(roadMeters / speed));
}

export function formatDistanceShort(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatMinutesVietnamese(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem > 0 ? `${h}g ${rem}p` : `${h} giờ`;
  }
  return `${m} phút`;
}

export interface SmartTravelDisplay {
  recommendedMode: TravelMode | null;
  minutes: number | null;
  distanceLabel: string;
  fullLabel: string;
}

/**
 * Smart distance-threshold travel time display:
 * - < 1.5 km: Đi bộ (4.5 km/h)
 * - 1.5 km – 35 km: Xe máy (28 km/h)
 * - 35 km – 150 km: Ô tô (42 km/h)
 * - > 150 km: Distance only (avoids absurd walking/motorbike estimates)
 */
export function formatSmartTravelLabel(
  straightMeters: number,
  explicitMode?: TravelMode
): SmartTravelDisplay {
  const distLabel = formatDistanceShort(straightMeters);
  if (!Number.isFinite(straightMeters) || straightMeters < 0) {
    return {
      recommendedMode: null,
      minutes: null,
      distanceLabel: '',
      fullLabel: '',
    };
  }

  if (straightMeters > 150000 && !explicitMode) {
    return {
      recommendedMode: null,
      minutes: null,
      distanceLabel: distLabel,
      fullLabel: `Cách ${distLabel}`,
    };
  }

  const mode: TravelMode =
    explicitMode ??
    (straightMeters < 1500
      ? 'walking'
      : straightMeters <= 35000
        ? 'motorbike'
        : 'car');

  const roadMeters = estimateRoadDistanceMeters(straightMeters);
  const speed =
    mode === 'car' && straightMeters > 35000 ? 700 : TRAVEL_SPEED_MPM[mode]; // ~42 km/h highway for >35km
  const mins = Math.max(1, Math.round(roadMeters / speed));
  const modeVerb =
    mode === 'walking' ? 'đi bộ' : mode === 'motorbike' ? 'xe máy' : 'ô tô';

  return {
    recommendedMode: mode,
    minutes: mins,
    distanceLabel: distLabel,
    fullLabel: `~${formatMinutesVietnamese(mins)} ${modeVerb} · ${distLabel}`,
  };
}

/**
 * Suggest a more practical travel mode if a leg distance exceeds the chosen mode's realistic limit.
 */
export function suggestPracticalModeForDistance(
  straightMeters: number,
  currentMode: TravelMode
): TravelMode | null {
  if (straightMeters <= MAX_LEG_DISTANCE_M[currentMode]) return null;
  if (straightMeters <= MAX_LEG_DISTANCE_M.motorbike) return 'motorbike';
  if (straightMeters <= MAX_LEG_DISTANCE_M.car) return 'car';
  return 'car';
}
