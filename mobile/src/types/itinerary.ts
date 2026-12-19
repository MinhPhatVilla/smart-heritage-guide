import { SupportedLanguage } from './heritage';

export type ItineraryPace = 'relaxed' | 'balanced' | 'packed';
export type ItineraryTransport = 'walking' | 'motorbike' | 'car' | 'transit';
export type ItineraryWeather =
  | 'clear'
  | 'cloudy'
  | 'rain'
  | 'storm'
  | 'extreme_heat';

export interface MultiDayItineraryRequest {
  numDays: number;
  zonePath: string;
  startLat: number;
  startLng: number;
  transportMode: ItineraryTransport;
  pace: ItineraryPace;
  preferredTags?: string[];
  dayStartTime?: string;
  dayEndTime?: string;
  budgetVnd?: number | null;
  includeMeals?: boolean;
  weatherByDay?: ItineraryWeather[];
  excludeVisited?: boolean;
  visitedSiteIds?: string[];
  allowIslandTransfer?: boolean;
  mustIncludeSiteIds?: string[];
  excludedSiteIds?: string[];
  trafficDelayFactor?: number;
  language?: SupportedLanguage;
}

export interface ItineraryTimelineItem {
  order: number;
  itemType: 'site' | 'meal';
  siteId: string | null;
  restaurantId: string | null;
  mealSlot: string | null;
  title: string;
  subtitle: string;
  zonePath: string;
  spaceType: string;
  lat: number;
  lng: number;
  arrivalTime: string;
  departureTime: string;
  durationMinutes: number;
  travelFromPrevMinutes: number;
  travelFromPrevMeters: number;
  detourMeters: number;
  estimatedCostVnd: number;
  score: number;
  imageUrl: string;
  reasons: string[];
}

export interface ItineraryDay {
  dayIndex: number;
  themeTitle: string;
  primaryZonePath: string;
  weatherCondition: ItineraryWeather;
  totalDistanceKm: number;
  totalTravelMinutes: number;
  totalVisitMinutes: number;
  timeline: ItineraryTimelineItem[];
}

export interface ItinerarySummary {
  totalSites: number;
  totalMeals: number;
  totalDistanceKm: number;
  estimatedTicketVnd: number;
  estimatedFoodVnd: number;
  estimatedTotalVnd: number;
  solverRuntimeMs: number;
  algorithm: string;
}

export interface MultiDayItineraryResponse {
  itineraryId: string;
  zonePath: string;
  numDays: number;
  transportMode: ItineraryTransport;
  pace: ItineraryPace;
  summary: ItinerarySummary;
  warnings: string[];
  days: ItineraryDay[];
}

export interface ItineraryReplanRequest {
  itineraryId: string;
  zonePath: string;
  numDays: number;
  currentDayIndex: number;
  currentTime: string;
  currentLat: number;
  currentLng: number;
  transportMode: ItineraryTransport;
  pace: ItineraryPace;
  preferredTags?: string[];
  dayStartTime?: string;
  dayEndTime?: string;
  budgetVnd?: number | null;
  includeMeals?: boolean;
  completedSiteIds: string[];
  lockedSiteIds: string[];
  droppedSiteIds: string[];
  forceAddSiteIds?: string[];
  plannedWeatherByDay: ItineraryWeather[];
  liveWeatherByDay: ItineraryWeather[];
  precipitationProb?: number;
  windKmh?: number;
  feelsLikeC?: number;
  trafficDelayFactor?: number;
  originalRemainingSiteIds: string[];
  originalIndoorRatio?: number;
  plannedCurrentTime?: string;
  previousSeverity?: 'info' | 'opportunity' | 'warning' | 'critical';
  language?: SupportedLanguage;
}

export interface DisruptionTrigger {
  type: string;
  title: string;
  detail: string;
}

export interface ItineraryDiffSummary {
  completedFrozenIds: string[];
  keptSiteIds: string[];
  removedSiteIds: string[];
  addedSiteIds: string[];
  indoorRatioBefore: number;
  indoorRatioAfter: number;
}

export interface ItineraryAlternative {
  strategyId: string;
  label: string;
  plan: MultiDayItineraryResponse;
}

export interface ItineraryReplanResponse {
  itineraryId: string;
  shouldNotifyUser: boolean;
  severity: 'info' | 'opportunity' | 'warning' | 'critical';
  triggers: DisruptionTrigger[];
  diffSummary: ItineraryDiffSummary;
  recommendedPlan: MultiDayItineraryResponse;
  alternatives: ItineraryAlternative[];
}

export type SavedItineraryStatus = 'planned' | 'in_progress' | 'completed';

export interface SavedItineraryRecord {
  id: string;
  title: string;
  zonePath: string;
  numDays: number;
  transportMode: ItineraryTransport;
  pace: ItineraryPace;
  presetId?: string | null;
  isActive: boolean;
  status: SavedItineraryStatus;
  completedAt?: string | null;
  coverImage?: string;
  plan: MultiDayItineraryResponse;
  completedSiteIds: string[];
  lockedSiteIds: string[];
  droppedSiteIds: string[];
  plannedWeatherByDay: ItineraryWeather[];
  createdAt: string;
  updatedAt: string;
  syncedCloud?: boolean;
}

export interface CuratedItineraryPreset {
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
  coverImage: string;
  previewImages?: string[];
  highlights: string[];
}
