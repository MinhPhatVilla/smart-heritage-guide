import AsyncStorage from '@react-native-async-storage/async-storage';
import { reviewedSite, validSitePoint } from '../utils/siteCoordinates';
import {
  DocumentaryMedia,
  HeritageCategory,
  HeritageSite,
  LocalizedContent,
  NearbyRestaurant,
  SUPPORTED_LANGUAGES,
  SupportedLanguage,
} from '../types/heritage';
import {
  apiRequest,
  resolveBackendAssetUrl,
  shouldTryBackendProxy,
} from './apiClient';

export const CATALOG_OVERRIDES_STORAGE_KEY = 'shg_catalog_overrides_v1';

export interface LocalCatalogOverrides {
  upsertedSites: Record<string, HeritageSite>;
  deletedSiteIds: string[];
}

interface BackendRestaurantOut {
  id: string;
  site_id: string;
  name: string;
  cuisine: string;
  specialty_dishes?: string[];
  rating: number;
  review_count: number;
  price_range: string;
  lat: number;
  lng: number;
  address: string;
  open_hours: string;
  image_url?: string;
}

interface BackendHeritageSiteOut {
  id: string;
  city: string;
  district?: string | null;
  lat: number;
  lng: number;
  category: string;
  unesco_recognized?: boolean;
  national_special_monument?: boolean;
  rating: number;
  review_count: number;
  ticket_price?: string;
  address?: string | null;
  cover_image?: string;
  translations?: Record<string, Partial<LocalizedContent>>;
  media_gallery?: DocumentaryMedia[];
  nearby_restaurants?: BackendRestaurantOut[];
}

interface BackendSiteListResponse {
  total: number;
  items: BackendHeritageSiteOut[];
  deleted_ids?: string[];
}

const VALID_CATEGORIES = new Set<HeritageCategory>([
  'imperial',
  'temple',
  'museum',
  'monument',
  'ancient_town',
]);

function normalizeCategory(raw: string): HeritageCategory {
  return VALID_CATEGORIES.has(raw as HeritageCategory)
    ? (raw as HeritageCategory)
    : 'monument';
}

function normalizeTranslations(
  raw: Record<string, Partial<LocalizedContent>> | undefined,
  fallbackId: string
): Record<SupportedLanguage, LocalizedContent> {
  const source = raw || {};
  const viRaw = source.vi || source.en || {};
  const baseName = (viRaw.name || fallbackId).trim() || fallbackId;
  const baseSummary = (viRaw.shortSummary || '').trim();
  const baseEra = (viRaw.historicalEra || '').trim();
  const baseHours = (viRaw.openingHours || '07:30 – 17:30').trim();
  const baseHighlights = Array.isArray(viRaw.architecturalHighlights)
    ? viRaw.architecturalHighlights.filter(Boolean)
    : [];
  const baseScript = Array.isArray(viRaw.audioScript)
    ? viRaw.audioScript.filter(Boolean)
    : [];

  const result = {} as Record<SupportedLanguage, LocalizedContent>;
  for (const meta of SUPPORTED_LANGUAGES) {
    const loc = source[meta.code] || {};
    result[meta.code] = {
      name: (loc.name || baseName).trim() || baseName,
      shortSummary: (loc.shortSummary || baseSummary).trim(),
      historicalEra: (loc.historicalEra || baseEra).trim(),
      openingHours: (loc.openingHours || baseHours).trim(),
      architecturalHighlights:
        Array.isArray(loc.architecturalHighlights) &&
        loc.architecturalHighlights.length > 0
          ? loc.architecturalHighlights.filter(Boolean)
          : baseHighlights,
      audioScript:
        Array.isArray(loc.audioScript) && loc.audioScript.length > 0
          ? loc.audioScript.filter(Boolean)
          : baseScript,
    };
  }
  return result;
}

function mapBackendRestaurant(raw: BackendRestaurantOut): NearbyRestaurant {
  return {
    id: raw.id,
    name: raw.name,
    cuisine: raw.cuisine || 'Ẩm thực Việt Nam',
    specialtyDishes: Array.isArray(raw.specialty_dishes)
      ? raw.specialty_dishes.filter(Boolean)
      : [],
    rating: Number.isFinite(raw.rating) ? raw.rating : 4.5,
    reviewCount: Number.isFinite(raw.review_count) ? raw.review_count : 0,
    priceRange: raw.price_range || '',
    lat: Number(raw.lat) || 0,
    lng: Number(raw.lng) || 0,
    address: raw.address || '',
    openHours: raw.open_hours || '07:00 – 21:00',
    imageUrl: resolveBackendAssetUrl(raw.image_url) || '',
    source: 'curated',
  };
}

export function mapBackendSiteToHeritageSite(
  raw: BackendHeritageSiteOut
): HeritageSite {
  const translations = normalizeTranslations(raw.translations, raw.id);
  const cover =
    resolveBackendAssetUrl(raw.cover_image) ||
    'https://images.unsplash.com/photo-1583417319070-4a69db38a482?auto=format&fit=crop&w=1200&q=80';

  const mediaGallery: DocumentaryMedia[] =
    Array.isArray(raw.media_gallery) && raw.media_gallery.length > 0
      ? raw.media_gallery.map((m) => ({
          ...m,
          url: resolveBackendAssetUrl(m.url) || m.url,
        }))
      : [
          {
            id: `${raw.id}-img-1`,
            type: 'image',
            url: cover,
            caption: {
              vi: translations.vi.name,
              en: translations.en.name,
              fr: translations.fr.name,
              zh: translations.zh.name,
              ja: translations.ja.name,
            },
            yearOrSource: 'DiGo',
          },
        ];

  return {
    id: raw.id,
    city: raw.city || 'TP. Hồ Chí Minh',
    district: raw.district || raw.city?.split('·')[0]?.trim() || undefined,
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    category: normalizeCategory(raw.category),
    unescoRecognized: Boolean(raw.unesco_recognized),
    nationalSpecialMonument: Boolean(raw.national_special_monument),
    rating: Number.isFinite(raw.rating) ? raw.rating : 4.7,
    reviewCount: Number.isFinite(raw.review_count) ? raw.review_count : 0,
    ticketPrice: raw.ticket_price || 'Miễn phí tham quan',
    address: raw.address || undefined,
    coverImage: cover,
    translations,
    mediaGallery,
    nearbyRestaurants: Array.isArray(raw.nearby_restaurants)
      ? raw.nearby_restaurants.map(mapBackendRestaurant)
      : [],
  };
}

function emptyOverrides(): LocalCatalogOverrides {
  return { upsertedSites: {}, deletedSiteIds: [] };
}

export async function loadLocalCatalogOverrides(): Promise<LocalCatalogOverrides> {
  try {
    const raw = await AsyncStorage.getItem(CATALOG_OVERRIDES_STORAGE_KEY);
    if (!raw) return emptyOverrides();
    const parsed = JSON.parse(raw) as Partial<LocalCatalogOverrides>;
    return {
      upsertedSites:
        parsed?.upsertedSites && typeof parsed.upsertedSites === 'object'
          ? parsed.upsertedSites
          : {},
      deletedSiteIds: Array.isArray(parsed?.deletedSiteIds)
        ? parsed.deletedSiteIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return emptyOverrides();
  }
}

async function saveLocalCatalogOverrides(
  overrides: LocalCatalogOverrides
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      CATALOG_OVERRIDES_STORAGE_KEY,
      JSON.stringify(overrides)
    );
  } catch {
    // Offline-first safe ignore
  }
}

export async function persistLocalSiteUpsert(site: HeritageSite): Promise<void> {
  const current = await loadLocalCatalogOverrides();
  current.upsertedSites[site.id] = site;
  current.deletedSiteIds = current.deletedSiteIds.filter((id) => id !== site.id);
  await saveLocalCatalogOverrides(current);
}

export async function persistLocalSiteDelete(siteId: string): Promise<void> {
  const current = await loadLocalCatalogOverrides();
  delete current.upsertedSites[siteId];
  if (!current.deletedSiteIds.includes(siteId)) {
    current.deletedSiteIds.push(siteId);
  }
  await saveLocalCatalogOverrides(current);
}

function mergeRestaurantLists(
  baseList: NearbyRestaurant[],
  incomingList: NearbyRestaurant[]
): NearbyRestaurant[] {
  if (incomingList.length === 0) return baseList;
  const byId = new Map<string, NearbyRestaurant>();
  for (const r of incomingList) {
    byId.set(r.id, r);
  }
  for (const r of baseList) {
    if (!byId.has(r.id)) {
      byId.set(r.id, r);
    }
  }
  return Array.from(byId.values());
}

export async function clearLocalCatalogOverrides(): Promise<void> {
  await saveLocalCatalogOverrides(emptyOverrides());
}

export async function getLocalCatalogOverrideCounts(): Promise<{
  upsertedCount: number;
  deletedCount: number;
}> {
  const current = await loadLocalCatalogOverrides();
  return {
    upsertedCount: Object.keys(current.upsertedSites || {}).length,
    deletedCount: (current.deletedSiteIds || []).length,
  };
}

/**
 * Hợp nhất danh mục Offline (HERITAGE_SITES), dữ liệu live từ Backend (`/api/v1/sites`),
 * danh sách soft-delete từ Cloud (`cloudDeletedIds`) và thay đổi cục bộ của Admin trong AsyncStorage
 * để cả Admin & Du khách trên mọi thiết bị luôn đồng bộ chính xác (thêm / sửa / xóa).
 */
export function mergeCatalogSites(
  staticSites: HeritageSite[],
  cloudSites: HeritageSite[],
  overrides: LocalCatalogOverrides,
  cloudDeletedIds: string[] = []
): HeritageSite[] {
  const deletedSet = new Set<string>([
    ...(overrides.deletedSiteIds || []),
    ...(cloudDeletedIds || []),
  ]);
  const staticMap = new Map<string, HeritageSite>();
  for (const s of staticSites) {
    staticMap.set(s.id, s);
  }

  const mergedById = new Map<string, HeritageSite>();
  const newSiteIds: string[] = [];

  // 1. Khởi tạo từ bộ dữ liệu offline gốc
  for (const s of staticSites) {
    if (!deletedSet.has(s.id) && validSitePoint(s)) {
      mergedById.set(s.id, reviewedSite(s));
    }
  }

  // 2. Hợp nhất dữ liệu live từ Backend (di tích mới do Admin thêm sẽ xuất hiện ngay cho mọi Khách!)
  for (const raw of cloudSites) {
    if (deletedSet.has(raw.id)) continue;
    const base = mergedById.get(raw.id);
    let cloudSite = reviewedSite(raw);
    if (!validSitePoint(cloudSite)) {
      if (!base) continue;
      cloudSite = { ...raw, lat: base.lat, lng: base.lng };
    }
    if (!base) {
      newSiteIds.push(cloudSite.id);
      mergedById.set(cloudSite.id, cloudSite);
    } else {
      mergedById.set(cloudSite.id, {
        ...base,
        ...cloudSite,
        mediaGallery:
          cloudSite.mediaGallery.length > 0
            ? cloudSite.mediaGallery
            : base.mediaGallery,
        nearbyRestaurants: mergeRestaurantLists(
          base.nearbyRestaurants,
          cloudSite.nearbyRestaurants
        ),
      });
    }
  }

  // 3. Áp dụng local overrides (trường hợp Admin thêm/sửa ở Local Demo hoặc khi Offline)
  for (const [id, localSite] of Object.entries(overrides.upsertedSites || {})) {
    if (deletedSet.has(id)) continue;
    if (!staticMap.has(id) && !newSiteIds.includes(id)) {
      newSiteIds.push(id);
    }
    const previous = mergedById.get(id);
    if (validSitePoint(localSite)) mergedById.set(id, localSite);
    else if (previous) mergedById.set(id, { ...localSite, lat: previous.lat, lng: previous.lng });
  }

  // Đưa các di tích mới thêm lên đầu danh sách để dễ kiểm tra & tìm thấy ngay
  const ordered: HeritageSite[] = [];
  const seen = new Set<string>();
  for (const id of newSiteIds) {
    const item = mergedById.get(id);
    if (item && !seen.has(id)) {
      ordered.push(item);
      seen.add(id);
    }
  }
  for (const s of staticSites) {
    const item = mergedById.get(s.id);
    if (item && !seen.has(s.id)) {
      ordered.push(item);
      seen.add(s.id);
    }
  }
  return ordered;
}

/**
 * Tải danh sách di tích mới nhất từ Backend (`GET /api/v1/sites`) + bộ nhớ cục bộ
 * và hợp nhất an toàn với bộ dữ liệu offline (Offline-First).
 */
export async function fetchMergedCatalogSites(
  staticSites: HeritageSite[]
): Promise<{ sites: HeritageSite[]; fromCloud: boolean }> {
  const overrides = await loadLocalCatalogOverrides();

  if (!shouldTryBackendProxy()) {
    return {
      sites: mergeCatalogSites(staticSites, [], overrides, []),
      fromCloud: false,
    };
  }

  const res = await apiRequest<BackendSiteListResponse>('/api/v1/sites', {
    method: 'GET',
    skipAuth: true,
    timeoutMs: 8000,
  });

  if (!res.ok || !Array.isArray(res.data?.items)) {
    return {
      sites: mergeCatalogSites(staticSites, [], overrides, []),
      fromCloud: false,
    };
  }

  const cloudSites = res.data.items.map(mapBackendSiteToHeritageSite);
  const cloudDeletedIds = Array.isArray(res.data.deleted_ids)
    ? res.data.deleted_ids
    : [];
  return {
    sites: mergeCatalogSites(staticSites, cloudSites, overrides, cloudDeletedIds),
    fromCloud: true,
  };
}
