import AsyncStorage from '@react-native-async-storage/async-storage';
import { zonePathMatches } from '../constants/tourTaxonomy';
import { HeritageSite, SupportedLanguage } from '../types/heritage';
import { MapHazardItem } from '../types/hazards';
import {
  CuratedItineraryPreset,
  ItineraryPace,
  ItineraryTransport,
  ItineraryWeather,
  MultiDayItineraryResponse,
  SavedItineraryRecord,
  SavedItineraryStatus,
} from '../types/itinerary';
import { apiRequest, getCachedAuthToken, shouldTryBackendProxy } from './apiClient';
import { requestMultiDayItinerary } from './itineraryPlanner';

const SAVED_ITINERARIES_STORAGE_KEY = 'shg_saved_itineraries_v1';

interface SuggestionBlueprint {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  zonePath: string;
  zoneLabel: string;
  numDays: number;
  transportMode: ItineraryTransport;
  pace: ItineraryPace;
  preferredTags: string[];
  weatherByDay: ItineraryWeather[];
  mustIncludeSiteIds?: string[];
  startLat: number;
  startLng: number;
  highlights: string[];
}

/**
 * 12 Diverse AI Suggestion Blueprints across Greater HCMC (Saigon Core · Chợ Lớn ·
 * Củ Chi · Cần Giờ · Bình Dương · Vũng Tàu · Hồ Tràm · Côn Đảo · Rainy Indoor · Nightlife).
 * Images are ALWAYS dynamically pulled from verified `allSites` cover photos (never broken links!).
 */
const SUGGESTION_BLUEPRINTS: SuggestionBlueprint[] = [
  {
    id: 'sug-saigon-classic-1d',
    title: 'Sài Gòn Kinh Điển 1 Ngày',
    subtitle: 'Dinh Độc Lập · Nhà thờ Đức Bà · Bưu điện Trung tâm · Bảo tàng',
    badge: 'Đề xuất hàng đầu',
    zonePath: 'hcm.core',
    zoneLabel: 'Trung tâm Sài Gòn',
    numDays: 1,
    transportMode: 'walking',
    pace: 'balanced',
    preferredTags: ['history', 'architecture', 'museum'],
    weatherByDay: ['clear'],
    mustIncludeSiteIds: ['dinh-doc-lap', 'buu-dien-trung-tam-sai-gon'],
    startLat: 10.7769,
    startLng: 106.6953,
    highlights: ['Đi bộ gọn Q.1', 'Đủ bữa đặc sản', 'Di sản biểu tượng'],
  },
  {
    id: 'sug-saigon-rainy-1d',
    title: 'Ngày Mưa Sài Gòn · 100% Trong Nhà',
    subtitle: 'Bảo tàng Chứng tích · Bảo tàng Mỹ thuật · Dinh Độc Lập · Cà phê cổ',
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
    highlights: ['100% có mái che', 'Nhịp độ thong thả', 'Cà phê & ẩm thực'],
  },
  {
    id: 'sug-cholon-heritage-1d',
    title: 'Dấu Ấn Chợ Lớn & Đền Chùa Cổ (1 Ngày)',
    subtitle: 'Chùa Bà Thiên Hậu · Hội quán Nghĩa An · Chợ Bình Tây · Ẩm thực Hoa',
    badge: 'Văn hóa bản địa',
    zonePath: 'hcm.core',
    zoneLabel: 'Chợ Lớn · TP.HCM',
    numDays: 1,
    transportMode: 'motorbike',
    pace: 'balanced',
    preferredTags: ['spiritual', 'local_life', 'architecture'],
    weatherByDay: ['clear'],
    startLat: 10.753,
    startLng: 106.661,
    highlights: ['Kiến trúc Hoa cổ', 'Đặc sản Chợ Lớn', 'Không gian tâm linh'],
  },
  {
    id: 'sug-saigon-cuchi-2d',
    title: '2 Ngày Sài Gòn & Địa Đạo Củ Chi',
    subtitle: 'Ngày 1: Di sản trung tâm Quận 1–3 · Ngày 2: Địa đạo Củ Chi hào hùng',
    badge: 'Lịch sử & Trải nghiệm',
    zonePath: 'hcm',
    zoneLabel: 'TP.HCM · Trung tâm + Ngoại thành',
    numDays: 2,
    transportMode: 'motorbike',
    pace: 'balanced',
    preferredTags: ['history', 'nature_eco', 'local_life'],
    weatherByDay: ['clear', 'clear'],
    mustIncludeSiteIds: ['dinh-doc-lap', 'dia-dao-cu-chi'],
    startLat: 10.7769,
    startLng: 106.6953,
    highlights: ['Di tích lịch sử lớn', 'Tự chia cụm 2 ngày', 'Đặc sản Củ Chi'],
  },
  {
    id: 'sug-vungtau-weekend-2d',
    title: 'Cuối Tuần 2 Ngày Biển & Di Tích Vũng Tàu',
    subtitle: 'Bạch Dinh · Tượng Chúa Kitô · Hải đăng · Bãi Sau · Mũi Nghinh Phong',
    badge: 'Biển & Check-in',
    zonePath: 'hcm.vung_tau',
    zoneLabel: 'Bà Rịa – Vũng Tàu',
    numDays: 2,
    transportMode: 'car',
    pace: 'balanced',
    preferredTags: ['beach_island', 'photo_checkin', 'history'],
    weatherByDay: ['clear', 'clear'],
    startLat: 10.346,
    startLng: 107.0843,
    highlights: ['Hoàng hôn trên biển', 'Bánh khọt & hải sản', '35 điểm chọn lọc'],
  },
  {
    id: 'sug-greater-hcm-3d',
    title: '3 Ngày Đại Đô Thị TP.HCM Mở Rộng',
    subtitle: 'Ngày 1: Sài Gòn · Ngày 2: Bình Dương · Ngày 3: Biển Vũng Tàu',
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
    highlights: ['3 vùng 3 sắc thái', 'Không lặp quán ăn', 'Tối ưu TOPTW+ILS'],
  },
  {
    id: 'sug-condao-island-2d',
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
    highlights: ['Tách riêng vùng đảo', 'Nhịp độ thư thái', 'Di tích quốc gia'],
  },
  {
    id: 'sug-binhduong-craft-1d',
    title: '1 Ngày Làng Nghề & Di Sản Bình Dương',
    subtitle: 'Chùa Hội Khánh · Nhà cổ Trần Văn Hổ · Làng gốm Lái Thiêu · Chùa Châu Thới',
    badge: 'Đất Thủ thanh bình',
    zonePath: 'hcm.binh_duong',
    zoneLabel: 'Khu vực Bình Dương',
    numDays: 1,
    transportMode: 'motorbike',
    pace: 'relaxed',
    preferredTags: ['spiritual', 'local_life', 'architecture'],
    weatherByDay: ['clear'],
    startLat: 10.9804,
    startLng: 106.6519,
    highlights: ['Làng nghề gốm cổ', 'Gỏi gà măng cụt', 'Ít đông đúc'],
  },
  {
    id: 'sug-saigon-photo-night-1d',
    title: 'Sài Gòn Check-in & Phố Đêm (1 Ngày)',
    subtitle: 'Nhà hát Thành phố · Bến Nhà Rồng · Phố đi bộ Nguyễn Huệ · Bến Bạch Đằng',
    badge: 'Sống ảo & Về đêm',
    zonePath: 'hcm.core',
    zoneLabel: 'Trung tâm Sài Gòn',
    numDays: 1,
    transportMode: 'walking',
    pace: 'packed',
    preferredTags: ['photo_checkin', 'nightlife', 'architecture'],
    weatherByDay: ['clear'],
    startLat: 10.7765,
    startLng: 106.703,
    highlights: ['Góc chụp cực đẹp', 'Hoàng hôn ven sông', 'Dạo đêm sôi động'],
  },
  {
    id: 'sug-hotram-eco-2d',
    title: '2 Ngày Sinh Thái Hồ Tràm – Bình Châu',
    subtitle: 'Suối nước nóng Bình Châu · Rừng Phước Bửu · Biển Hồ Cốc · Biển Hồ Tràm',
    badge: 'Chữa lành thiên nhiên',
    zonePath: 'hcm.vung_tau',
    zoneLabel: 'Hồ Tràm · Xuyên Mộc',
    numDays: 2,
    transportMode: 'car',
    pace: 'relaxed',
    preferredTags: ['nature_eco', 'beach_island', 'photo_checkin'],
    weatherByDay: ['clear', 'clear'],
    startLat: 10.5005,
    startLng: 107.4765,
    highlights: ['Rừng nguyên sinh', 'Biển xanh yên bình', 'Thư giãn khoáng nóng'],
  },
  {
    id: 'sug-cangio-eco-1d',
    title: '1 Ngày Sinh Quyển Rừng Sác Cần Giờ',
    subtitle: 'Khu Dự trữ Sinh quyển UNESCO · Đảo Khỉ · Rừng ngập mặn · Hải sản Cần Giờ',
    badge: 'UNESCO Sinh quyển',
    zonePath: 'hcm.suburban',
    zoneLabel: 'Ngoại thành Cần Giờ',
    numDays: 1,
    transportMode: 'motorbike',
    pace: 'balanced',
    preferredTags: ['nature_eco', 'history', 'beach_island'],
    weatherByDay: ['clear'],
    startLat: 10.4114,
    startLng: 106.9547,
    highlights: ['Khu dự trữ UNESCO', 'Đi ca-nô rừng ngập mặn', 'Hải sản tươi sống'],
  },
  {
    id: 'sug-grand-4d-hcm',
    title: '4 Ngày Trọn Vẹn Sài Gòn · Bình Dương · Vũng Tàu',
    subtitle: 'Hành trình chuyên sâu 4 ngày kết hợp bảo tàng, làng nghề, ẩm thực & biển',
    badge: 'Kỳ nghỉ dài ngày',
    zonePath: 'hcm',
    zoneLabel: 'Toàn TP.HCM Mở Rộng',
    numDays: 4,
    transportMode: 'car',
    pace: 'balanced',
    preferredTags: ['history', 'museum', 'beach_island', 'local_life'],
    weatherByDay: ['clear', 'clear', 'clear', 'clear'],
    startLat: 10.7769,
    startLng: 106.6953,
    highlights: ['Trải nghiệm 4 ngày', 'Không trùng điểm/quán', 'Cân bằng nghỉ dưỡng'],
  },
];

function extractVerifiedImagesFromSites(
  sites: HeritageSite[],
  zonePath: string,
  mustIds: string[] = [],
  preferredTags: string[] = [],
  offset = 0
): { coverImage: string; previewImages: string[] } {
  const pool: HeritageSite[] = [];
  const seen = new Set<string>();

  // 1. Prioritize mustIncludeSiteIds first so cover matches headline landmark
  for (const id of mustIds) {
    const found = sites.find((s) => s.id === id);
    if (found && found.coverImage && !seen.has(found.id)) {
      pool.push(found);
      seen.add(found.id);
    }
  }

  // 2. Match sites in the target zone + preferred tags
  const tagSet = new Set(preferredTags);
  const matchingZone = sites
    .filter(
      (s) =>
        s.coverImage &&
        !seen.has(s.id) &&
        zonePathMatches(s.tourMeta?.zonePath || 'hcm.core', zonePath)
    )
    .sort((a, b) => {
      const aHits = (a.tourMeta?.experienceTags || []).filter((t) =>
        tagSet.has(t)
      ).length;
      const bHits = (b.tourMeta?.experienceTags || []).filter((t) =>
        tagSet.has(t)
      ).length;
      if (bHits !== aHits) return bHits - aHits;
      return b.rating - a.rating;
    });

  if (matchingZone.length > 0 && offset > 0) {
    const shift = offset % matchingZone.length;
    pool.push(...matchingZone.slice(shift), ...matchingZone.slice(0, shift));
  } else {
    pool.push(...matchingZone);
  }

  // 3. Fallback to any site with a valid coverImage
  if (pool.length === 0) {
    pool.push(...sites.filter((s) => Boolean(s.coverImage)));
  }

  const uniqueUrls: string[] = [];
  for (const s of pool) {
    if (s.coverImage && !uniqueUrls.includes(s.coverImage)) {
      uniqueUrls.push(s.coverImage);
    }
    if (uniqueUrls.length >= 4) break;
  }

  return {
    coverImage: uniqueUrls[0] || '',
    previewImages: uniqueUrls.slice(0, 3),
  };
}

function hydrateBlueprint(
  bp: SuggestionBlueprint,
  allSites: HeritageSite[],
  offset = 0
): CuratedItineraryPreset {
  const imgs = extractVerifiedImagesFromSites(
    allSites,
    bp.zonePath,
    bp.mustIncludeSiteIds || [],
    bp.preferredTags,
    offset
  );
  return {
    ...bp,
    coverImage: imgs.coverImage,
    previewImages: imgs.previewImages,
  };
}

/**
 * Procedural fallback synthesizer: when a user has saved/completed most curated blueprints,
 * dynamically invents a brand-new itinerary suggestion from the 97-site catalog!
 */
function synthesizeFreshSuggestion(
  allSites: HeritageSite[],
  seed: number
): CuratedItineraryPreset {
  const zoneChoices = [
    { path: 'hcm.core', label: 'Trung tâm Sài Gòn', lat: 10.7769, lng: 106.6953 },
    { path: 'hcm.vung_tau', label: 'Bà Rịa – Vũng Tàu', lat: 10.346, lng: 107.0843 },
    { path: 'hcm.binh_duong', label: 'Khu vực Bình Dương', lat: 10.9804, lng: 106.6519 },
    { path: 'hcm', label: 'TP.HCM Mở Rộng', lat: 10.7769, lng: 106.6953 },
    { path: 'hcm.con_dao', label: 'Côn Đảo (Đảo)', lat: 8.6833, lng: 106.6075 },
  ];
  const themeChoices = [
    { name: 'Di sản & Kiến trúc', tags: ['history', 'architecture'] },
    { name: 'Bảo tàng & Tri thức', tags: ['museum', 'history'] },
    { name: 'Check-in & Ẩm thực', tags: ['photo_checkin', 'local_life'] },
    { name: 'Tâm linh & An yên', tags: ['spiritual', 'architecture'] },
    { name: 'Biển đảo & Sinh thái', tags: ['beach_island', 'nature_eco'] },
  ];
  const z = zoneChoices[Math.abs(seed) % zoneChoices.length];
  const th = themeChoices[Math.abs(seed * 3 + 1) % themeChoices.length];
  const days = z.path === 'hcm' ? (Math.abs(seed) % 2) + 2 : (Math.abs(seed) % 2) + 1;
  const imgs = extractVerifiedImagesFromSites(allSites, z.path, [], th.tags, seed);

  return {
    id: `sug-auto-${z.path}-${seed}`,
    title: `Gợi ý mới: ${days} Ngày ${th.name} · ${z.label}`,
    subtitle: `Lộ trình AI tự tổng hợp theo ${th.name.toLowerCase()}, kèm quán ăn ngon gần tuyến`,
    badge: 'Đề xuất mới cho bạn',
    zonePath: z.path,
    zoneLabel: z.label,
    numDays: days,
    transportMode: z.path === 'hcm.core' ? 'motorbike' : 'car',
    pace: 'balanced',
    preferredTags: th.tags,
    weatherByDay: Array.from({ length: days }, () => 'clear' as ItineraryWeather),
    startLat: z.lat,
    startLng: z.lng,
    coverImage: imgs.coverImage,
    previewImages: imgs.previewImages,
    highlights: [`${days} ngày linh hoạt`, th.name, 'Tự tối ưu TOPTW+ILS'],
  };
}

/**
 * Build a fresh dynamic list of personalized itinerary suggestions (default 6),
 * automatically excluding saved/completed suggestion IDs and elevating weather-matched picks!
 */
export function buildDynamicItinerarySuggestions(
  allSites: HeritageSite[],
  options?: {
    excludeIds?: string[];
    liveWeather?: ItineraryWeather;
    count?: number;
    seed?: number;
  }
): CuratedItineraryPreset[] {
  const count = options?.count ?? 6;
  const exclude = new Set(options?.excludeIds || []);
  const seed = options?.seed ?? 0;
  const liveW = options?.liveWeather || 'clear';

  const available = SUGGESTION_BLUEPRINTS.filter((bp) => !exclude.has(bp.id));
  // Rotate deterministically by `seed` so clicking "Đổi đề xuất mới" rotates fresh cards
  const rotated =
    available.length > 0
      ? [
          ...available.slice(seed % available.length),
          ...available.slice(0, seed % available.length),
        ]
      : [];

  // Elevate rainy-day indoor suggestions if it's currently raining/stormy!
  rotated.sort((a, b) => {
    const aRainFit =
      (liveW === 'rain' || liveW === 'storm') && a.weatherByDay[0] === 'rain'
        ? 1
        : 0;
    const bRainFit =
      (liveW === 'rain' || liveW === 'storm') && b.weatherByDay[0] === 'rain'
        ? 1
        : 0;
    return bRainFit - aRainFit;
  });

  const picked: CuratedItineraryPreset[] = rotated
    .slice(0, count)
    .map((bp, i) => hydrateBlueprint(bp, allSites, seed + i));

  let synthIdx = seed + 1;
  while (picked.length < count) {
    const synth = synthesizeFreshSuggestion(allSites, synthIdx++);
    if (!exclude.has(synth.id) && !picked.some((p) => p.id === synth.id)) {
      picked.push(synth);
    }
  }
  return picked;
}

/**
 * Pick 1 brand-new suggestion whenever the user saves or completes an itinerary!
 */
export function pickNextDynamicSuggestion(
  allSites: HeritageSite[],
  options?: {
    excludeIds?: string[];
    liveWeather?: ItineraryWeather;
    seed?: number;
  }
): CuratedItineraryPreset {
  const list = buildDynamicItinerarySuggestions(allSites, {
    ...options,
    count: 1,
  });
  return list[0];
}

// Backward-compatible export for any legacy callers/tests
export const CURATED_ITINERARY_PRESETS: CuratedItineraryPreset[] =
  SUGGESTION_BLUEPRINTS.slice(0, 6).map((bp) => ({
    ...bp,
    coverImage: '',
    previewImages: [],
  }));

export function resolvePlanCoverImage(
  plan: MultiDayItineraryResponse | null | undefined,
  allSites: HeritageSite[]
): string {
  for (const d of plan?.days || []) {
    for (const it of d?.timeline || []) {
      if (it.itemType === 'site') {
        if (it.imageUrl) return it.imageUrl;
        if (it.siteId) {
          const matched = allSites.find((s) => s.id === it.siteId);
          if (matched?.coverImage) return matched.coverImage;
        }
      }
    }
  }
  return allSites[0]?.coverImage || '';
}

interface BackendSavedItineraryDTO {
  id: string;
  title: string;
  zone_path: string;
  num_days: number;
  transport_mode: ItineraryTransport;
  pace: ItineraryPace;
  preset_id?: string | null;
  is_active: boolean;
  status?: SavedItineraryStatus;
  completed_at?: string | null;
  plan_payload: MultiDayItineraryResponse;
  completed_site_ids: string[];
  locked_site_ids: string[];
  dropped_site_ids: string[];
  planned_weather_by_day: ItineraryWeather[];
  created_at: string;
  updated_at: string;
}

function deriveStatus(
  explicit: SavedItineraryStatus | undefined,
  isActive: boolean,
  completedIds: string[],
  plan: MultiDayItineraryResponse
): SavedItineraryStatus {
  if (explicit === 'completed') return 'completed';
  const totalSites = plan?.summary?.totalSites || 0;
  if (totalSites > 0 && completedIds.length >= totalSites) return 'completed';
  if (explicit === 'in_progress' || isActive || completedIds.length > 0) {
    return 'in_progress';
  }
  return 'planned';
}

function mapDtoToSaved(dto: BackendSavedItineraryDTO): SavedItineraryRecord {
  const completedIds = Array.isArray(dto.completed_site_ids)
    ? dto.completed_site_ids
    : [];
  const status = deriveStatus(
    dto.status,
    Boolean(dto.is_active),
    completedIds,
    dto.plan_payload
  );
  return {
    id: dto.id,
    title: dto.title,
    zonePath: dto.zone_path,
    numDays: dto.num_days,
    transportMode: dto.transport_mode,
    pace: dto.pace,
    presetId: dto.preset_id ?? null,
    isActive: status === 'completed' ? false : Boolean(dto.is_active),
    status,
    completedAt: dto.completed_at ?? null,
    plan: dto.plan_payload,
    completedSiteIds: completedIds,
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
    if (!Array.isArray(parsed)) return [];
    return parsed.map((rec) => {
      const status = deriveStatus(
        rec.status,
        rec.isActive,
        rec.completedSiteIds || [],
        rec.plan
      );
      return {
        ...rec,
        status,
        isActive: status === 'completed' ? false : Boolean(rec.isActive),
      };
    });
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
    // Ignore storage write errors
  }
}

export async function listSavedItineraries(): Promise<SavedItineraryRecord[]> {
  const local = await readLocalSaved();
  const sortRecords = (arr: SavedItineraryRecord[]) =>
    [...arr].sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (a.status === 'completed' && b.status !== 'completed') return 1;
      if (a.status !== 'completed' && b.status === 'completed') return -1;
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });

  if (shouldTryBackendProxy() && getCachedAuthToken()) {
    const res = await apiRequest<{
      total: number;
      items: BackendSavedItineraryDTO[];
    }>('/api/v1/itineraries', { method: 'GET', timeoutMs: 5000 });
    if (res.ok && Array.isArray(res.data?.items)) {
      const cloud = res.data.items.map(mapDtoToSaved);
      const cloudIds = new Set(cloud.map((c) => c.id));
      const unsyncedLocal = local.filter((l) => !cloudIds.has(l.id));
      const merged = sortRecords([...cloud, ...unsyncedLocal]);
      await writeLocalSaved(merged);
      return merged;
    }
  }
  return sortRecords(local);
}

export async function saveItineraryRecord(input: {
  id?: string;
  title: string;
  plan: MultiDayItineraryResponse;
  presetId?: string | null;
  coverImage?: string;
  completedSiteIds?: string[];
  lockedSiteIds?: string[];
  droppedSiteIds?: string[];
  plannedWeatherByDay?: ItineraryWeather[];
  isActive?: boolean;
  status?: SavedItineraryStatus;
  completedAt?: string | null;
}): Promise<{ record: SavedItineraryRecord; syncedCloud: boolean }> {
  const nowIso = new Date().toISOString();
  const id =
    input.id ||
    `saved-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const completedIds = input.completedSiteIds || [];
  const status = deriveStatus(
    input.status,
    input.isActive !== false,
    completedIds,
    input.plan
  );
  const isActive = status === 'completed' ? false : input.isActive !== false;
  const completedAt =
    status === 'completed' ? input.completedAt || nowIso : null;

  const baseRecord: SavedItineraryRecord = {
    id,
    title: input.title.trim() || `Lịch trình ${input.plan.numDays} ngày`,
    zonePath: input.plan.zonePath,
    numDays: input.plan.numDays,
    transportMode: input.plan.transportMode,
    pace: input.plan.pace,
    presetId: input.presetId ?? null,
    isActive,
    status,
    completedAt,
    coverImage: input.coverImage,
    plan: input.plan,
    completedSiteIds: completedIds,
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
        status: baseRecord.status,
        completed_at: baseRecord.completedAt,
        plan_payload: baseRecord.plan,
        completed_site_ids: baseRecord.completedSiteIds,
        locked_site_ids: baseRecord.lockedSiteIds,
        dropped_site_ids: baseRecord.droppedSiteIds,
        planned_weather_by_day: baseRecord.plannedWeatherByDay,
      },
    });
    if (res.ok && res.data) {
      finalRecord = {
        ...mapDtoToSaved(res.data),
        coverImage: baseRecord.coverImage,
      };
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
    status: SavedItineraryStatus;
    completedAt: string | null;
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
  const cur = existing[idx];
  const nextPlan = patch.plan ?? cur.plan;
  const nextCompleted = patch.completedSiteIds ?? cur.completedSiteIds;
  const nextStatus = deriveStatus(
    patch.status ?? (cur.status === 'completed' && !patch.isActive ? 'completed' : undefined),
    patch.isActive ?? cur.isActive,
    nextCompleted,
    nextPlan
  );
  const nextIsActive =
    nextStatus === 'completed' ? false : (patch.isActive ?? cur.isActive);
  const nextCompletedAt =
    nextStatus === 'completed'
      ? patch.completedAt ?? cur.completedAt ?? nowIso
      : null;

  const updated: SavedItineraryRecord = {
    ...cur,
    ...patch,
    plan: nextPlan,
    completedSiteIds: nextCompleted,
    status: nextStatus,
    isActive: nextIsActive,
    completedAt: nextCompletedAt,
    updatedAt: nowIso,
  };

  const nextList = existing.map((it, i) => {
    if (i === idx) return updated;
    if (nextIsActive) return { ...it, isActive: false };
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
          is_active: updated.isActive,
          status: updated.status,
          completed_at: updated.completedAt,
          plan_payload: patch.plan,
          completed_site_ids: patch.completedSiteIds,
          locked_site_ids: patch.lockedSiteIds,
          dropped_site_ids: patch.droppedSiteIds,
          planned_weather_by_day: patch.plannedWeatherByDay,
        },
      }
    );
    if (res.ok && res.data) {
      const cloudRec = {
        ...mapDtoToSaved(res.data),
        coverImage: cur.coverImage,
      };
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
