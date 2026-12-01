export type HazardType = 'flood' | 'heavy_traffic' | 'storm' | 'road_closure';

export type HazardSeverity = 'low' | 'medium' | 'high' | 'critical';

export type HazardSource =
  | 'open_meteo_live'
  | 'gdacs_live'
  | 'tomtom_live'
  | 'admin';

export interface MapHazardItem {
  id: string;
  hazardType: HazardType;
  severity: HazardSeverity;
  title: string;
  description: string;
  zonePath: string;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  polygonCoords: [number, number][];
  source: HazardSource;
  reportCount: number;
  verified: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface CreateAdminHazardInput {
  hazardType: HazardType;
  severity: HazardSeverity;
  title: string;
  description?: string;
  centerLat: number;
  centerLng: number;
  radiusMeters?: number;
  ttlMinutes?: number;
}

export const HAZARD_SOURCE_LABELS: Record<HazardSource, string> = {
  tomtom_live: 'TomTom Traffic Realtime',
  gdacs_live: 'Cảnh báo thiên tai GDACS (LHQ)',
  open_meteo_live: 'Open-Meteo & GloFAS Realtime',
  admin: 'Admin xác nhận',
};

export const HAZARD_TYPE_META: Record<
  HazardType,
  { label: string; shortLabel: string; color: string; fillColor: string; emoji: string }
> = {
  flood: {
    label: 'Ngập lụt / Triều cường',
    shortLabel: 'Ngập lụt',
    color: '#0284C7',
    fillColor: '#0EA5E9',
    emoji: '🌊',
  },
  heavy_traffic: {
    label: 'Kẹt xe nặng',
    shortLabel: 'Kẹt xe',
    color: '#DC2626',
    fillColor: '#EF4444',
    emoji: '🚦',
  },
  storm: {
    label: 'Mưa bão / Gió giật',
    shortLabel: 'Bão / Gió lớn',
    color: '#7C3AED',
    fillColor: '#8B5CF6',
    emoji: '⛈️',
  },
  road_closure: {
    label: 'Rào chắn / Cấm đường',
    shortLabel: 'Cấm đường',
    color: '#D97706',
    fillColor: '#F59E0B',
    emoji: '🚧',
  },
};

export const HAZARD_SEVERITY_META: Record<
  HazardSeverity,
  { label: string; color: string; bg: string }
> = {
  low: { label: 'Nhẹ / Tham khảo', color: '#0369A1', bg: '#E0F2FE' },
  medium: { label: 'Trung bình', color: '#B45309', bg: '#FEF3C7' },
  high: { label: 'Nghiêm trọng', color: '#B91C1C', bg: '#FEE2E2' },
  critical: { label: 'Khẩn cấp · Né ngay', color: '#7F1D1D', bg: '#FECACA' },
};
