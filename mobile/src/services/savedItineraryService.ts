import AsyncStorage from '@react-native-async-storage/async-storage';
import { HeritageSite, SupportedLanguage } from '../types/heritage';
import { MapHazardItem } from '../types/hazards';
import {
  CuratedItineraryPreset,
  ItineraryPace,
  ItineraryTransport,
  ItineraryWeather,
  MultiDayItineraryResponse,
  SavedItineraryRecord,
} from '../types/itinerary';
import { apiRequest, getCachedAuthToken, shouldTryBackendProxy } from './apiClient';
import { requestMultiDayItinerary } from './itineraryPlanner';

const SAVED_ITINERARIES_STORAGE_KEY = 'shg_saved_itineraries_v1';

/**
 * 6 Curated Ready-Made Itinerary Templates across Greater HCMC
 * (Saigon Core · Cu Chi · Binh Duong · Vung Tau · Con Dao · Rainy-Day Indoor).
 */
export const CURATED_ITINERARY_PRESETS: CuratedItineraryPreset[] = [
  {
    id: 'preset-saigon-classic-1d',
    title: 'Sài Gòn Kinh Điển 1 Ngày',
    subtitle: 'Dinh Độc Lập · Nhà thờ Đức Bà · Bưu điện · Bảo tàng · Phố đi bộ',
    badge: 'Phổ biến nhất',
    zonePath: 'hcm.core',
    zoneLabel: 'Trung tâm Sài Gòn',
    numDays: 1,
    transportMode: 'walking',
    pace: 'balanced',
    preferredTags: ['history', 'architecture', 'museum'],
    weatherByDay: ['clear'],
    mustIncludeSiteIds: ['dinh-doc-lap', 'buu-dien-trung-tam'],
    startLat: 10.7769,
    startLng: 106.6953,
    coverImage:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Reunification_Palace%2C_Ho_Chi_Minh_City%2C_Vietnam.jpg/800px-Reunification_Palace%2C_Ho_Chi_Minh_City%2C_Vietnam.jpg',
    highlights: ['Đi bộ gọn Q.1', 'Đủ 3 bữa đặc sản', 'Di sản biểu tượng'],
  },
  {
    id: 'preset-saigon-rainy-1d',
    title: 'Sài Gòn Ngày Mưa · 100% Trong Nhà',
    subtitle: 'Bảo tàng Chứng tích · Bảo tàng Mỹ thuật · Dinh Độc Lập · Cà phê vợt',
    badge: 'Tránh mưa 100%',
    zonePath: 'hcm.core',
    zoneLabel: 'Trung tâm Sài Gòn',
    numDays: 1,
    transportMode: 'car',
    pace: 'relaxed',
    preferredTags: ['museum', 'history', 'architecture'],
    weatherByDay: ['rain'],
    mustIncludeSiteIds: ['bao-tang-chung-tich-chien-tranh', 'dinh-doc-lap'],
    startLat: 10.7769,
    startLng: 106.6953,
    coverImage:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/Ho_Chi_Minh_City_Museum_of_Fine_Arts_2022.jpg/800px-Ho_Chi_Minh_City_Museum_of_Fine_Arts_2022.jpg',
    highlights: ['100% có mái che', 'Nhịp độ thong thả', 'Cà phê & ẩm thực ngon'],
  },
  {
    id: 'preset-saigon-cuchi-2d',
    title: '2 Ngày Sài Gòn & Ngoại thành Lịch sử',
    subtitle: 'Ngày 1: Di sản trung tâm Quận 1–3 · Ngày 2: Địa đạo Củ Chi / Cần Giờ',
    badge: 'Di sản & Trải nghiệm',
    zonePath: 'hcm',
    zoneLabel: 'TP.HCM (Trung tâm + Ngoại thành)',
    numDays: 2,
    transportMode: 'motorbike',
    pace: 'balanced',
    preferredTags: ['history', 'nature_eco', 'local_life'],
    weatherByDay: ['clear', 'clear'],
    mustIncludeSiteIds: ['dinh-doc-lap', 'dia-dao-cu-chi'],
    startLat: 10.7769,
    startLng: 106.6953,
    coverImage:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e2/Cu_Chi_Tunnels_-_entrace.jpg/800px-Cu_Chi_Tunnels_-_entrace.jpg',
    highlights: ['Lịch sử hào hùng', 'Tự chia cụm 2 ngày', 'Đặc sản địa phương'],
  },
  {
    id: 'preset-vungtau-weekend-2d',
    title: 'Cuối Tuần 2 Ngày Biển & Di Tích Vũng Tàu',
    subtitle: 'Bạch Dinh · Tượng Chúa Kitô · Hải đăng · Bãi Sau · Mũi Nghinh Phong',
    badge: 'Nghỉ dưỡng cuối tuần',
    zonePath: 'hcm.vung_tau',
    zoneLabel: 'Bà Rịa – Vũng Tàu',
    numDays: 2,
    transportMode: 'car',
    pace: 'balanced',
    preferredTags: ['beach_island', 'photo_checkin', 'history'],
    weatherByDay: ['clear', 'clear'],
    startLat: 10.346,
    startLng: 107.0843,
    coverImage:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Vung_Tau_Lighthouse.jpg/800px-Vung_Tau_Lighthouse.jpg',
    highlights: ['Ngắm hoàng hôn biển', 'Hải sản & bánh khọt', '35 điểm chọn lọc'],
  },
  {
    id: 'preset-greater-hcm-3d',
    title: '3 Ngày Đại Đô Thị TP.HCM Mở Rộng',
    subtitle: 'Ngày 1: Sài Gòn · Ngày 2: Bình Dương / Làng nghề · Ngày 3: Biển Vũng Tàu',
    badge: 'Khám phá toàn diện',
    zonePath: 'hcm',
    zoneLabel: 'Toàn TP.HCM Mở Rộng',
    numDays: 3,
    transportMode: 'car',
    pace: 'balanced',
    preferredTags: ['history', 'architecture', 'beach_island', 'spiritual'],
    weatherByDay: ['clear', 'clear', 'clear'],
    startLat: 10.7769,
    startLng: 106.6953,
    coverImage:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1d/Saigon_Central_Post_Office_2022.jpg/800px-Saigon_Central_Post_Office_2022.jpg',
    highlights: ['3 vùng 3 sắc thái', 'Không lặp quán ăn', 'Tối ưu bằng TOPTW+ILS'],
  },
  {
    id: 'preset-condao-island-2d',
    title: '2 Ngày Côn Đảo Tâm Linh & Biển Đảo',
    subtitle: 'Nhà tù Côn Đảo · Nghĩa trang Hàng Dương · Vườn Quốc gia · Bãi Đầm Trầu',
    badge: 'Đặc khu đảo',
    zonePath: 'hcm.con_dao',
    zoneLabel: 'Côn Đảo (Đảo)',
    numDays: 2,
    transportMode: 'motorbike',
    pace: 'relaxed',
    preferredTags: ['spiritual', 'history', 'beach_island', 'nature_eco'],
    weatherByDay: ['clear', 'clear'],
    startLat: 8.6833,
    startLng: 106.6075,
    coverImage:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/45/Con_Dao_Island_Vietnam.jpg/800px-Con_Dao_Island_Vietnam.jpg',
    highlights: ['Tách riêng vùng đảo', 'Nhịp độ thư thái', 'Di tích quốc gia đặc biệt'],
  },
];

interface BackendSavedItineraryDTO {
  id: string;
  title: string;
  zone_path: string;
  num_days: number;
  transport_mode: ItineraryTransport;
  pace: ItineraryPace;
  preset_id?: string | null;
  is_active: boolean;
  plan_payload: MultiDayItineraryResponse;
  completed_site_ids: string[];
  locked_site_ids: string[];
  dropped_site_ids: string[];
  planned_weather_by_day: ItineraryWeather[];
  created_at: string;
  updated_at: string;
}

function mapDtoToSaved(dto: BackendSavedItineraryDTO): SavedItineraryRecord {
  return {
    id: dto.id,
    title: dto.title,
    zonePath: dto.zone_path,
    numDays: dto.num_days,
    transportMode: dto.transport_mode,
    pace: dto.pace,
    presetId: dto.preset_id ?? null,
    isActive: Boolean(dto.is_active),
    plan: dto.plan_payload,
    completedSiteIds: Array.isArray(dto.completed_site_ids)
      ? dto.completed_site_ids
      : [],
    lockedSiteIds: Array.isArray(dto.locked_site_ids) ? dto.locked_site_ids : [],
    droppedSiteIds: Array.isArray(dto.dropped_site_ids)
      ? dto.dropped_site_ids
      : [],
    plannedWeatherByDay: Array.isArray(dto.planned_weather_by_day)
      ? dto.planned_weather_by_day
      : [],
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
    syncedCloud: true,
  };
}

async function readLocalSaved(): Promise<SavedItineraryRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_ITINERARIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedItineraryRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeLocalSaved(items: SavedItineraryRecord[]): Promise<void> {
  try {
    await AsyncStorage.setItem(
      SAVED_ITINERARIES_STORAGE_KEY,
      JSON.stringify(items)
    );
  } catch {
    // Ignore storage write errors in restricted runtimes
  }
}

export async function listSavedItineraries(): Promise<SavedItineraryRecord[]> {
  const local = await readLocalSaved();
  if (shouldTryBackendProxy() && getCachedAuthToken()) {
    const res = await apiRequest<{
      total: number;
      items: BackendSavedItineraryDTO[];
    }>('/api/v1/itineraries', { method: 'GET', timeoutMs: 5000 });
    if (res.ok && Array.isArray(res.data?.items)) {
      const cloud = res.data.items.map(mapDtoToSaved);
      const cloudIds = new Set(cloud.map((c) => c.id));
      const unsyncedLocal = local.filter((l) => !cloudIds.has(l.id));
      const merged = [...cloud, ...unsyncedLocal].sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });
      await writeLocalSaved(merged);
      return merged;
    }
  }
  return [...local].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

export async function saveItineraryRecord(input: {
  id?: string;
  title: string;
  plan: MultiDayItineraryResponse;
  presetId?: string | null;
  completedSiteIds?: string[];
  lockedSiteIds?: string[];
  droppedSiteIds?: string[];
  plannedWeatherByDay?: ItineraryWeather[];
  isActive?: boolean;
}): Promise<{ record: SavedItineraryRecord; syncedCloud: boolean }> {
  const nowIso = new Date().toISOString();
  const id = input.id || `saved-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const isActive = input.isActive !== false;

  const baseRecord: SavedItineraryRecord = {
    id,
    title: input.title.trim() || `Lịch trình ${input.plan.numDays} ngày`,
    zonePath: input.plan.zonePath,
    numDays: input.plan.numDays,
    transportMode: input.plan.transportMode,
    pace: input.plan.pace,
    presetId: input.presetId ?? null,
    isActive,
    plan: input.plan,
    completedSiteIds: input.completedSiteIds || [],
    lockedSiteIds: input.lockedSiteIds || [],
    droppedSiteIds: input.droppedSiteIds || [],
    plannedWeatherByDay:
      input.plannedWeatherByDay ||
      input.plan.days.map((d) => d.weatherCondition),
    createdAt: nowIso,
    updatedAt: nowIso,
    syncedCloud: false,
  };

  let syncedCloud = false;
  let finalRecord = baseRecord;

  if (shouldTryBackendProxy() && getCachedAuthToken()) {
    const res = await apiRequest<BackendSavedItineraryDTO>('/api/v1/itineraries', {
      method: 'POST',
      timeoutMs: 6000,
      body: {
        id: baseRecord.id,
        title: baseRecord.title,
        zone_path: baseRecord.zonePath,
        num_days: baseRecord.numDays,
        transport_mode: baseRecord.transportMode,
        pace: baseRecord.pace,
        preset_id: baseRecord.presetId,
        is_active: baseRecord.isActive,
        plan_payload: baseRecord.plan,
        completed_site_ids: baseRecord.completedSiteIds,
        locked_site_ids: baseRecord.lockedSiteIds,
        dropped_site_ids: baseRecord.droppedSiteIds,
        planned_weather_by_day: baseRecord.plannedWeatherByDay,
      },
    });
    if (res.ok && res.data) {
      finalRecord = mapDtoToSaved(res.data);
      syncedCloud = true;
    }
  }

  const existing = await readLocalSaved();
  const updatedList = existing
    .filter((item) => item.id !== finalRecord.id)
    .map((item) => (isActive ? { ...item, isActive: false } : item));
  await writeLocalSaved([finalRecord, ...updatedList]);
  return { record: finalRecord, syncedCloud };
}

export async function updateSavedItineraryRecord(
  id: string,
  patch: Partial<{
    title: string;
    isActive: boolean;
    plan: MultiDayItineraryResponse;
    completedSiteIds: string[];
    lockedSiteIds: string[];
    droppedSiteIds: string[];
    plannedWeatherByDay: ItineraryWeather[];
  }>
): Promise<SavedItineraryRecord | null> {
  const existing = await readLocalSaved();
  const idx = existing.findIndex((it) => it.id === id);
  if (idx === -1) return null;

  const nowIso = new Date().toISOString();
  const updated: SavedItineraryRecord = {
    ...existing[idx],
    ...patch,
    updatedAt: nowIso,
  };

  const nextList = existing.map((it, i) => {
    if (i === idx) return updated;
    if (patch.isActive === true) return { ...it, isActive: false };
    return it;
  });
  await writeLocalSaved(nextList);

  if (shouldTryBackendProxy() && getCachedAuthToken()) {
    const res = await apiRequest<BackendSavedItineraryDTO>(
      `/api/v1/itineraries/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        timeoutMs: 5000,
        body: {
          title: patch.title,
          is_active: patch.isActive,
          plan_payload: patch.plan,
          completed_site_ids: patch.completedSiteIds,
          locked_site_ids: patch.lockedSiteIds,
          dropped_site_ids: patch.droppedSiteIds,
          planned_weather_by_day: patch.plannedWeatherByDay,
        },
      }
    );
    if (res.ok && res.data) {
      const cloudRec = mapDtoToSaved(res.data);
      const syncedList = nextList.map((it) => (it.id === id ? cloudRec : it));
      await writeLocalSaved(syncedList);
      return cloudRec;
    }
  }
  return updated;
}

export async function deleteSavedItineraryRecord(id: string): Promise<void> {
  const existing = await readLocalSaved();
  await writeLocalSaved(existing.filter((it) => it.id !== id));
  if (shouldTryBackendProxy() && getCachedAuthToken()) {
    await apiRequest<{ deleted: boolean }>(
      `/api/v1/itineraries/${encodeURIComponent(id)}`,
      { method: 'DELETE', timeoutMs: 5000 }
    );
  }
}

export async function generatePlanFromPreset(
  preset: CuratedItineraryPreset,
  allSites: HeritageSite[],
  activeHazards: MapHazardItem[] = [],
  language: SupportedLanguage = 'vi'
): Promise<{ plan: MultiDayItineraryResponse; fromBackend: boolean }> {
  return requestMultiDayItinerary(
    {
      numDays: preset.numDays,
      zonePath: preset.zonePath,
      startLat: preset.startLat,
      startLng: preset.startLng,
      transportMode: preset.transportMode,
      pace: preset.pace,
      preferredTags: preset.preferredTags,
      weatherByDay: preset.weatherByDay,
      mustIncludeSiteIds: preset.mustIncludeSiteIds || [],
      includeMeals: true,
      allowIslandTransfer: preset.zonePath === 'hcm.con_dao',
      language,
    },
    allSites,
    activeHazards
  );
}
