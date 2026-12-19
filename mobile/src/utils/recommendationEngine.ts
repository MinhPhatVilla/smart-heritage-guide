import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  HeritageCategory,
  HeritageSite,
  SupportedLanguage,
  VisitedSiteRecord,
} from '../types/heritage';
import {
  DailyWeatherForecast,
  WeatherContextPayload,
  WeatherSeverity,
  findBestClearDay,
} from '../services/weatherService';
import { TourPlanResponse, TourStopItem, VenueType } from '../services/aiService';
import type { MapHazardItem } from '../types/hazards';
import {
  MAX_LEG_DISTANCE_M,
  MAX_TRAVEL_TIME_RATIO,
  estimateTravelMinutesByMode,
} from './travelTimeUtils';

const SAVED_TOURS_STORAGE_KEY = 'smart_heritage_saved_tours_v1';

const INDOOR_KEYWORDS = [
  'bảo tàng',
  'museum',
  'nhà hát',
  'opera',
  'bưu điện',
  'post office',
  'thư viện',
  'library',
  'triển lãm',
  'gallery',
  'phòng trưng bày',
  'biệt động',
  'nhà lưu niệm',
];

const OUTDOOR_KEYWORDS = [
  'công viên',
  'park',
  'tượng đài',
  'bến cảng',
  'bến bạch đằng',
  'phố đi bộ',
  'rừng',
  'sinh quyển',
  'bãi biển',
  'bãi đầm',
  'địa đạo',
  'vườn quốc gia',
  'cầu',
  'quảng trường',
  'chợ nổi',
];

export function classifySiteVenueType(site: Pick<HeritageSite, 'category' | 'translations'>): VenueType {
  const cat = String(site.category || '').toLowerCase();
  const viName = (site.translations?.vi?.name || '').toLowerCase();
  const enName = (site.translations?.en?.name || '').toLowerCase();
  const text = `${viName} ${enName}`;

  if (cat === 'museum' || INDOOR_KEYWORDS.some((kw) => text.includes(kw))) {
    return 'indoor';
  }
  if (cat === 'ancient_town' || OUTDOOR_KEYWORDS.some((kw) => text.includes(kw))) {
    return 'outdoor';
  }
  if (cat === 'imperial' || cat === 'temple') {
    return 'mixed';
  }
  return cat === 'monument' ? 'outdoor' : 'mixed';
}

export function venueTypeLabelVi(venueType: VenueType): string {
  if (venueType === 'indoor') return 'TRONG NHÀ';
  if (venueType === 'outdoor') return 'NGOÀI TRỜI';
  return 'BÁN NGOÀI TRỜI';
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function tokenize(text: string): Set<string> {
  const cleaned = (text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return new Set(cleaned.split(/\s+/).filter((t) => t.length >= 3));
}

export interface PersonalizedRecommendationItem {
  site: HeritageSite;
  venueType: VenueType;
  distanceMeters: number;
  score: number;
  breakdown: {
    distance: number;
    novelty: number;
    similarity: number;
    rating: number;
    status: number;
    weather: number;
  };
  primaryReason: string;
  reasons: string[];
  similarToName?: string;
}

export interface PersonalizedRecommendationResult {
  items: PersonalizedRecommendationItem[];
  weatherAdapted: boolean;
  weatherSeverity: WeatherSeverity;
  headlineReason: string;
  basedOnVisitedNames: string[];
}

export function computeAdaptiveUserWeights(params: {
  indoorMode: boolean;
  visitedCount?: number;
  preferredCount?: number;
  avgJourneyDistanceM?: number | null;
}): { dist: number; nov: number; sim: number; rat: number; sta: number; wea: number } {
  const {
    indoorMode,
    visitedCount = 0,
    preferredCount = 0,
    avgJourneyDistanceM = null,
  } = params;
  const w = indoorMode
    ? { dist: 0.18, nov: 0.18, sim: 0.18, rat: 0.12, sta: 0.06, wea: 0.28 }
    : { dist: 0.24, nov: 0.22, sim: 0.22, rat: 0.14, sta: 0.08, wea: 0.1 };

  if (visitedCount >= 3) {
    const boost = Math.min(0.05, 0.015 * (visitedCount - 1));
    w.sim += boost;
    w.nov += boost * 0.4;
    w.dist = Math.max(0.08, w.dist - boost * 0.8);
    w.rat = Math.max(0.06, w.rat - boost * 0.6);
  } else if (preferredCount >= 2) {
    w.sim += 0.03;
    w.dist = Math.max(0.1, w.dist - 0.03);
  }

  if (avgJourneyDistanceM !== null && avgJourneyDistanceM >= 5000) {
    const shift = Math.min(0.06, (avgJourneyDistanceM - 4000) / 100000 + 0.03);
    w.dist = Math.max(0.08, w.dist - shift);
    w.rat += shift * 0.6;
    w.sim += shift * 0.4;
  }

  const total = w.dist + w.nov + w.sim + w.rat + w.sta + w.wea;
  if (total > 0) {
    w.dist = Number((w.dist / total).toFixed(4));
    w.nov = Number((w.nov / total).toFixed(4));
    w.sim = Number((w.sim / total).toFixed(4));
    w.rat = Number((w.rat / total).toFixed(4));
    w.sta = Number((w.sta / total).toFixed(4));
    w.wea = Number((w.wea / total).toFixed(4));
  }
  return w;
}

function computeSiteHazardPenalty(
  lat: number,
  lng: number,
  activeHazards?: MapHazardItem[]
): { mult: number; title: string | null } {
  if (!activeHazards || activeHazards.length === 0) {
    return { mult: 1.0, title: null };
  }
  let worstMult = 1.0;
  let worstTitle: string | null = null;
  for (const hz of activeHazards) {
    const dist = haversineMeters(lat, lng, hz.centerLat, hz.centerLng);
    if (dist <= (hz.radiusMeters || 600)) {
      const t = hz.hazardType;
      const sev = hz.severity;
      let mult = 0.85;
      if (t === 'flood' || t === 'storm' || t === 'road_closure') {
        mult = sev === 'high' || sev === 'critical' ? 0.25 : sev === 'medium' ? 0.55 : 0.8;
      } else if (t === 'heavy_traffic') {
        mult = sev === 'high' || sev === 'critical' ? 0.72 : 0.88;
      }
      if (mult < worstMult) {
        worstMult = mult;
        worstTitle = hz.title || t;
      }
    }
  }
  return { mult: worstMult, title: worstTitle };
}

export function mmrRerankSites(
  scoredItems: PersonalizedRecommendationItem[],
  maxResults: number,
  lambdaRel = 0.78
): PersonalizedRecommendationItem[] {
  if (scoredItems.length <= 2 || maxResults <= 1) {
    return scoredItems.slice(0, maxResults);
  }
  const lam = Math.max(0.5, Math.min(1.0, lambdaRel));
  const pool = scoredItems.slice(0, Math.max(maxResults * 3, 18));
  const selected: PersonalizedRecommendationItem[] = [pool.shift()!];

  while (pool.length > 0 && selected.length < maxResults) {
    let bestIdx = 0;
    let bestMmr = -1e9;
    for (let idx = 0; idx < pool.length; idx++) {
      const cand = pool[idx];
      let maxSim = 0;
      for (const prev of selected) {
        const sameCat = cand.site.category === prev.site.category ? 1.0 : 0.0;
        const sameDist =
          cand.site.district && prev.site.district && cand.site.district === prev.site.district
            ? 1.0
            : 0.0;
        const dM = haversineMeters(cand.site.lat, cand.site.lng, prev.site.lat, prev.site.lng);
        const spatialSim = Math.exp(-dM / 500);
        const sim = 0.6 * sameCat + 0.25 * sameDist + 0.15 * spatialSim;
        if (sim > maxSim) maxSim = sim;
      }
      const mmrScore = lam * cand.score - (1 - lam) * maxSim;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = idx;
      }
    }
    selected.push(pool.splice(bestIdx, 1)[0]);
  }
  return selected;
}

export function rankPersonalizedSites(params: {
  sites: HeritageSite[];
  userLocation: [number, number];
  visitedRecords: VisitedSiteRecord[];
  language: SupportedLanguage;
  weatherContext?: WeatherContextPayload | null;
  preferredCategories?: HeritageCategory[];
  activeHazards?: MapHazardItem[];
  avgJourneyDistanceM?: number | null;
  useMmrDiversity?: boolean;
  limit?: number;
  excludeVisited?: boolean;
}): PersonalizedRecommendationResult {
  const {
    sites,
    userLocation,
    visitedRecords,
    language,
    weatherContext,
    preferredCategories = [],
    activeHazards = [],
    avgJourneyDistanceM,
    useMmrDiversity = true,
    limit = 6,
    excludeVisited = true,
  } = params;

  const visitedSet = new Set(visitedRecords.map((r) => r.siteId));
  const prefSet = new Set<string>(preferredCategories);

  // Build user journey interest profile from visited sites
  const catCounts: Record<string, number> = {};
  const visitedByCat: Record<string, string> = {};
  const eraTokens = new Set<string>();
  const highlightTokens = new Set<string>();
  const districts = new Set<string>();
  const visitedNames: string[] = [];

  for (const s of sites) {
    if (!visitedSet.has(s.id)) continue;
    const tr = s.translations[language] || s.translations.vi;
    visitedNames.push(tr.name);
    catCounts[s.category] = (catCounts[s.category] || 0) + 1;
    if (!visitedByCat[s.category]) visitedByCat[s.category] = tr.name;
    const dist = (s.district || s.city || '').toLowerCase().trim();
    if (dist) districts.add(dist);
    tokenize(tr.historicalEra).forEach((t) => eraTokens.add(t));
    (tr.architecturalHighlights || []).forEach((hl) =>
      tokenize(hl).forEach((t) => highlightTokens.add(t))
    );
  }

  const totalVisited = Object.values(catCounts).reduce((a, b) => a + b, 0);
  const hasJourney = totalVisited > 0;
  const catWeights: Record<string, number> = {};
  if (hasJourney) {
    Object.entries(catCounts).forEach(([k, v]) => {
      catWeights[k] = v / totalVisited;
    });
  }

  const severity: WeatherSeverity = weatherContext?.severity
    ? weatherContext.severity
    : weatherContext?.condition_kind === 'storm'
      ? 'severe_storm'
      : weatherContext?.indoor_preferred || weatherContext?.condition_kind === 'rain'
        ? 'rain_caution'
        : 'normal';
  const indoorMode = Boolean(weatherContext?.indoor_preferred) || severity !== 'normal';

  const positiveDists = visitedRecords
    .map((r) => Number(r.walkingDistanceMeters || 0))
    .filter((d) => Number.isFinite(d) && d > 0);
  const derivedAvgDist =
    avgJourneyDistanceM !== undefined
      ? avgJourneyDistanceM
      : positiveDists.length > 0
        ? positiveDists.reduce((a, b) => a + b, 0) / positiveDists.length
        : null;
  const adaptiveW = computeAdaptiveUserWeights({
    indoorMode,
    visitedCount: visitedSet.size,
    preferredCount: prefSet.size,
    avgJourneyDistanceM: derivedAvgDist,
  });

  const pool = excludeVisited ? sites.filter((s) => !visitedSet.has(s.id)) : sites;
  const effectivePool = pool.length > 0 ? pool : sites;

  const scored: PersonalizedRecommendationItem[] = effectivePool.map((site) => {
    const tr = site.translations[language] || site.translations.vi;
    const dist = haversineMeters(userLocation[0], userLocation[1], site.lat, site.lng);
    const sDist = Math.exp(-Math.max(0, dist) / 3000);
    const isUnvisited = !visitedSet.has(site.id);
    const sNovelty = isUnvisited ? 1.0 : 0.25;

    // Similarity S_similarity
    let sSim = 0.62;
    let similarToName: string | undefined;
    if (hasJourney) {
      const catAff = catWeights[site.category]
        ? Math.min(1.0, catWeights[site.category] * 1.45)
        : 0.2;
      similarToName = visitedByCat[site.category];

      const siteEra = tokenize(tr.historicalEra);
      let eraOverlap = 0;
      siteEra.forEach((t) => {
        if (eraTokens.has(t)) eraOverlap += 1;
      });
      const eraSim = siteEra.size > 0 && eraTokens.size > 0 ? eraOverlap / siteEra.size : 0.35;

      const siteHl = new Set<string>();
      (tr.architecturalHighlights || []).forEach((hl) =>
        tokenize(hl).forEach((t) => siteHl.add(t))
      );
      let hlOverlap = 0;
      siteHl.forEach((t) => {
        if (highlightTokens.has(t)) hlOverlap += 1;
      });
      const hlSim =
        siteHl.size > 0 && highlightTokens.size > 0
          ? hlOverlap / Math.max(1, Math.min(siteHl.size, 6))
          : 0.3;

      const siteDist = (site.district || site.city || '').toLowerCase().trim();
      const distSim = siteDist && districts.has(siteDist) ? 1.0 : 0.35;

      sSim = 0.55 * catAff + 0.2 * Math.min(1, eraSim) + 0.15 * Math.min(1, hlSim) + 0.1 * distSim;
      if (prefSet.size > 0) {
        sSim = 0.55 * sSim + 0.45 * (prefSet.has(site.category) ? 1.0 : 0.35);
      }
    } else if (prefSet.size > 0) {
      sSim = prefSet.has(site.category) ? 1.0 : 0.35;
    } else {
      sSim = Math.min(
        1.0,
        0.62 + (site.unescoRecognized ? 0.25 : site.nationalSpecialMonument ? 0.18 : 0)
      );
    }

    // Bayesian rating S_rating
    const rawRating = Number.isFinite(site.rating) ? site.rating : 4.5;
    const reviews = Math.max(0, Number.isFinite(site.reviewCount) ? site.reviewCount : 0);
    const bayes = (50 * 4.5 + reviews * rawRating) / (50 + reviews);
    const sRating = Math.max(0, Math.min(1, (bayes - 3.0) / 2.0));

    // Status S_status
    let sStatus = 0.65;
    if (site.unescoRecognized) sStatus = 1.0;
    else if (site.nationalSpecialMonument) sStatus = 0.95;

    // Weather S_weather
    const venueType = classifySiteVenueType(site);
    let sWeather = 0.9;
    if (indoorMode) {
      sWeather = venueType === 'indoor' ? 1.0 : venueType === 'mixed' ? 0.55 : 0.08;
    } else if (
      weatherContext &&
      ((weatherContext.apparent_temperature_c ?? 30) >= 36 || (weatherContext.uv_index ?? 0) >= 8)
    ) {
      sWeather = venueType === 'indoor' ? 0.95 : venueType === 'mixed' ? 0.7 : 0.4;
    } else {
      sWeather = venueType === 'outdoor' ? 0.95 : venueType === 'mixed' ? 0.9 : 0.85;
    }

    const hazard = computeSiteHazardPenalty(site.lat, site.lng, activeHazards);
    const total =
      (adaptiveW.dist * sDist +
        adaptiveW.nov * sNovelty +
        adaptiveW.sim * sSim +
        adaptiveW.rat * sRating +
        adaptiveW.sta * sStatus +
        adaptiveW.wea * sWeather) *
      hazard.mult;

    const reasons: string[] = [];
    if (hazard.title && hazard.mult < 1) {
      reasons.push(`Cảnh báo khu vực: ${hazard.title} (đã hạ điểm ưu tiên an toàn)`);
    }
    if (indoorMode && venueType === 'indoor') {
      reasons.push('Không gian trong nhà · Lý tưởng khi trời mưa/dông');
    } else if (indoorMode && venueType === 'mixed') {
      reasons.push('Có mái che phù hợp khi thời tiết thay đổi');
    }
    if (similarToName) {
      reasons.push(`Tương tự ${similarToName} bạn đã ghé thăm`);
    }
    if (dist <= 1500) {
      reasons.push(
        `Gần vị trí hiện tại (${dist < 1000 ? `${Math.round(dist)}m` : `${(dist / 1000).toFixed(1)} km`})`
      );
    }
    if (site.unescoRecognized) {
      reasons.push('Di sản được UNESCO công nhận');
    } else if (site.nationalSpecialMonument) {
      reasons.push('Di tích Quốc gia Đặc biệt');
    }
    if (reasons.length === 0) {
      reasons.push(`Điểm đến nổi bật (${rawRating.toFixed(1)} sao)`);
    }

    return {
      site,
      venueType,
      distanceMeters: Math.round(dist),
      score: Number(Math.max(0, Math.min(1, total)).toFixed(4)),
      breakdown: {
        distance: Number(sDist.toFixed(2)),
        novelty: Number(sNovelty.toFixed(2)),
        similarity: Number(sSim.toFixed(2)),
        rating: Number(sRating.toFixed(2)),
        status: Number(sStatus.toFixed(2)),
        weather: Number(sWeather.toFixed(2)),
      },
      primaryReason: reasons[0],
      reasons: reasons.slice(0, 3),
      similarToName,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.distanceMeters - b.distanceMeters);

  let headlineReason = 'Đề xuất dựa trên vị trí gần bạn & độ nổi bật của di tích.';
  if (indoorMode && hasJourney) {
    headlineReason = `Dự báo có mưa — Ưu tiên điểm trong nhà tương tự ${visitedNames.slice(0, 2).join(', ')}.`;
  } else if (indoorMode) {
    headlineReason = 'Dự báo có mưa — Đã tự động ưu tiên các bảo tàng và công trình trong nhà.';
  } else if (hasJourney) {
    headlineReason = `Gợi ý tương tự các điểm bạn đã đi: ${visitedNames.slice(0, 2).join(', ')}.`;
  }

  const finalItems = useMmrDiversity
    ? mmrRerankSites(scored, limit, 0.78)
    : scored.slice(0, limit);

  return {
    items: finalItems,
    weatherAdapted: indoorMode,
    weatherSeverity: severity,
    headlineReason,
    basedOnVisitedNames: visitedNames.slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// Saved Tour Plans & Scenario 2 Weather Watch (Swap Outdoor -> Indoor / Cancel)
// ---------------------------------------------------------------------------
export interface SavedTourPlan {
  id: string;
  targetDate: string; // YYYY-MM-DD
  createdAt: string;
  plannedWeatherSeverity: WeatherSeverity;
  status: 'active' | 'cancelled' | 'rescheduled';
  originCoords?: [number, number];
  originLabel?: string;
  plan: TourPlanResponse;
}

export interface TourWeatherEvaluation {
  severity: WeatherSeverity;
  actionRecommended: 'none' | 'swap_indoor' | 'cancel_or_reschedule';
  affectedOutdoorStops: TourStopItem[];
  headlineVi: string;
  detailVi: string;
  suggestedClearDay: DailyWeatherForecast | null;
}

export function evaluateSavedTourWeather(
  savedPlan: SavedTourPlan,
  latestForecast: DailyWeatherForecast | null,
  allDailyForecasts: DailyWeatherForecast[],
  allSites: HeritageSite[]
): TourWeatherEvaluation {
  if (!latestForecast) {
    return {
      severity: 'normal',
      actionRecommended: 'none',
      affectedOutdoorStops: [],
      headlineVi: 'Thời tiết thuận lợi cho hành trình của bạn',
      detailVi: 'Các điểm dừng đều phù hợp với điều kiện thời tiết hiện tại.',
      suggestedClearDay: null,
    };
  }

  const siteById = new Map(allSites.map((s) => [s.id, s]));
  const affectedOutdoorStops = savedPlan.plan.stops.filter((stop) => {
    if (stop.stop_type !== 'heritage') return false;
    if (stop.venue_type) return stop.venue_type === 'outdoor';
    const matched = siteById.get(stop.site_id);
    return matched ? classifySiteVenueType(matched) === 'outdoor' : false;
  });

  const bestClearDay = findBestClearDay(allDailyForecasts, savedPlan.targetDate);

  if (latestForecast.severity === 'severe_storm') {
    return {
      severity: 'severe_storm',
      actionRecommended: 'cancel_or_reschedule',
      affectedOutdoorStops,
      headlineVi: `Cảnh báo mưa dông / thời tiết khắc nghiệt ngày ${savedPlan.targetDate}`,
      detailVi: `Dự báo ${latestForecast.conditionLabelVi} (${latestForecast.rainProbabilityMaxPercent}% mưa, gió ${latestForecast.windSpeedMaxKmh} km/h). Khuyến nghị hủy hành trình hoặc dời sang ngày nắng ráo để đảm bảo an toàn.`,
      suggestedClearDay: bestClearDay,
    };
  }

  if (latestForecast.severity === 'rain_caution' && affectedOutdoorStops.length > 0) {
    return {
      severity: 'rain_caution',
      actionRecommended: 'swap_indoor',
      affectedOutdoorStops,
      headlineVi: `Dự báo có mưa ngày ${savedPlan.targetDate} (${latestForecast.rainProbabilityMaxPercent}%)`,
      detailVi: `Lịch trình hiện có ${affectedOutdoorStops.length} điểm ngoài trời. Bạn có thể đổi nhanh sang các bảo tàng / công trình trong nhà gần tuyến.`,
      suggestedClearDay: bestClearDay,
    };
  }

  return {
    severity: latestForecast.severity,
    actionRecommended: 'none',
    affectedOutdoorStops: [],
    headlineVi:
      latestForecast.severity === 'rain_caution'
        ? `Lịch trình ngày ${savedPlan.targetDate} đã an toàn trong nhà`
        : `Thời tiết đẹp cho hành trình ngày ${savedPlan.targetDate}`,
    detailVi: `${latestForecast.conditionLabelVi} · ${latestForecast.tempMinC}°–${latestForecast.tempMaxC}°C · Mưa ${latestForecast.rainProbabilityMaxPercent}%.`,
    suggestedClearDay: null,
  };
}

export interface SwapIndoorResult {
  updatedPlan: TourPlanResponse;
  replacements: Array<{ fromName: string; toName: string }>;
}

export function swapOutdoorStopsToIndoor(params: {
  savedPlan: SavedTourPlan;
  allSites: HeritageSite[];
  userLocation: [number, number];
  language: SupportedLanguage;
  weatherContext?: WeatherContextPayload | null;
}): SwapIndoorResult {
  const { savedPlan, allSites, userLocation, language, weatherContext } = params;
  const siteById = new Map(allSites.map((s) => [s.id, s]));
  const usedIds = new Set(savedPlan.plan.stops.map((s) => s.site_id));
  const replacements: Array<{ fromName: string; toName: string }> = [];

  // Pool of indoor (then mixed) replacement candidates
  const indoorCandidates = allSites
    .filter((s) => !usedIds.has(s.id) && classifySiteVenueType(s) === 'indoor')
    .sort(
      (a, b) =>
        haversineMeters(userLocation[0], userLocation[1], a.lat, a.lng) -
        haversineMeters(userLocation[0], userLocation[1], b.lat, b.lng)
    );
  const mixedCandidates = allSites
    .filter((s) => !usedIds.has(s.id) && classifySiteVenueType(s) === 'mixed')
    .sort(
      (a, b) =>
        haversineMeters(userLocation[0], userLocation[1], a.lat, a.lng) -
        haversineMeters(userLocation[0], userLocation[1], b.lat, b.lng)
    );
  const replacementQueue = [...indoorCandidates, ...mixedCandidates];

  const newStops: TourStopItem[] = savedPlan.plan.stops.map((stop) => {
    if (stop.stop_type !== 'heritage') return stop;
    const matched = siteById.get(stop.site_id);
    const vType: VenueType =
      stop.venue_type || (matched ? classifySiteVenueType(matched) : 'mixed');
    if (vType !== 'outdoor') return { ...stop, venue_type: vType };

    // Pick closest replacement to this stop's coordinates
    if (replacementQueue.length === 0) return stop;
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < replacementQueue.length; i++) {
      const c = replacementQueue[i];
      const d = haversineMeters(stop.lat, stop.lng, c.lat, c.lng);
      const indoorBonus = classifySiteVenueType(c) === 'indoor' ? -1200 : 0;
      if (d + indoorBonus < bestDist) {
        bestDist = d + indoorBonus;
        bestIdx = i;
      }
    }
    const chosen = replacementQueue.splice(bestIdx, 1)[0];
    usedIds.add(chosen.id);
    const tr = chosen.translations[language] || chosen.translations.vi;
    replacements.push({ fromName: stop.name, toName: tr.name });

    return {
      ...stop,
      site_id: chosen.id,
      name: tr.name,
      category: chosen.category,
      venue_type: classifySiteVenueType(chosen),
      lat: chosen.lat,
      lng: chosen.lng,
      cover_image: chosen.coverImage,
      reasons: [
        'Đã tự động chuyển sang không gian trong nhà do dự báo có mưa',
        ...(weatherContext ? [`Thời tiết: ${weatherContext.condition_label}`] : []),
      ],
    };
  });

  // Recompute route polyline and total distance cleanly
  const polyline: [number, number][] = [userLocation];
  let totalWalkMeters = 0;
  let prevLat = userLocation[0];
  let prevLng = userLocation[1];

  const finalizedStops = newStops.map((stop, idx) => {
    const legM = Math.round(haversineMeters(prevLat, prevLng, stop.lat, stop.lng));
    totalWalkMeters += legM;
    prevLat = stop.lat;
    prevLng = stop.lng;
    polyline.push([stop.lat, stop.lng]);
    return {
      ...stop,
      order: idx + 1,
      walk_from_prev_meters: legM,
      walk_from_prev_minutes: Math.max(1, Math.round(legM / 75)),
    };
  });

  return {
    updatedPlan: {
      ...savedPlan.plan,
      stops: finalizedStops,
      total_walking_meters: totalWalkMeters,
      optimized_distance_meters: totalWalkMeters,
      route_polyline: polyline,
      weather_adapted: true,
      weather_severity: weatherContext?.severity || 'rain_caution',
      weather_advisory:
        replacements.length > 0
          ? `Đã chuyển ${replacements.length} điểm ngoài trời sang điểm trong nhà phù hợp thời tiết mưa.`
          : savedPlan.plan.weather_advisory,
    },
    replacements,
  };
}

export async function loadSavedTourPlans(): Promise<SavedTourPlan[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_TOURS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedTourPlan[]) : [];
  } catch {
    return [];
  }
}

export async function persistSavedTourPlans(plans: SavedTourPlan[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SAVED_TOURS_STORAGE_KEY, JSON.stringify(plans.slice(0, 10)));
  } catch {
    // ignore storage quota errors
  }
}

function speedMetersPerMin(mode: 'walking' | 'motorbike' | 'car'): number {
  if (mode === 'car') return 550;
  if (mode === 'motorbike') return 420;
  return 75;
}

function formatClockMinutes(totalMinutes: number): string {
  const m = Math.round(totalMinutes) % (24 * 60);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${hh < 10 ? '0' : ''}${hh}:${mm < 10 ? '0' : ''}${mm}`;
}

/**
 * Build a complete TourPlanResponse from an explicit user-picked list of heritage sites (Manual Mode).
 */
export function buildManualTourPlan(params: {
  selectedSites: HeritageSite[];
  userLocation: [number, number];
  startHour: number;
  travelMode: 'walking' | 'motorbike' | 'car';
  language: SupportedLanguage;
  targetDate?: string;
  weatherContext?: WeatherContextPayload | null;
  startFromFirstSite?: boolean;
}): TourPlanResponse {
  const {
    selectedSites,
    userLocation,
    startHour,
    travelMode,
    language,
    targetDate,
    weatherContext,
    startFromFirstSite = false,
  } = params;

  let clockMin = startHour * 60;
  let prevLat =
    startFromFirstSite && selectedSites.length > 0
      ? selectedSites[0].lat
      : userLocation[0];
  let prevLng =
    startFromFirstSite && selectedSites.length > 0
      ? selectedSites[0].lng
      : userLocation[1];
  let totalWalkM = 0;
  let totalWalkMin = 0;
  let totalVisitMin = 0;
  const polyline: [number, number][] = [[prevLat, prevLng]];

  const stops: TourStopItem[] = selectedSites.map((site, idx) => {
    const tr = site.translations[language] || site.translations.vi;
    const vType = classifySiteVenueType(site);
    const legM =
      startFromFirstSite && idx === 0
        ? 0
        : Math.round(haversineMeters(prevLat, prevLng, site.lat, site.lng));
    const legMin = legM === 0 ? 0 : estimateTravelMinutesByMode(legM, travelMode);
    const stayMin = 45;

    const arrival = clockMin + legMin;
    const departure = arrival + stayMin;
    clockMin = departure;
    prevLat = site.lat;
    prevLng = site.lng;

    totalWalkM += legM;
    totalWalkMin += legMin;
    totalVisitMin += stayMin;
    polyline.push([site.lat, site.lng]);

    return {
      order: idx + 1,
      stop_type: 'heritage',
      site_id: site.id,
      name: tr.name,
      category: site.category,
      venue_type: vType,
      lat: site.lat,
      lng: site.lng,
      cover_image: site.coverImage,
      arrival_time: formatClockMinutes(arrival),
      departure_time: formatClockMinutes(departure),
      stay_minutes: stayMin,
      walk_from_prev_meters: legM,
      walk_from_prev_minutes: legMin,
      score: 1.0,
      reasons: ['Điểm bạn tự chọn trong lịch trình thủ công'],
      meal_slot: null,
      specialty_dishes: [],
    };
  });

  const severity: WeatherSeverity = weatherContext?.severity || 'normal';
  const outdoorCount = stops.filter((s) => s.venue_type === 'outdoor').length;
  let weatherAdvisory: string | null = null;
  if (severity === 'severe_storm') {
    weatherAdvisory =
      'Cảnh báo mưa dông / thời tiết khắc nghiệt — Khuyến nghị dời ngày hoặc chọn điểm trong nhà.';
  } else if (severity === 'rain_caution' && outdoorCount > 0) {
    weatherAdvisory = `Dự báo có mưa và lịch trình thủ công có ${outdoorCount} điểm ngoài trời. Bạn có thể lưu và bấm "Đổi sang trong nhà" nếu cần.`;
  }

  return {
    stops,
    total_sites: stops.length,
    total_walking_meters: totalWalkM,
    total_walking_minutes: totalWalkMin,
    total_visit_minutes: totalVisitMin,
    total_duration_minutes: totalWalkMin + totalVisitMin,
    distance_saved_meters: 0,
    initial_distance_meters: totalWalkM,
    optimized_distance_meters: totalWalkM,
    optimization_method: 'manual',
    route_polyline: polyline,
    meal_stop_included: false,
    travel_mode: travelMode,
    target_date: targetDate || null,
    weather_adapted: severity !== 'normal',
    weather_severity: severity,
    weather_advisory: weatherAdvisory,
    summary: `Lịch trình thủ công gồm ${stops.length} điểm tham quan, dự kiến ${totalWalkMin + totalVisitMin} phút.`,
  };
}

/**
 * Local client-side AI Tour Planner fallback (Nearest-Neighbor + Weather-aware 6-factor scoring)
 * so AI tour generation works 100% reliably even if Backend is offline or slow.
 */
export function buildLocalTourPlan(params: {
  allSites: HeritageSite[];
  userLocation: [number, number];
  availableMinutes: number;
  startHour: number;
  travelMode: 'walking' | 'motorbike' | 'car';
  language: SupportedLanguage;
  preferredCategories?: HeritageCategory[];
  visitedSiteIds?: string[];
  maxStops?: number;
  targetDate?: string;
  weatherContext?: WeatherContextPayload | null;
}): TourPlanResponse {
  const {
    allSites,
    userLocation,
    availableMinutes,
    startHour,
    travelMode,
    language,
    preferredCategories = [],
    visitedSiteIds = [],
    maxStops = 4,
    targetDate,
    weatherContext,
  } = params;

  const visitedRecords: VisitedSiteRecord[] = visitedSiteIds.map((id) => ({
    id,
    siteId: id,
    siteName: id,
    city: '',
    coverImage: '',
    visitedAt: '',
    walkingDurationSeconds: 0,
    walkingDistanceMeters: 0,
    routeCoordinates: [],
    userNote: '',
    userRating: 5,
    photos: [],
  }));

  const poolSites =
    preferredCategories.length > 0
      ? (() => {
          const prefSet = new Set<string>(preferredCategories);
          const matched = allSites.filter((s) => prefSet.has(s.category));
          return matched.length > 0 ? matched : allSites;
        })()
      : allSites;

  const ranked = rankPersonalizedSites({
    sites: poolSites,
    userLocation,
    visitedRecords,
    language,
    weatherContext,
    preferredCategories,
    limit: Math.max(20, poolSites.length),
    excludeVisited: true,
  });

  let candidates = ranked.items;
  if (ranked.weatherAdapted) {
    const sheltered = candidates.filter(
      (c) => c.venueType === 'indoor' || c.venueType === 'mixed'
    );
    if (sheltered.length >= 2) candidates = sheltered;
  }

  // Greedy nearest-neighbor selection strictly respecting mode leg limit & 40% travel ratio
  const maxLegM = MAX_LEG_DISTANCE_M[travelMode];
  const maxTravelBudget = Math.max(20, Math.round(availableMinutes * MAX_TRAVEL_TIME_RATIO));
  const chosen: HeritageSite[] = [];
  const remaining = [...candidates];
  let currLat = userLocation[0];
  let currLng = userLocation[1];
  let usedMin = 0;
  let usedTravelMin = 0;

  while (remaining.length > 0 && chosen.length < maxStops) {
    let bestIdx = -1;
    let bestUtility = -1;
    let bestCost = 0;
    let bestTravel = 0;

    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];
      const d = haversineMeters(currLat, currLng, c.site.lat, c.site.lng);
      if (d > maxLegM) continue;
      const tMin = estimateTravelMinutesByMode(d, travelMode);
      const cost = tMin + 40;
      if (usedMin + cost > availableMinutes && chosen.length > 0) continue;
      if (usedTravelMin + tMin > maxTravelBudget && chosen.length > 0) continue;
      const utility = c.score / Math.pow(Math.max(10, cost) / 30, 0.45);
      if (utility > bestUtility) {
        bestUtility = utility;
        bestIdx = i;
        bestCost = cost;
        bestTravel = tMin;
      }
    }

    if (bestIdx < 0) break;
    const picked = remaining.splice(bestIdx, 1)[0];
    chosen.push(picked.site);
    currLat = picked.site.lat;
    currLng = picked.site.lng;
    usedMin += bestCost;
    usedTravelMin += bestTravel;
  }

  const built = buildManualTourPlan({
    selectedSites: chosen,
    userLocation,
    startHour,
    travelMode,
    language,
    targetDate,
    weatherContext,
  });

  return {
    ...built,
    optimization_method: 'local_nearest_neighbor',
    weather_adapted: ranked.weatherAdapted,
    weather_severity: ranked.weatherSeverity,
    weather_advisory: ranked.weatherAdapted
      ? ranked.weatherSeverity === 'severe_storm'
        ? 'Cảnh báo mưa dông — Đã ưu tiên các công trình trong nhà an toàn.'
        : 'Dự báo có mưa — Đã tự động ưu tiên các bảo tàng và công trình trong nhà.'
      : null,
    summary: `Lộ trình ${built.total_sites} di tích phù hợp trong ${built.total_duration_minutes} phút.`,
  };
}
