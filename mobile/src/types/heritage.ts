export type SupportedLanguage = 'vi' | 'en' | 'fr' | 'zh' | 'ja';

export type TravelMode = 'walking' | 'motorbike' | 'car';

export const TRAVEL_MODE_OPTIONS: Array<{
  id: TravelMode;
  label: string;
  shortLabel: string;
  verb: string;
}> = [
  { id: 'walking', label: 'Đi bộ', shortLabel: 'Đi bộ', verb: 'đi bộ' },
  { id: 'motorbike', label: 'Xe máy', shortLabel: 'Xe máy', verb: 'chạy xe máy' },
  { id: 'car', label: 'Ô tô', shortLabel: 'Ô tô', verb: 'lái ô tô' },
];

export interface LanguageMetadata {
  code: SupportedLanguage;
  label: string;
  nativeLabel: string;
  flag: string;
  bcp47: string;
}

export const SUPPORTED_LANGUAGES: LanguageMetadata[] = [
  { code: 'vi', label: 'Vietnamese', nativeLabel: 'Tiếng Việt', flag: '🇻🇳', bcp47: 'vi-VN' },
  { code: 'en', label: 'English', nativeLabel: 'English', flag: '🇬🇧', bcp47: 'en-US' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', flag: '🇫🇷', bcp47: 'fr-FR' },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文', flag: '🇨🇳', bcp47: 'zh-CN' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', flag: '🇯🇵', bcp47: 'ja-JP' },
];

export interface LocalizedContent {
  name: string;
  shortSummary: string;
  audioScript: string[];
  historicalEra: string;
  openingHours: string;
  architecturalHighlights: string[];
}

export interface DocumentaryMedia {
  id: string;
  type: 'image' | 'video';
  url: string;
  thumbnailUrl?: string;
  caption: Record<SupportedLanguage, string>;
  yearOrSource: string;
  durationLabel?: string;
}

export interface NearbyRestaurant {
  id: string;
  name: string;
  cuisine: string;
  specialtyDishes: string[];
  rating: number;
  reviewCount: number;
  priceRange: string;
  lat: number;
  lng: number;
  address: string;
  openHours: string;
  imageUrl: string;
  /** Nguồn dữ liệu: quán đặc sản biên tập (`curated`) hoặc đồng bộ từ Overture Maps (`overture`) */
  source?: 'curated' | 'overture';
  overtureId?: string;
  confidence?: number;
  mealSlots?: MealSlot[];
  priceTier?: PriceTier;
}

export type HeritageCategory =
  | 'imperial'
  | 'temple'
  | 'museum'
  | 'monument'
  | 'ancient_town';

export type GeoZoneLevel = 'country' | 'destination' | 'zone';
export type GeoAccessType = 'mainland' | 'island' | 'mountain';
export type SpaceType = 'indoor' | 'semi_indoor' | 'outdoor';
export type BestTimeSlot = 'morning' | 'midday' | 'afternoon' | 'sunset' | 'evening';
export type ExperienceTag =
  | 'history'
  | 'architecture'
  | 'museum'
  | 'spiritual'
  | 'beach_island'
  | 'nature_eco'
  | 'photo_checkin'
  | 'local_life'
  | 'nightlife';
export type OpeningPreset =
  | 'museum_split'
  | 'daytime'
  | 'temple'
  | 'always_open'
  | 'evening_only'
  | 'custom';
export type BudgetTier = 'free' | 'low' | 'medium' | 'high';
export type MealSlot = 'breakfast' | 'lunch' | 'cafe' | 'dinner';
export type PriceTier = 'budget' | 'moderate' | 'upscale';

export interface GeoZoneNode {
  id: string;
  parentId: string | null;
  path: string;
  level: GeoZoneLevel;
  labelVi: string;
  labelEn: string;
  accessType: GeoAccessType;
  center: [number, number];
}

export interface SiteTourMeta {
  destinationId: string;
  zoneId: string;
  zonePath: string;
  zoneLabelVi: string;
  accessType: GeoAccessType;
  spaceType: SpaceType;
  bestTimeSlots: BestTimeSlot[];
  experienceTags: ExperienceTag[];
  openingPreset: OpeningPreset;
  openingWindows: [number, number][];
  recommendedVisitMinutes: number;
  ticketVnd: number;
  budgetTier: BudgetTier;
}

export interface HeritageSite {
  id: string;
  city: string; // VD: "Quận 1 · TP.HCM", "Quận 5 · Chợ Lớn", "Củ Chi · TP.HCM"
  district?: string;
  lat: number;
  lng: number;
  category: HeritageCategory;
  unescoRecognized?: boolean;
  nationalSpecialMonument?: boolean;
  rating: number;
  reviewCount: number;
  ticketPrice: string;
  address?: string;
  coverImage: string;
  translations: Record<SupportedLanguage, LocalizedContent>;
  mediaGallery: DocumentaryMedia[];
  nearbyRestaurants: NearbyRestaurant[];
  /** Bộ nhãn chuẩn hóa cho Thuật toán Lập Lộ Trình & Biên tập viên */
  tourMeta?: SiteTourMeta;
}

export interface CapturedPhoto {
  id: string;
  siteId: string;
  siteName: string;
  /** Hỗ trợ cả URI tệp cục bộ (file://...) từ Expo Camera/ImagePicker và chuỗi base64 data URL */
  dataUrl: string;
  takenAt: string;
  caption: string;
  lat: number;
  lng: number;
  walkingDurationSecondsAtCapture?: number;
}

export interface VisitedSiteRecord {
  id: string;
  siteId: string;
  siteName: string;
  city: string;
  coverImage: string;
  visitedAt: string;
  walkingDurationSeconds: number;
  walkingDistanceMeters: number;
  routeCoordinates: [number, number][];
  photos: CapturedPhoto[];
  userNote: string;
  userRating: number;
  /** Phương tiện di chuyển của hành trình (mặc định 'walking') */
  travelMode?: TravelMode;
  /** Trạng thái xác thực chống gian lận từ Backend (tùy chọn, offline-first) */
  verificationStatus?: 'verified' | 'simulated' | 'flagged';
  verificationScore?: number;
  cloudJourneyId?: string;
}

export interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuverType: 'depart' | 'turn-left' | 'turn-right' | 'straight' | 'arrive';
}

export interface WalkingRouteResult {
  approximate?: boolean;
  origin: [number, number];
  destination: [number, number];
  targetName: string;
  targetType: 'heritage' | 'restaurant';
  targetId: string;
  coordinates: [number, number][];
  totalDistanceMeters: number;
  estimatedDurationSeconds: number;
  steps: RouteStep[];
  travelMode?: TravelMode;
  provider?: 'tomtom' | 'osrm' | 'goong' | 'fallback';
  trafficDelaySeconds?: number;
  trafficLengthMeters?: number;
}

export interface RankedVisitedSite {
  rank: number;
  record: VisitedSiteRecord;
  badgeTitle: string;
  effortScore: number;
}
