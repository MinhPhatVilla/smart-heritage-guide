import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CreateAdminHazardInput,
  HazardSeverity,
  HazardSource,
  HazardType,
  MapHazardItem,
  ReportCommunityHazardInput,
} from '../types/hazards';
import {
  resolveGeoZoneFromCoords,
  zonePathMatches,
} from '../constants/tourTaxonomy';
import { calculateDistanceMeters } from '../utils/geoUtils';
import { apiRequest, shouldTryBackendProxy } from './apiClient';
import { WeatherSnapshot } from './weatherService';

const LOCAL_HAZARDS_STORAGE_KEY = 'shg_local_map_hazards_v1';
const COMMUNITY_CLUSTER_RADIUS_M = 300;
const COMMUNITY_VERIFY_THRESHOLD = 2;
const DEFAULT_COMMUNITY_TTL_MS = 90 * 60 * 1000;
const DEFAULT_ADMIN_TTL_MS = 240 * 60 * 1000;

export function buildCirclePolygon(
  lat: number,
  lng: number,
  radiusMeters: number,
  steps = 20
): [number, number][] {
  const r = Math.max(50, radiusMeters);
  const latRad = (lat * Math.PI) / 180;
  const dLat = r / 111320;
  const dLng = r / Math.max(111320 * Math.cos(latRad), 1e-6);
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (2 * Math.PI * i) / steps;
    ring.push([
      Number((lng + dLng * Math.cos(angle)).toFixed(6)),
      Number((lat + dLat * Math.sin(angle)).toFixed(6)),
    ]);
  }
  ring.push([ring[0][0], ring[0][1]]);
  return ring;
}

interface CanonicalZoneDef {
  id: string;
  title: string;
  description: string;
  zonePath: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export const CANONICAL_FLOOD_PRONE_ZONES: CanonicalZoneDef[] = [
  {
    id: 'risk-flood-nguyen-huu-canh',
    title: 'Điểm trũng Nguyễn Hữu Cảnh (Bình Thạnh)',
    description:
      'Khu vực dễ ngập cục bộ khi mưa lớn hoặc triều cường sông Sài Gòn.',
    zonePath: 'hcm.core',
    lat: 10.7905,
    lng: 106.7155,
    radiusMeters: 450,
  },
  {
    id: 'risk-flood-thao-dien',
    title: 'Khu vực Quốc Hương – Thảo Điền (Thủ Đức)',
    description:
      'Đoạn đường ven sông Sài Gòn thường ngập khi mưa lớn kết hợp triều cường.',
    zonePath: 'hcm.core',
    lat: 10.8042,
    lng: 106.734,
    radiusMeters: 520,
  },
  {
    id: 'risk-flood-huynh-tan-phat',
    title: 'Tuyến Huỳnh Tấn Phát (Quận 7)',
    description: 'Trục ven sông địa hình thấp, hay ngập khi triều cường dâng cao.',
    zonePath: 'hcm.core',
    lat: 10.7335,
    lng: 106.732,
    radiusMeters: 550,
  },
  {
    id: 'risk-flood-tran-xuan-soan',
    title: 'Tuyến Trần Xuân Soạn – Kênh Tẻ (Quận 7)',
    description: 'Đường ven Kênh Tẻ dễ ngập khi triều cường và mưa kéo dài.',
    zonePath: 'hcm.core',
    lat: 10.7518,
    lng: 106.7068,
    radiusMeters: 480,
  },
  {
    id: 'risk-flood-vo-van-ngan',
    title: 'Khu vực Chợ Thủ Đức – Võ Văn Ngân',
    description:
      'Vùng trũng giao lộ Tô Ngọc Vân – Võ Văn Ngân, nước chảy xiết khi mưa to.',
    zonePath: 'hcm.core',
    lat: 10.8512,
    lng: 106.7568,
    radiusMeters: 450,
  },
  {
    id: 'risk-flood-kinh-duong-vuong',
    title: 'Kinh Dương Vương – Bến xe Miền Tây (Bình Tân)',
    description: 'Điểm trũng cửa ngõ phía Tây, dễ ứ nước khi mưa cường độ lớn.',
    zonePath: 'hcm.core',
    lat: 10.7418,
    lng: 106.6172,
    radiusMeters: 500,
  },
  {
    id: 'risk-flood-phan-huy-ich',
    title: 'Khu vực Phan Huy Ích – Quang Trung (Gò Vấp)',
    description:
      'Dễ ngập cục bộ và ùn tắc giao thông giờ cao điểm khi có mưa lớn.',
    zonePath: 'hcm.core',
    lat: 10.8342,
    lng: 106.6388,
    radiusMeters: 460,
  },
  {
    id: 'risk-flood-nguyen-van-khoi',
    title: 'Nguyễn Văn Khối – Lê Văn Thọ (Gò Vấp)',
    description: 'Đoạn đường thoát nước chậm khi mưa lớn kéo dài trên 30 phút.',
    zonePath: 'hcm.core',
    lat: 10.8448,
    lng: 106.654,
    radiusMeters: 420,
  },
  {
    id: 'risk-flood-le-van-luong',
    title: 'Tuyến Lê Văn Lương – Phước Kiển (Nhà Bè)',
    description: 'Khu vực trũng thấp ven rạch, thường ngập sâu lúc triều cường.',
    zonePath: 'hcm.core',
    lat: 10.713,
    lng: 106.7015,
    radiusMeters: 520,
  },
  {
    id: 'risk-flood-ho-hoc-lam',
    title: 'Hồ Học Lãm – Võ Văn Kiệt (Bình Tân)',
    description: 'Điểm ngập cục bộ tuyến cửa ngõ Tây Nam khi mưa lớn.',
    zonePath: 'hcm.core',
    lat: 10.7295,
    lng: 106.614,
    radiusMeters: 450,
  },
  {
    id: 'risk-flood-can-gio-tide',
    title: 'Tuyến Rừng Sác – Ven biển Cần Giờ',
    description:
      'Nguy cơ triều cường và gió giật mạnh khi mưa bão đổ bộ ven biển.',
    zonePath: 'hcm.suburban',
    lat: 10.422,
    lng: 106.948,
    radiusMeters: 900,
  },
  {
    id: 'risk-flood-bd-cho-dinh',
    title: 'Đại lộ Bình Dương – Ngã tư Chợ Đình (Thủ Dầu Một)',
    description:
      'Điểm trũng thoát nước chậm trên trục trung tâm Thủ Dầu Một khi mưa lớn.',
    zonePath: 'hcm.binh_duong',
    lat: 10.974,
    lng: 106.6585,
    radiusMeters: 460,
  },
  {
    id: 'risk-flood-bd-thuan-an',
    title: 'Ngã tư Hòa Lân – Quốc lộ 13 (Thuận An)',
    description: 'Thường ngập cục bộ kèm ùn tắc xe lớn vào giờ mưa chiều.',
    zonePath: 'hcm.binh_duong',
    lat: 10.9465,
    lng: 106.71,
    radiusMeters: 480,
  },
  {
    id: 'risk-flood-vt-30-4',
    title: 'Đường 30/4 – Nguyễn An Ninh (Vũng Tàu)',
    description: 'Đoạn thấp trũng nội đô Vũng Tàu dễ đọng nước khi mưa lớn.',
    zonePath: 'hcm.vung_tau',
    lat: 10.371,
    lng: 107.0955,
    radiusMeters: 500,
  },
  {
    id: 'risk-flood-vt-gieng-nuoc',
    title: 'Khu vực Ngã tư Giếng Nước – Lê Lợi (Vũng Tàu)',
    description: 'Dễ ngập nhẹ khi mưa to kết hợp triều dâng.',
    zonePath: 'hcm.vung_tau',
    lat: 10.3625,
    lng: 107.0785,
    radiusMeters: 420,
  },
];

export const COASTAL_STORM_ZONES: CanonicalZoneDef[] = [
  {
    id: 'risk-storm-vung-tau-coast',
    title: 'Cảnh báo giông bão ven biển Bãi Sau – Mũi Nghinh Phong',
    description:
      'Gió giật mạnh và sóng lớn — khuyến nghị tạm dừng tham quan bãi biển & hải đăng.',
    zonePath: 'hcm.vung_tau',
    lat: 10.3335,
    lng: 107.0875,
    radiusMeters: 1800,
  },
  {
    id: 'risk-storm-con-dao',
    title: 'Cảnh báo giông bão đặc khu đảo Côn Đảo',
    description:
      'Thời tiết biển nguy hiểm — có thể tạm dừng tàu cao tốc & các điểm tham quan ngoài trời.',
    zonePath: 'hcm.con_dao',
    lat: 8.686,
    lng: 106.609,
    radiusMeters: 2800,
  },
];

export interface WeatherHazardContext {
  weatherCondition: 'clear' | 'cloudy' | 'rain' | 'storm';
  rainMm: number;
  precipitationProb: number;
  windKmh: number;
}

export function extractWeatherHazardContext(
  weather: WeatherSnapshot | null | undefined
): WeatherHazardContext {
  if (!weather) {
    return {
      weatherCondition: 'clear',
      rainMm: 0,
      precipitationProb: 0,
      windKmh: 0,
    };
  }
  const kind = weather.conditionKind;
  const maxPop = Math.max(
    Number(weather.rainProbabilityPercent || 0),
    Number(weather.next3HoursRainMaxPercent || 0)
  );
  const wind = Number(weather.windSpeedKmh || 0);
  const rainMm = Math.max(
    Number(weather.precipitationMm || 0),
    kind === 'storm' ? 18 : kind === 'rain' ? 7 : 0
  );
  const weatherCondition: WeatherHazardContext['weatherCondition'] =
    kind === 'storm' || wind >= 45 || rainMm >= 15
      ? 'storm'
      : kind === 'rain' || rainMm >= 5 || maxPop >= 75
        ? 'rain'
        : kind === 'cloudy' || kind === 'partly_cloudy'
          ? 'cloudy'
          : 'clear';
  return {
    weatherCondition,
    rainMm,
    precipitationProb: maxPop,
    windKmh: wind,
  };
}

export function buildWeatherAutoHazards(params: {
  weatherCondition?: string;
  rainMm?: number;
  precipitationProb?: number;
  windKmh?: number;
  zonePath?: string | null;
  includeRiskPreview?: boolean;
}): MapHazardItem[] {
  const now = new Date();
  const expires = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const cond = (params.weatherCondition || 'clear').trim().toLowerCase();
  const rainMm = Number(params.rainMm || 0);
  const pop = Number(params.precipitationProb || 0);
  const wind = Number(params.windKmh || 0);

  const isStorm =
    cond === 'storm' || cond === 'typhoon' || wind >= 45 || rainMm >= 15;
  const isHeavyRain = isStorm || cond === 'rain' || rainMm >= 5 || pop >= 75;

  const out: MapHazardItem[] = [];
  if (isHeavyRain || params.includeRiskPreview) {
    const sev: HazardSeverity =
      isStorm || rainMm >= 12 ? 'high' : isHeavyRain ? 'medium' : 'low';
    for (const z of CANONICAL_FLOOD_PRONE_ZONES) {
      if (params.zonePath && !zonePathMatches(z.zonePath, params.zonePath)) {
        continue;
      }
      out.push({
        id: z.id,
        hazardType: 'flood',
        severity: sev,
        title: z.title,
        description: isHeavyRain
          ? z.description
          : `[Vùng trũng tham khảo] ${z.description}`,
        zonePath: z.zonePath,
        centerLat: z.lat,
        centerLng: z.lng,
        radiusMeters: z.radiusMeters,
        polygonCoords: buildCirclePolygon(z.lat, z.lng, z.radiusMeters),
        source: 'weather_auto',
        reportCount: 1,
        verified: isHeavyRain,
        createdAt: now.toISOString(),
        expiresAt: expires.toISOString(),
      });
    }
  }

  if (isStorm) {
    for (const z of COASTAL_STORM_ZONES) {
      if (params.zonePath && !zonePathMatches(z.zonePath, params.zonePath)) {
        continue;
      }
      out.push({
        id: z.id,
        hazardType: 'storm',
        severity: 'critical',
        title: z.title,
        description: z.description,
        zonePath: z.zonePath,
        centerLat: z.lat,
        centerLng: z.lng,
        radiusMeters: z.radiusMeters,
        polygonCoords: buildCirclePolygon(z.lat, z.lng, z.radiusMeters),
        source: 'weather_auto',
        reportCount: 1,
        verified: true,
        createdAt: now.toISOString(),
        expiresAt: expires.toISOString(),
      });
    }
  }

  return out;
}

interface BackendHazardDTO {
  id: string;
  hazard_type: HazardType;
  severity: HazardSeverity;
  title: string;
  description: string;
  zone_path: string;
  center_lat: number;
  center_lng: number;
  radius_meters: number;
  polygon_coords: [number, number][];
  source: HazardSource;
  report_count: number;
  verified: boolean;
  created_at: string;
  expires_at: string;
}

function mapDtoToHazard(dto: BackendHazardDTO): MapHazardItem {
  return {
    id: dto.id,
    hazardType: dto.hazard_type,
    severity: dto.severity,
    title: dto.title,
    description: dto.description || '',
    zonePath: dto.zone_path || 'hcm.core',
    centerLat: dto.center_lat,
    centerLng: dto.center_lng,
    radiusMeters: dto.radius_meters || 350,
    polygonCoords:
      Array.isArray(dto.polygon_coords) && dto.polygon_coords.length >= 4
        ? dto.polygon_coords
        : buildCirclePolygon(
            dto.center_lat,
            dto.center_lng,
            dto.radius_meters || 350
          ),
    source: dto.source,
    reportCount: dto.report_count || 1,
    verified: Boolean(dto.verified),
    createdAt: dto.created_at,
    expiresAt: dto.expires_at,
  };
}

async function readLocalStoredHazards(): Promise<MapHazardItem[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_HAZARDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MapHazardItem[];
    if (!Array.isArray(parsed)) return [];
    const nowMs = Date.now();
    return parsed.filter((h) => {
      const exp = Date.parse(h.expiresAt);
      return Number.isFinite(exp) && exp > nowMs;
    });
  } catch {
    return [];
  }
}

async function writeLocalStoredHazards(items: MapHazardItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(LOCAL_HAZARDS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage write failure in restricted environments
  }
}

export async function fetchActiveHazards(options?: {
  weather?: WeatherSnapshot | null;
  zonePath?: string | null;
  includeRiskPreview?: boolean;
}): Promise<MapHazardItem[]> {
  const ctx = extractWeatherHazardContext(options?.weather);
  const localStored = await readLocalStoredHazards();

  if (shouldTryBackendProxy()) {
    const res = await apiRequest<{ total: number; items: BackendHazardDTO[] }>(
      '/api/v1/map/hazards',
      {
        method: 'GET',
        skipAuth: true,
        timeoutMs: 4500,
        query: {
          zone_path: options?.zonePath || undefined,
          weather_condition: ctx.weatherCondition,
          rain_mm: ctx.rainMm,
          precipitation_prob: ctx.precipitationProb,
          wind_kmh: ctx.windKmh,
          include_risk_preview: options?.includeRiskPreview ? true : undefined,
        },
      }
    );
    if (res.ok && Array.isArray(res.data?.items)) {
      const serverItems = res.data.items.map(mapDtoToHazard);
      const serverIds = new Set(serverItems.map((it) => it.id));
      // Merge any unsynced local-only demo items cleanly
      const localOnly = localStored.filter(
        (it) => it.id.startsWith('haz-local-') && !serverIds.has(it.id)
      );
      return [...serverItems, ...localOnly];
    }
  }

  // Offline-first fallback: local stored Admin/Community reports + Weather-Auto risk zones
  const weatherAuto = buildWeatherAutoHazards({
    weatherCondition: ctx.weatherCondition,
    rainMm: ctx.rainMm,
    precipitationProb: ctx.precipitationProb,
    windKmh: ctx.windKmh,
    zonePath: options?.zonePath,
    includeRiskPreview: options?.includeRiskPreview,
  });

  const filteredLocal = options?.zonePath
    ? localStored.filter((it) => zonePathMatches(it.zonePath, options.zonePath))
    : localStored;

  return [...filteredLocal, ...weatherAuto];
}

export async function reportCommunityHazard(
  input: ReportCommunityHazardInput
): Promise<{ item: MapHazardItem; syncedCloud: boolean }> {
  if (shouldTryBackendProxy()) {
    const res = await apiRequest<BackendHazardDTO>('/api/v1/map/hazards/report', {
      method: 'POST',
      timeoutMs: 5000,
      body: {
        hazard_type: input.hazardType,
        severity: input.severity,
        center_lat: input.centerLat,
        center_lng: input.centerLng,
        title: input.title,
        description: input.description || '',
        radius_meters: input.radiusMeters || 300,
      },
    });
    if (res.ok && res.data) {
      return { item: mapDtoToHazard(res.data), syncedCloud: true };
    }
  }

  // Offline-first local clustering fallback (300m radius -> auto-verified at >=2)
  const existing = await readLocalStoredHazards();
  const now = new Date();
  const expires = new Date(now.getTime() + DEFAULT_COMMUNITY_TTL_MS);

  for (let i = 0; i < existing.length; i++) {
    const cur = existing[i];
    if (cur.source === 'community' && cur.hazardType === input.hazardType) {
      const dist = calculateDistanceMeters(
        input.centerLat,
        input.centerLng,
        cur.centerLat,
        cur.centerLng
      );
      if (dist <= COMMUNITY_CLUSTER_RADIUS_M) {
        const nextCount = cur.reportCount + 1;
        const updated: MapHazardItem = {
          ...cur,
          reportCount: nextCount,
          verified: nextCount >= COMMUNITY_VERIFY_THRESHOLD,
          expiresAt: expires.toISOString(),
        };
        existing[i] = updated;
        await writeLocalStoredHazards(existing);
        return { item: updated, syncedCloud: false };
      }
    }
  }

  const geo = resolveGeoZoneFromCoords(input.centerLat, input.centerLng);
  const radius = Math.max(120, Math.min(1500, input.radiusMeters || 300));
  const defaultTitles: Record<HazardType, string> = {
    flood: `Báo ngập lụt (${geo.zoneLabelVi})`,
    heavy_traffic: `Báo kẹt xe nặng (${geo.zoneLabelVi})`,
    storm: `Báo mưa bão / gió giật (${geo.zoneLabelVi})`,
    road_closure: `Báo rào chắn / cấm đường (${geo.zoneLabelVi})`,
  };
  const created: MapHazardItem = {
    id: `haz-local-comm-${Date.now().toString(36)}`,
    hazardType: input.hazardType,
    severity: input.severity,
    title: input.title?.trim() || defaultTitles[input.hazardType],
    description:
      input.description?.trim() ||
      'Được báo cáo trực tiếp bởi người dùng trên bản đồ.',
    zonePath: geo.zonePath,
    centerLat: input.centerLat,
    centerLng: input.centerLng,
    radiusMeters: radius,
    polygonCoords: buildCirclePolygon(input.centerLat, input.centerLng, radius),
    source: 'community',
    reportCount: 1,
    verified: false,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
  };
  await writeLocalStoredHazards([created, ...existing]);
  return { item: created, syncedCloud: false };
}

export async function adminCreateHazard(
  input: CreateAdminHazardInput
): Promise<{ item: MapHazardItem; syncedCloud: boolean }> {
  if (shouldTryBackendProxy()) {
    const res = await apiRequest<BackendHazardDTO>('/api/v1/admin/hazards', {
      method: 'POST',
      timeoutMs: 5000,
      body: {
        hazard_type: input.hazardType,
        severity: input.severity,
        title: input.title,
        description: input.description || '',
        center_lat: input.centerLat,
        center_lng: input.centerLng,
        radius_meters: input.radiusMeters || 400,
        ttl_minutes: input.ttlMinutes || 240,
      },
    });
    if (res.ok && res.data) {
      return { item: mapDtoToHazard(res.data), syncedCloud: true };
    }
  }

  const existing = await readLocalStoredHazards();
  const now = new Date();
  const ttlMs = (input.ttlMinutes || 240) * 60 * 1000 || DEFAULT_ADMIN_TTL_MS;
  const geo = resolveGeoZoneFromCoords(input.centerLat, input.centerLng);
  const radius = Math.max(100, Math.min(5000, input.radiusMeters || 400));
  const created: MapHazardItem = {
    id: `haz-local-admin-${Date.now().toString(36)}`,
    hazardType: input.hazardType,
    severity: input.severity,
    title: input.title.trim(),
    description: input.description?.trim() || '',
    zonePath: geo.zonePath,
    centerLat: input.centerLat,
    centerLng: input.centerLng,
    radiusMeters: radius,
    polygonCoords: buildCirclePolygon(input.centerLat, input.centerLng, radius),
    source: 'admin',
    reportCount: 1,
    verified: true,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
  };
  await writeLocalStoredHazards([created, ...existing]);
  return { item: created, syncedCloud: false };
}

export async function adminDeleteHazard(
  hazardId: string
): Promise<{ ok: boolean; syncedCloud: boolean }> {
  let syncedCloud = false;
  if (shouldTryBackendProxy() && !hazardId.startsWith('haz-local-')) {
    const res = await apiRequest<{ deactivated: boolean }>(
      `/api/v1/admin/hazards/${encodeURIComponent(hazardId)}`,
      { method: 'DELETE', timeoutMs: 5000 }
    );
    if (res.ok) syncedCloud = true;
  }
  const existing = await readLocalStoredHazards();
  const next = existing.filter((it) => it.id !== hazardId);
  if (next.length !== existing.length) {
    await writeLocalStoredHazards(next);
  }
  return { ok: true, syncedCloud };
}

/**
 * Checks whether an active `[lat, lng][]` route intersects any active map hazards.
 * Shared directly by MapExplorer live alert banner & the upcoming Itinerary Re-Plan engine.
 */
export function findHazardsOnRoute(
  coordinates: [number, number][],
  hazards: MapHazardItem[]
): MapHazardItem[] {
  if (!coordinates?.length || !hazards?.length) return [];
  const step = Math.max(1, Math.floor(coordinates.length / 60));
  const sampled: [number, number][] = [];
  for (let i = 0; i < coordinates.length; i += step) {
    sampled.push(coordinates[i]);
  }
  const last = coordinates[coordinates.length - 1];
  if (sampled[sampled.length - 1] !== last) sampled.push(last);

  const hits: MapHazardItem[] = [];
  for (const h of hazards) {
    for (const pt of sampled) {
      const dist = calculateDistanceMeters(pt[0], pt[1], h.centerLat, h.centerLng);
      if (dist <= h.radiusMeters) {
        hits.push(h);
        break;
      }
    }
  }
  return hits;
}
