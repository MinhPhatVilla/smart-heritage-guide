import {
  GEO_ZONES,
  inferRestaurantMealSlots,
  inferSiteTourMeta,
  resolveGeoZoneFromCoords,
  zonePathMatches,
} from '../constants/tourTaxonomy';
import { HeritageSite, NearbyRestaurant, SiteTourMeta } from '../types/heritage';
import { MapHazardItem } from '../types/hazards';
import {
  DisruptionTrigger,
  ItineraryAlternative,
  ItineraryDay,
  ItineraryPace,
  ItineraryReplanRequest,
  ItineraryReplanResponse,
  ItineraryTimelineItem,
  ItineraryTransport,
  ItineraryWeather,
  MultiDayItineraryRequest,
  MultiDayItineraryResponse,
} from '../types/itinerary';
import { calculateDistanceMeters } from '../utils/geoUtils';
import { apiRequest, shouldTryBackendProxy } from './apiClient';

const MAX_WAIT_BEFORE_OPEN_MIN = 20;
const ROAD_DETOUR_FACTOR = 1.32;

const PACE_CONFIG: Record<
  ItineraryPace,
  { visitScale: number; maxStops: number; includeCafe: boolean }
> = {
  relaxed: { visitScale: 1.2, maxStops: 4, includeCafe: true },
  balanced: { visitScale: 1.0, maxStops: 6, includeCafe: true },
  packed: { visitScale: 0.85, maxStops: 8, includeCafe: false },
};

const TRANSPORT_CONFIG: Record<
  ItineraryTransport,
  { urbanKmh: number; interKmh: number; waitMin: number; maxLegM: number }
> = {
  walking: { urbanKmh: 4.5, interKmh: 4.5, waitMin: 0, maxLegM: 3800 },
  motorbike: { urbanKmh: 26, interKmh: 42, waitMin: 2, maxLegM: 45000 },
  car: { urbanKmh: 24, interKmh: 50, waitMin: 4, maxLegM: 75000 },
  transit: { urbanKmh: 18, interKmh: 28, waitMin: 10, maxLegM: 30000 },
};

const TAG_LABELS_VI: Record<string, string> = {
  history: 'Lịch sử',
  architecture: 'Kiến trúc',
  museum: 'Bảo tàng',
  spiritual: 'Tâm linh',
  beach_island: 'Biển đảo',
  nature_eco: 'Sinh thái',
  photo_checkin: 'Check-in đẹp',
  local_life: 'Chợ & Đời sống',
  nightlife: 'Về đêm',
};

const MEAL_SPECS = [
  { slot: 'breakfast', window: [420, 540] as [number, number], target: 480, duration: 35, labelVi: 'bữa sáng' },
  { slot: 'lunch', window: [690, 810] as [number, number], target: 725, duration: 55, labelVi: 'bữa trưa' },
  { slot: 'cafe', window: [870, 990] as [number, number], target: 915, duration: 35, labelVi: 'cà phê nghỉ chân' },
  { slot: 'dinner', window: [1080, 1230] as [number, number], target: 1125, duration: 60, labelVi: 'bữa tối' },
];

interface AdaptedSite {
  site: HeritageSite;
  meta: SiteTourMeta;
  name: string;
}

interface ScheduledStop {
  item: AdaptedSite;
  arrivalMin: number;
  startMin: number;
  endMin: number;
  visitMinutes: number;
  travelMinutes: number;
  travelMeters: number;
  utility: number;
  reasons: string[];
}

function parseHhmm(val: string | undefined, fallbackMin: number): number {
  if (!val) return fallbackMin;
  const parts = val.trim().split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1] || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackMin;
  return Math.max(0, Math.min(1439, Math.round(h * 60 + m)));
}

function formatHhmm(totalMin: number): string {
  const c = Math.max(0, Math.min(1439, Math.round(totalMin)));
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`;
}

function slotForMinute(m: number): string {
  if (m < 660) return 'morning';
  if (m < 840) return 'midday';
  if (m < 990) return 'afternoon';
  if (m < 1095) return 'sunset';
  return 'evening';
}

function rushHourMultiplier(
  departureMinute: number | undefined,
  mode: ItineraryTransport
): number {
  if (departureMinute === undefined || mode === 'walking') return 1.0;
  const m = ((Math.round(departureMinute) % 1440) + 1440) % 1440;
  if (m >= 435 && m <= 540) return mode === 'car' ? 1.3 : 1.22;
  if (m >= 1020 && m <= 1140) return mode === 'car' ? 1.38 : 1.28;
  if (m >= 705 && m <= 780) return mode === 'car' ? 1.12 : 1.08;
  return 1.0;
}

function pointToSegmentDistanceM(
  plat: number,
  plng: number,
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const cosLat = Math.cos((((lat1 + lat2) * 0.5) * Math.PI) / 180);
  const scaleLat = 111320;
  const scaleLng = 111320 * Math.max(0.1, cosLat);
  const bx = (lng2 - lng1) * scaleLng;
  const by = (lat2 - lat1) * scaleLat;
  const px = (plng - lng1) * scaleLng;
  const py = (plat - lat1) * scaleLat;
  const abLen2 = bx * bx + by * by;
  if (abLen2 <= 1e-6) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / abLen2));
  return Math.hypot(px - t * bx, py - t * by);
}

function segmentHazardMultiplier(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  hazards: MapHazardItem[] | undefined,
  mode: ItineraryTransport
): number {
  if (!hazards || hazards.length === 0 || mode === 'walking') return 1.0;
  let worst = 1.0;
  for (const h of hazards) {
    if (
      h.hazardType !== 'heavy_traffic' &&
      h.hazardType !== 'flood' &&
      h.hazardType !== 'road_closure' &&
      h.hazardType !== 'storm'
    ) {
      continue;
    }
    if (h.hazardType === 'flood' && h.severity === 'low') continue;
    const dSeg = pointToSegmentDistanceM(
      h.centerLat,
      h.centerLng,
      lat1,
      lng1,
      lat2,
      lng2
    );
    if (dSeg <= (h.radiusMeters || 400)) {
      let mult = 1.4;
      if (h.hazardType === 'road_closure' || h.hazardType === 'flood') {
        mult = h.severity === 'high' || h.severity === 'critical' ? 1.85 : 1.45;
      } else if (h.hazardType === 'heavy_traffic') {
        mult = h.severity === 'high' || h.severity === 'critical' ? 1.65 : 1.35;
      }
      if (mult > worst) worst = mult;
    }
  }
  return worst;
}

function estimateTravel(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  mode: ItineraryTransport,
  trafficDelayFactor = 1,
  departureMinute?: number,
  activeHazards?: MapHazardItem[]
): { minutes: number; meters: number } {
  const air = calculateDistanceMeters(lat1, lng1, lat2, lng2);
  if (air < 25) return { minutes: 0, meters: 0 };
  const road = air * ROAD_DETOUR_FACTOR;
  const cfg = TRANSPORT_CONFIG[mode] || TRANSPORT_CONFIG.motorbike;
  const kmh = road <= 12000 ? cfg.urbanKmh : cfg.interKmh;
  const rawMin = (road / 1000 / Math.max(1, kmh)) * 60;
  const baseMult = mode === 'walking' ? 1 : Math.max(1, trafficDelayFactor);
  const rushMult = rushHourMultiplier(departureMinute, mode);
  const edgeMult = segmentHazardMultiplier(
    lat1,
    lng1,
    lat2,
    lng2,
    activeHazards,
    mode
  );
  const delayMult = Math.min(3.2, Math.max(baseMult, edgeMult) * rushMult);
  return {
    minutes: Math.max(1, Math.round(rawMin * delayMult + cfg.waitMin)),
    meters: Math.round(road),
  };
}

function findBlockingHazard(
  lat: number,
  lng: number,
  hazards: MapHazardItem[]
): MapHazardItem | null {
  for (const h of hazards) {
    if (
      h.hazardType !== 'flood' &&
      h.hazardType !== 'storm' &&
      h.hazardType !== 'road_closure'
    ) {
      continue;
    }
    if (h.hazardType === 'flood' && h.severity === 'low') continue;
    if (calculateDistanceMeters(lat, lng, h.centerLat, h.centerLng) <= h.radiusMeters) {
      return h;
    }
  }
  return null;
}

function findFeasibleStart(
  arrivalMin: number,
  visitMin: number,
  windows: [number, number][],
  dayEndMin: number
): number | null {
  const wins = windows && windows.length > 0 ? windows : ([[0, 1440]] as [number, number][]);
  for (const [openM, closeM] of wins) {
    if (arrivalMin > closeM) continue;
    const wait = Math.max(0, openM - arrivalMin);
    if (wait > MAX_WAIT_BEFORE_OPEN_MIN) continue;
    const startM = Math.max(arrivalMin, openM);
    if (startM + visitMin <= closeM && startM + visitMin <= dayEndMin + 10) {
      return startM;
    }
  }
  return null;
}

function scoreSite(
  adapted: AdaptedSite,
  opts: {
    visitMin: number;
    weather: ItineraryWeather;
    preferredTags: Set<string>;
    visitedIds: Set<string>;
    catsSoFar: string[];
    mustIds: Set<string>;
    continuityIds: Set<string>;
  }
): { score: number; reasons: string[] } {
  const { site, meta } = adapted;
  const reasons: string[] = [];

  let fPref = 0.72;
  let prefMatched = false;
  if (opts.preferredTags.size > 0) {
    const overlap = meta.experienceTags.filter((t) => opts.preferredTags.has(t));
    const denom = Math.max(
      1,
      Math.min(opts.preferredTags.size, Math.max(1, meta.experienceTags.length))
    );
    if (overlap.length > 0) {
      prefMatched = true;
      fPref = 0.55 + 0.45 * (overlap.length / denom);
      reasons.push(
        `Khớp sở thích ${overlap.slice(0, 2).map((t) => TAG_LABELS_VI[t] || t).join(', ')}`
      );
    } else {
      fPref = 0.04;
    }
  }

  const rNorm = Math.max(0, Math.min(1, (site.rating - 3.5) / 1.5));
  const pNorm = Math.min(1, Math.log(1 + Math.max(0, site.reviewCount)) / Math.log(5001));
  const fQual = Math.min(
    1,
    0.65 * rNorm +
      0.15 * pNorm +
      (site.unescoRecognized ? 0.12 : 0) +
      (site.nationalSpecialMonument ? 0.08 : 0)
  );
  if (site.unescoRecognized) {
    reasons.push('Di sản / Khu Dự trữ Sinh quyển UNESCO');
  } else if (site.nationalSpecialMonument) {
    reasons.push('Di tích Quốc gia Đặc biệt');
  }

  const fNovel = opts.visitedIds.has(site.id) ? 0.2 : 1.0;

  const curSlot = slotForMinute(opts.visitMin);
  let fSlot = 0.25;
  if (meta.bestTimeSlots.includes(curSlot as never)) {
    fSlot = 1.0;
    reasons.push(`Khung giờ đẹp (${formatHhmm(opts.visitMin)})`);
  } else {
    fSlot = 0.6;
  }

  const isMiddayHeat = opts.visitMin >= 690 && opts.visitMin <= 855;
  let fWeather = 0.85;
  if (opts.weather === 'rain' || opts.weather === 'storm') {
    if (meta.spaceType === 'indoor') {
      fWeather = 1.0;
      reasons.push('Không gian trong nhà — thích hợp khi trời mưa');
    } else if (meta.spaceType === 'semi_indoor') {
      fWeather = 0.55;
    } else {
      fWeather = 0.08;
    }
  } else if (opts.weather === 'extreme_heat' || isMiddayHeat) {
    if (meta.spaceType === 'indoor') {
      fWeather = 1.0;
      reasons.push('Trong nhà mát mẻ — tránh nắng gắt giữa trưa');
    } else if (meta.spaceType === 'semi_indoor') {
      fWeather = 0.7;
    } else {
      fWeather = 0.28;
    }
  } else {
    fWeather = meta.spaceType === 'outdoor' ? 1.0 : meta.spaceType === 'semi_indoor' ? 0.9 : 0.78;
    if (meta.spaceType === 'outdoor') {
      reasons.push('Thời tiết đẹp — lý tưởng tham quan ngoài trời');
    }
  }

  const sameCat = opts.catsSoFar.filter((c) => c === site.category).length;
  const fDiv =
    opts.catsSoFar.length > 0 && opts.catsSoFar[opts.catsSoFar.length - 1] === site.category
      ? sameCat === 1
        ? 0.45
        : 0.2
      : sameCat >= 2
        ? 0.25
        : 1.0;

  let base =
    0.34 * fPref +
    0.18 * fQual +
    0.14 * fNovel +
    0.14 * fSlot +
    0.12 * fWeather +
    0.08 * fDiv;

  if (opts.preferredTags.size > 0 && !opts.mustIds.has(site.id)) {
    base *= prefMatched ? 1.25 : 0.48;
  }

  if (opts.mustIds.has(site.id)) {
    base *= 2.5;
    reasons.unshift('Điểm bạn đã ghim bắt buộc');
  }
  if (opts.continuityIds.has(site.id)) {
    base += 0.12;
  }
  if (reasons.length === 0) {
    reasons.push(`Đánh giá cao (${site.rating.toFixed(1)}★) tại ${meta.zoneLabelVi}`);
  }
  return { score: Number(base.toFixed(4)), reasons: reasons.slice(0, 3) };
}

function kMedoidsPartition(items: AdaptedSite[], k: number): AdaptedSite[][] {
  if (k <= 1 || items.length <= k) {
    const buckets: AdaptedSite[][] = Array.from({ length: Math.max(1, k) }, () => []);
    items.forEach((it, i) => buckets[i % buckets.length].push(it));
    return buckets;
  }
  const ordered = [...items].sort(
    (a, b) => b.site.rating - a.site.rating || b.site.reviewCount - a.site.reviewCount
  );
  const medoids: AdaptedSite[] = [ordered[0]];
  while (medoids.length < k) {
    let best = ordered[0];
    let bestDist = -1;
    for (const s of ordered) {
      const d = Math.min(
        ...medoids.map((m) =>
          calculateDistanceMeters(s.site.lat, s.site.lng, m.site.lat, m.site.lng)
        )
      );
      if (d > bestDist) {
        bestDist = d;
        best = s;
      }
    }
    medoids.push(best);
  }
  let clusters: AdaptedSite[][] = Array.from({ length: k }, () => []);
  for (let iter = 0; iter < 8; iter++) {
    clusters = Array.from({ length: k }, () => []);
    for (const s of items) {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let i = 0; i < k; i++) {
        const d = calculateDistanceMeters(
          s.site.lat,
          s.site.lng,
          medoids[i].site.lat,
          medoids[i].site.lng
        );
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      clusters[bestIdx].push(s);
    }
    let changed = false;
    for (let i = 0; i < k; i++) {
      const g = clusters[i];
      if (!g.length) continue;
      let bestM = g[0];
      let bestSum = Infinity;
      for (const c of g) {
        const sum = g.reduce(
          (acc, o) => acc + calculateDistanceMeters(c.site.lat, c.site.lng, o.site.lat, o.site.lng),
          0
        );
        if (sum < bestSum) {
          bestSum = sum;
          bestM = c;
        }
      }
      if (bestM.site.id !== medoids[i].site.id) {
        medoids[i] = bestM;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return clusters.filter((c) => c.length > 0);
}

function estimateRestaurantAvgVnd(priceRange: string): number {
  const nums = (priceRange || '').match(/\d{1,3}(?:[.,]\d{3})+/g);
  if (!nums || nums.length === 0) return 80000;
  const parsed = nums
    .map((n) => Number(n.replace(/[.,]/g, '')))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (!parsed.length) return 80000;
  return Math.round(parsed.reduce((a, b) => a + b, 0) / parsed.length);
}

export function planMultiDayItineraryLocal(
  req: MultiDayItineraryRequest,
  allSites: HeritageSite[],
  activeHazards: MapHazardItem[] = [],
  options?: {
    continuitySiteIds?: string[];
    firstDayStartOverrideMin?: number;
    visitScaleOverride?: number;
  }
): MultiDayItineraryResponse {
  const t0 = Date.now();
  const numDays = Math.max(1, Math.min(7, Math.round(req.numDays || 1)));
  const dayStartMin = parseHhmm(req.dayStartTime, 480);
  const dayEndMin = Math.max(dayStartMin + 90, parseHhmm(req.dayEndTime, 1200));
  const pace: ItineraryPace = req.pace || 'balanced';
  const mode: ItineraryTransport = req.transportMode || 'motorbike';
  const trafficFactor = Math.max(1, req.trafficDelayFactor || 1);
  const lang = req.language || 'vi';
  const prefTags = new Set((req.preferredTags || []).map((t) => t.toLowerCase()));
  const visitedSet = new Set(req.visitedSiteIds || []);
  const mustSet = new Set(req.mustIncludeSiteIds || []);
  const excludedSet = new Set(req.excludedSiteIds || []);
  const continuitySet = new Set(options?.continuitySiteIds || []);

  const weatherByDay: ItineraryWeather[] = Array.from({ length: numDays }, (_, d) =>
    req.weatherByDay && req.weatherByDay[d] ? req.weatherByDay[d] : 'clear'
  );

  const effectiveZone =
    req.zonePath === 'auto'
      ? resolveGeoZoneFromCoords(req.startLat, req.startLng).zonePath
      : (req.zonePath || 'hcm').toLowerCase();

  const warnings: string[] = [];
  let skippedIsland = false;
  let skippedHazards = 0;

  const adaptedAll: AdaptedSite[] = allSites.map((site) => {
    const meta =
      site.tourMeta ||
      inferSiteTourMeta({
        siteId: site.id,
        nameVi: site.translations.vi.name,
        category: site.category,
        city: site.city,
        district: site.district,
        lat: site.lat,
        lng: site.lng,
        openingHours: site.translations.vi.openingHours,
        ticketPrice: site.ticketPrice,
      });
    const loc = site.translations[lang] || site.translations.vi;
    return { site, meta, name: loc.name || site.translations.vi.name };
  });

  const candidates: AdaptedSite[] = [];
  for (const item of adaptedAll) {
    const sid = item.site.id;
    if (excludedSet.has(sid)) continue;
    if (req.excludeVisited && visitedSet.has(sid) && !mustSet.has(sid)) continue;
    if (!zonePathMatches(item.meta.zonePath, effectiveZone) && !mustSet.has(sid)) continue;
    if (
      item.meta.accessType === 'island' &&
      effectiveZone !== item.meta.zonePath &&
      !req.allowIslandTransfer &&
      !mustSet.has(sid)
    ) {
      skippedIsland = true;
      continue;
    }
    const haz = findBlockingHazard(item.site.lat, item.site.lng, activeHazards);
    if (haz) {
      if (mustSet.has(sid)) {
        warnings.push(
          `Cảnh báo khẩn: Điểm bạn khóa "${item.name}" đang nằm trong vùng ${haz.title}.`
        );
      } else {
        skippedHazards++;
        continue;
      }
    }
    candidates.push(item);
  }

  if (skippedIsland) {
    warnings.push(
      'Côn Đảo (hcm.con_dao) là khu vực đảo cần tàu cao tốc/máy bay nên không tự động trộn chung với lịch trình đất liền.'
    );
  }
  if (skippedHazards > 0) {
    warnings.push(
      `Đã tự động né ${skippedHazards} địa điểm nằm trong vùng cảnh báo ngập lụt / bão / đóng đường realtime.`
    );
  }

  // Collect deduplicated safe restaurants
  const restMap = new Map<string, NearbyRestaurant>();
  for (const s of allSites) {
    for (const r of s.nearbyRestaurants || []) {
      if (!restMap.has(r.id) && !findBlockingHazard(r.lat, r.lng, activeHazards)) {
        restMap.set(r.id, r);
      }
    }
  }
  const safeRestaurants = Array.from(restMap.values());

  // Phase 2: Allocate day pools by zone & spatial clusters
  const byZone = new Map<string, AdaptedSite[]>();
  for (const c of candidates) {
    const arr = byZone.get(c.meta.zonePath) || [];
    arr.push(c);
    byZone.set(c.meta.zonePath, arr);
  }

  const dayPools: Array<{ zonePath: string; pool: AdaptedSite[] }> = [];
  if (byZone.size <= 1 || effectiveZone.includes('.')) {
    const zp = byZone.keys().next().value || effectiveZone;
    const clusters = numDays === 1 ? [candidates] : kMedoidsPartition(candidates, numDays);
    for (let d = 0; d < numDays; d++) {
      dayPools.push({ zonePath: zp, pool: clusters[d] || candidates });
    }
  } else {
    const startZoneRaw = resolveGeoZoneFromCoords(req.startLat, req.startLng).zonePath;
    const startZone = byZone.has(startZoneRaw)
      ? startZoneRaw
      : byZone.has('hcm.core')
        ? 'hcm.core'
        : (byZone.keys().next().value as string);

    if (numDays === 1) {
      dayPools.push({ zonePath: startZone, pool: byZone.get(startZone) || candidates });
    } else if (mode === 'walking') {
      const pool = byZone.get(startZone) || candidates;
      const clusters = kMedoidsPartition(pool, numDays);
      for (let d = 0; d < numDays; d++) {
        dayPools.push({ zonePath: startZone, pool: clusters[d] || pool });
      }
    } else {
      const others = Array.from(byZone.keys())
        .filter((z) => z !== startZone)
        .sort((a, b) => {
          const scoreZ = (zp: string) => {
            const grp = byZone.get(zp) || [];
            const hits = grp.reduce(
              (acc, it) => acc + it.meta.experienceTags.filter((t) => prefTags.has(t)).length,
              0
            );
            const bonus = prefTags.has('beach_island') && zp === 'hcm.vung_tau' ? 15 : 0;
            return hits * 2.5 + Math.min(12, grp.length * 0.4) + bonus;
          };
          return scoreZ(b) - scoreZ(a);
        });
      const seq: string[] = [startZone];
      for (let d = 1; d < numDays; d++) {
        if (weatherByDay[d] === 'storm' && byZone.has('hcm.core')) {
          seq.push('hcm.core');
        } else if (d - 1 < others.length && (byZone.get(others[d - 1])?.length || 0) >= 2) {
          seq.push(others[d - 1]);
        } else {
          seq.push(startZone);
        }
      }
      const zoneDayIdx = new Map<string, number[]>();
      seq.forEach((zp, idx) => {
        const arr = zoneDayIdx.get(zp) || [];
        arr.push(idx);
        zoneDayIdx.set(zp, arr);
      });
      const allocated = new Array<{ zonePath: string; pool: AdaptedSite[] }>(numDays);
      for (const [zp, indices] of zoneDayIdx.entries()) {
        const pool = byZone.get(zp) || [];
        if (indices.length === 1) {
          allocated[indices[0]] = { zonePath: zp, pool };
        } else {
          const clusters = kMedoidsPartition(pool, indices.length);
          indices.forEach((dayI, kI) => {
            allocated[dayI] = { zonePath: zp, pool: clusters[kI] || pool };
          });
        }
      }
      dayPools.push(...allocated);
    }
  }

  // Phase 3 & 4: Optimize each day with Greedy Ratio Insertion + 2-Opt / Relocate / Swap Local Search
  const usedSiteIds = new Set<string>();
  const usedRestIds = new Set<string>();
  const daysOut: ItineraryDay[] = [];
  let totalSites = 0;
  let totalMeals = 0;
  let totalDistM = 0;
  let totalTicketVnd = 0;
  let totalFoodVnd = 0;

  const visitScale =
    typeof options?.visitScaleOverride === 'number'
      ? options.visitScaleOverride
      : PACE_CONFIG[pace].visitScale;
  const maxStops = PACE_CONFIG[pace].maxStops;
  const maxLegM = TRANSPORT_CONFIG[mode].maxLegM;
  const budgetVnd = req.budgetVnd && req.budgetVnd > 0 ? req.budgetVnd : null;
  const budgetPerMealVnd = budgetVnd
    ? Math.round((budgetVnd * 0.55) / Math.max(1, numDays * 2.5))
    : null;

  for (let dIdx = 0; dIdx < numDays; dIdx++) {
    const { zonePath: primaryZone, pool: rawPool } = dayPools[dIdx] || {
      zonePath: effectiveZone,
      pool: [],
    };
    const dayWeather = weatherByDay[dIdx];
    const thisDayStart =
      dIdx === 0 && typeof options?.firstDayStartOverrideMin === 'number'
        ? options.firstDayStartOverrideMin
        : dayStartMin;

    let dayCandidates = rawPool.filter((c) => !usedSiteIds.has(c.site.id));
    if (dayWeather === 'storm') {
      let indoorSafe = dayCandidates.filter(
        (c) =>
          c.meta.spaceType === 'indoor' &&
          !c.meta.experienceTags.includes('beach_island') &&
          !c.meta.experienceTags.includes('nature_eco') &&
          c.meta.accessType !== 'island'
      );
      if (indoorSafe.length < 2) {
        indoorSafe = candidates.filter(
          (c) =>
            !usedSiteIds.has(c.site.id) &&
            c.meta.spaceType === 'indoor' &&
            !c.meta.experienceTags.includes('beach_island') &&
            !c.meta.experienceTags.includes('nature_eco') &&
            c.meta.accessType !== 'island'
        );
      }
      dayCandidates = indoorSafe;
      warnings.push(
        `Ngày ${dIdx + 1} có cảnh báo giông bão — đã kích hoạt chế độ an toàn, chỉ giữ các điểm trong nhà.`
      );
    }

    const anchorLat =
      dIdx === 0 || !dayCandidates.length
        ? req.startLat
        : dayCandidates.slice(0, 5).reduce((a, b) => a + b.site.lat, 0) /
          Math.min(5, dayCandidates.length);
    const anchorLng =
      dIdx === 0 || !dayCandidates.length
        ? req.startLng
        : dayCandidates.slice(0, 5).reduce((a, b) => a + b.site.lng, 0) /
          Math.min(5, dayCandidates.length);

    const dayMealBuffer =
      req.includeMeals !== false && dayEndMin - thisDayStart >= 300 ? 35 : 0;
    const effectiveDayEnd = Math.max(thisDayStart + 45, dayEndMin - dayMealBuffer);
    const remainingTicketCap = budgetVnd
      ? Math.max(
          0,
          Math.floor(budgetVnd * (req.includeMeals !== false ? 0.45 : 0.95)) -
            totalTicketVnd
        )
      : null;

    const evaluateSeq = (seq: AdaptedSite[]) => {
      let curLat = anchorLat;
      let curLng = anchorLng;
      let curMin = thisDayStart;
      let totalUtil = 0;
      let travelMinSum = 0;
      let distMSum = 0;
      let ticketSum = 0;
      let zoneSwitches = 0;
      let prevZone: string | null = null;
      let firstAccess: string | null = null;
      const cats: string[] = [];
      const stops: ScheduledStop[] = [];

      for (let i = 0; i < seq.length; i++) {
        const item = seq[i];
        if (!firstAccess) firstAccess = item.meta.accessType;
        else if (item.meta.accessType !== firstAccess) return null;

        if (
          remainingTicketCap !== null &&
          !mustSet.has(item.site.id) &&
          ticketSum + item.meta.ticketVnd > remainingTicketCap
        ) {
          return null;
        }

        const tr = estimateTravel(
          curLat,
          curLng,
          item.site.lat,
          item.site.lng,
          mode,
          trafficFactor,
          curMin,
          activeHazards
        );
        if (i > 0 && tr.meters > maxLegM) return null;

        const arrivalMin = curMin + tr.minutes;
        const visitMin = Math.max(
          20,
          Math.round(item.meta.recommendedVisitMinutes * visitScale)
        );
        const startMin = findFeasibleStart(
          arrivalMin,
          visitMin,
          item.meta.openingWindows,
          effectiveDayEnd
        );
        if (startMin === null) return null;
        const endMin = startMin + visitMin;
        ticketSum += item.meta.ticketVnd;

        const sc = scoreSite(item, {
          visitMin: startMin,
          weather: dayWeather,
          preferredTags: prefTags,
          visitedIds: visitedSet,
          catsSoFar: cats,
          mustIds: mustSet,
          continuityIds: continuitySet,
        });
        if (prevZone && prevZone !== item.meta.zonePath) zoneSwitches++;
        prevZone = item.meta.zonePath;
        totalUtil += sc.score;
        travelMinSum += tr.minutes;
        distMSum += tr.meters;
        cats.push(item.site.category);
        stops.push({
          item,
          arrivalMin,
          startMin,
          endMin,
          visitMinutes: visitMin,
          travelMinutes: tr.minutes,
          travelMeters: tr.meters,
          utility: sc.score,
          reasons: sc.reasons,
        });
        curLat = item.site.lat;
        curLng = item.site.lng;
        curMin = endMin;
      }

      const obj = totalUtil - 0.18 * (travelMinSum / 60) - 0.45 * zoneSwitches;
      return { obj, stops, travelMinSum, distMSum };
    };

    // Multi-slot pre-ranking (09:00, 12:30, 15:30, 19:00) keeping 100% mustSet + top rest up to 16
    const probeSlots = [540, 750, 930, 1140].filter(
      (m) => m >= thisDayStart - 30 && m <= dayEndMin
    );
    const effectiveProbes =
      probeSlots.length > 0 ? probeSlots : [Math.round((thisDayStart + dayEndMin) / 2)];
    const staticRank = (a: AdaptedSite) => {
      let bestU = -1e9;
      for (const pm of effectiveProbes) {
        const u = scoreSite(a, {
          visitMin: pm,
          weather: dayWeather,
          preferredTags: prefTags,
          visitedIds: visitedSet,
          catsSoFar: [],
          mustIds: mustSet,
          continuityIds: continuitySet,
        }).score;
        if (u > bestU) bestU = u;
      }
      return (
        bestU -
        0.012 *
          Math.min(
            40,
            calculateDistanceMeters(anchorLat, anchorLng, a.site.lat, a.site.lng) / 1000
          )
      );
    };
    const rankedAll = [...dayCandidates].sort((a, b) => staticRank(b) - staticRank(a));
    const mustPool = rankedAll.filter((s) => mustSet.has(s.site.id));
    const restPool = rankedAll.filter((s) => !mustSet.has(s.site.id));
    const pool = [...mustPool, ...restPool].slice(0, 16);

    const greedyFill = (startSeq: AdaptedSite[]) => {
      let seq = [...startSeq];
      const usedLocal = new Set(seq.map((s) => s.site.id));
      while (seq.length < maxStops) {
        const curEval = evaluateSeq(seq) || {
          obj: -1e9,
          stops: [],
          travelMinSum: 0,
          distMSum: 0,
        };
        const curEnd = curEval.stops.length
          ? curEval.stops[curEval.stops.length - 1].endMin
          : thisDayStart;
        let bestRatio = -1e9;
        let nextSeq: AdaptedSite[] | null = null;
        let pickedId = '';

        for (const cand of pool) {
          if (usedLocal.has(cand.site.id)) continue;
          for (let pos = 0; pos <= seq.length; pos++) {
            const trial = [...seq.slice(0, pos), cand, ...seq.slice(pos)];
            const ev = evaluateSeq(trial);
            if (!ev) continue;
            const dObj = ev.obj - curEval.obj;
            const newEnd = ev.stops.length ? ev.stops[ev.stops.length - 1].endMin : curEnd;
            const dTime = Math.max(20, newEnd - curEnd);
            const ratio =
              (dObj + (mustSet.has(cand.site.id) ? 5 : 0)) / Math.pow(dTime, 0.65);
            if (ratio > bestRatio) {
              bestRatio = ratio;
              nextSeq = trial;
              pickedId = cand.site.id;
            }
          }
        }
        if (!nextSeq) break;
        seq = nextSeq;
        usedLocal.add(pickedId);
      }
      return seq;
    };

    const localSearch = (seq: AdaptedSite[]) => {
      let bSeq = [...seq];
      let bEv = evaluateSeq(bSeq) || {
        obj: 0,
        stops: [],
        travelMinSum: 0,
        distMSum: 0,
      };
      for (let pass = 0; pass < 3; pass++) {
        let improved = false;
        // 1. 2-Opt
        for (let i = 0; i < bSeq.length - 1; i++) {
          for (let j = i + 1; j < bSeq.length; j++) {
            const trial = [
              ...bSeq.slice(0, i),
              ...bSeq.slice(i, j + 1).reverse(),
              ...bSeq.slice(j + 1),
            ];
            const ev = evaluateSeq(trial);
            if (ev && ev.obj > bEv.obj + 1e-4) {
              bSeq = trial;
              bEv = ev;
              improved = true;
            }
          }
        }
        // 2. Relocate
        for (let i = 0; i < bSeq.length; i++) {
          const item = bSeq[i];
          const rem = [...bSeq.slice(0, i), ...bSeq.slice(i + 1)];
          for (let j = 0; j < bSeq.length; j++) {
            if (i === j) continue;
            const trial = [...rem.slice(0, j), item, ...rem.slice(j)];
            const ev = evaluateSeq(trial);
            if (ev && ev.obj > bEv.obj + 1e-4) {
              bSeq = trial;
              bEv = ev;
              improved = true;
            }
          }
        }
        // 3. Swap-Out-In
        const usedIds = new Set(bSeq.map((s) => s.site.id));
        const unused = pool.filter((c) => !usedIds.has(c.site.id)).slice(0, 6);
        for (let i = 0; i < bSeq.length; i++) {
          if (mustSet.has(bSeq[i].site.id)) continue;
          for (const cand of unused) {
            const trial = [...bSeq.slice(0, i), cand, ...bSeq.slice(i + 1)];
            const ev = evaluateSeq(trial);
            if (ev && ev.obj > bEv.obj + 1e-4) {
              bSeq = trial;
              bEv = ev;
              improved = true;
              break;
            }
          }
          if (improved) break;
        }
        if (!improved) break;
      }
      return { seq: bSeq, ev: bEv };
    };

    let curRes = localSearch(greedyFill([]));
    let bestSeq = curRes.seq;
    let bestEv = curRes.ev;

    // 6 deterministic ILS Shake iterations
    for (let iter = 0; iter < 6; iter++) {
      const removable = curRes.seq
        .map((s, idx) => (mustSet.has(s.site.id) ? -1 : idx))
        .filter((idx) => idx >= 0);
      if (removable.length === 0) break;
      const kRm = Math.min(removable.length, curRes.seq.length >= 4 ? 2 : 1);
      const rmSet = new Set<number>();
      for (let r = 0; r < kRm; r++) {
        rmSet.add(removable[(iter * 3 + r + dIdx) % removable.length]);
      }
      const shaken = curRes.seq.filter((_, idx) => !rmSet.has(idx));
      const candRes = localSearch(greedyFill(shaken));
      if (candRes.ev.obj > bestEv.obj + 1e-4) {
        bestSeq = candRes.seq;
        bestEv = candRes.ev;
        curRes = candRes;
      } else if (candRes.ev.obj >= curRes.ev.obj - 0.04) {
        curRes = candRes;
      }
    }

    bestEv.stops.forEach((st) => {
      usedSiteIds.add(st.item.site.id);
      totalTicketVnd += st.item.meta.ticketVnd;
    });

    // Phase 4: Dynamic Meal-Slot Insertion
    const timeline: ItineraryTimelineItem[] = [];
    const insertedAfter = new Map<number, ItineraryTimelineItem[]>();
    let dayMeals = 0;

    if (req.includeMeals !== false && bestEv.stops.length > 0 && safeRestaurants.length > 0) {
      const maxDetourRef = mode === 'walking' ? 1500 : 4500;
      for (const spec of MEAL_SPECS) {
        if (spec.slot === 'breakfast' && thisDayStart > 510) continue;
        if (spec.slot === 'lunch' && (thisDayStart > 780 || dayEndMin < 750)) continue;
        if (
          spec.slot === 'cafe' &&
          (!PACE_CONFIG[pace].includeCafe || thisDayStart > 930 || dayEndMin < 990)
        ) {
          continue;
        }
        if (spec.slot === 'dinner' && dayEndMin < 1110) continue;

        let gapIdx = -1;
        let mealTime = spec.target;
        let aLat = bestEv.stops[0].item.site.lat;
        let aLng = bestEv.stops[0].item.site.lng;
        let bLat = aLat;
        let bLng = aLng;

        if (spec.slot === 'breakfast') {
          gapIdx = -1;
          mealTime = Math.max(thisDayStart, spec.window[0]);
        } else {
          let bestDiff = 10000;
          bestEv.stops.forEach((st, idx) => {
            const ct = st.endMin + 5;
            if (ct >= spec.window[0] - 35 && ct <= spec.window[1] + 30) {
              const diff = Math.abs(ct - spec.target);
              if (diff < bestDiff) {
                bestDiff = diff;
                gapIdx = idx;
                mealTime = Math.max(spec.window[0] - 20, ct);
                aLat = st.item.site.lat;
                aLng = st.item.site.lng;
                if (idx + 1 < bestEv.stops.length) {
                  bLat = bestEv.stops[idx + 1].item.site.lat;
                  bLng = bestEv.stops[idx + 1].item.site.lng;
                } else {
                  bLat = aLat;
                  bLng = aLng;
                }
              }
            }
          });
          if (gapIdx === -1) {
            if (
              spec.slot === 'dinner' &&
              bestEv.stops[bestEv.stops.length - 1].endMin <= dayEndMin - 35
            ) {
              gapIdx = bestEv.stops.length - 1;
              mealTime = Math.max(
                spec.window[0],
                bestEv.stops[gapIdx].endMin + 10
              );
              aLat = bestEv.stops[gapIdx].item.site.lat;
              aLng = bestEv.stops[gapIdx].item.site.lng;
              bLat = aLat;
              bLng = aLng;
            } else {
              continue;
            }
          }
        }

        const direct = calculateDistanceMeters(aLat, aLng, bLat, bLng);
        let chosen: NearbyRestaurant | null = null;
        let chosenScore = -1;
        let chosenDetour = 0;

        for (const r of safeRestaurants) {
          if (usedRestIds.has(r.id)) continue;
          const slots =
            r.mealSlots && r.mealSlots.length > 0
              ? r.mealSlots
              : inferRestaurantMealSlots(r.name, r.cuisine);
          if (!slots.includes(spec.slot as never)) continue;
          const dAr = calculateDistanceMeters(aLat, aLng, r.lat, r.lng);
          if (dAr > maxDetourRef * 2.2) continue;
          const dRb = calculateDistanceMeters(r.lat, r.lng, bLat, bLng);
          const detour = Math.max(0, dAr + dRb - direct);
          const avgPriceR = estimateRestaurantAvgVnd(r.priceRange);
          const budgetScore =
            !budgetPerMealVnd || avgPriceR <= budgetPerMealVnd
              ? 1.0
              : Math.max(0.2, budgetPerMealVnd / Math.max(1, avgPriceR));
          const sc =
            0.48 * Math.exp(-detour / maxDetourRef) +
            0.34 * Math.max(0, Math.min(1, (r.rating - 3.5) / 1.5)) +
            0.18 * budgetScore;
          if (sc > chosenScore) {
            chosenScore = sc;
            chosen = r;
            chosenDetour = detour;
          }
        }
        if (!chosen) continue;

        usedRestIds.add(chosen.id);
        dayMeals++;
        const avgPrice = estimateRestaurantAvgVnd(chosen.priceRange);
        const tr = estimateTravel(aLat, aLng, chosen.lat, chosen.lng, mode, trafficFactor);
        const arr = insertedAfter.get(gapIdx) || [];
        arr.push({
          order: 0,
          itemType: 'meal',
          siteId: null,
          restaurantId: chosen.id,
          mealSlot: spec.slot,
          title: chosen.name,
          subtitle: `${chosen.cuisine} · ${chosen.priceRange}`,
          zonePath: primaryZone,
          spaceType: 'indoor',
          lat: chosen.lat,
          lng: chosen.lng,
          arrivalTime: formatHhmm(mealTime),
          departureTime: formatHhmm(mealTime + spec.duration),
          durationMinutes: spec.duration,
          travelFromPrevMinutes: tr.minutes,
          travelFromPrevMeters: tr.meters,
          detourMeters: Math.round(chosenDetour),
          estimatedCostVnd: avgPrice,
          score: Number(chosenScore.toFixed(3)),
          imageUrl: chosen.imageUrl,
          reasons: [
            `Phục vụ ${spec.labelVi} đúng khung ${formatHhmm(mealTime)}`,
            `Chỉ lệch tuyến ~${Math.round(chosenDetour)}m · Đánh giá ${chosen.rating.toFixed(1)}★`,
          ],
        });
        insertedAfter.set(gapIdx, arr);
      }
    }

    // Assemble strictly chronological timeline with ZERO time overlaps & hard opening-window check
    let order = 1;
    let cursorMin = thisDayStart;
    let prevCoords: [number, number] | null = null;
    let acceptedMeals = 0;
    let acceptedFoodVnd = 0;

    for (const m of insertedAfter.get(-1) || []) {
      const mStart = Math.max(cursorMin, parseHhmm(m.arrivalTime, cursorMin));
      const mEnd = mStart + m.durationMinutes;
      if (bestEv.stops.length > 0) {
        const trFirst = estimateTravel(
          m.lat,
          m.lng,
          bestEv.stops[0].item.site.lat,
          bestEv.stops[0].item.site.lng,
          mode,
          trafficFactor,
          mEnd,
          activeHazards
        );
        if (
          mEnd <= dayEndMin &&
          findFeasibleStart(
            mEnd + trFirst.minutes,
            bestEv.stops[0].visitMinutes,
            bestEv.stops[0].item.meta.openingWindows,
            dayEndMin
          ) !== null
        ) {
          timeline.push({
            ...m,
            order: order++,
            arrivalTime: formatHhmm(mStart),
            departureTime: formatHhmm(mEnd),
          });
          cursorMin = mEnd;
          prevCoords = [m.lat, m.lng];
          acceptedMeals++;
          acceptedFoodVnd += m.estimatedCostVnd;
        }
      }
    }

    bestEv.stops.forEach((st, idx) => {
      let tMove = st.travelMinutes;
      let dMove = st.travelMeters;
      let arrMin = Math.max(cursorMin, st.startMin);
      if (prevCoords) {
        const tr = estimateTravel(
          prevCoords[0],
          prevCoords[1],
          st.item.site.lat,
          st.item.site.lng,
          mode,
          trafficFactor,
          cursorMin,
          activeHazards
        );
        tMove = tr.minutes;
        dMove = tr.meters;
        arrMin = cursorMin + tr.minutes;
      }
      let visitM = st.visitMinutes;
      let feasibleStart = findFeasibleStart(
        arrMin,
        visitM,
        st.item.meta.openingWindows,
        dayEndMin
      );
      if (feasibleStart === null) {
        const compV = Math.max(25, Math.round(visitM * 0.75));
        feasibleStart = findFeasibleStart(
          arrMin,
          compV,
          st.item.meta.openingWindows,
          dayEndMin
        );
        if (feasibleStart !== null) visitM = compV;
      }
      if (feasibleStart === null) return;

      const endMin = feasibleStart + visitM;
      timeline.push({
        order: order++,
        itemType: 'site',
        siteId: st.item.site.id,
        restaurantId: null,
        mealSlot: null,
        title: st.item.name,
        subtitle: `${st.item.meta.zoneLabelVi} · ${st.item.site.category}`,
        zonePath: st.item.meta.zonePath,
        spaceType: st.item.meta.spaceType,
        lat: st.item.site.lat,
        lng: st.item.site.lng,
        arrivalTime: formatHhmm(feasibleStart),
        departureTime: formatHhmm(endMin),
        durationMinutes: visitM,
        travelFromPrevMinutes: tMove,
        travelFromPrevMeters: dMove,
        detourMeters: 0,
        estimatedCostVnd: st.item.meta.ticketVnd,
        score: Number(Math.min(1, st.utility).toFixed(3)),
        imageUrl: st.item.site.coverImage,
        reasons: st.reasons,
      });
      cursorMin = endMin;
      prevCoords = [st.item.site.lat, st.item.site.lng];

      for (const m of insertedAfter.get(idx) || []) {
        const trM = estimateTravel(
          prevCoords[0],
          prevCoords[1],
          m.lat,
          m.lng,
          mode,
          trafficFactor,
          cursorMin,
          activeHazards
        );
        const mStart = Math.max(
          cursorMin + trM.minutes,
          parseHhmm(m.arrivalTime, cursorMin + trM.minutes)
        );
        const mEnd = mStart + m.durationMinutes;
        if (mEnd > dayEndMin) continue;
        if (idx + 1 < bestEv.stops.length) {
          const nxt = bestEv.stops[idx + 1];
          const trAfter = estimateTravel(
            m.lat,
            m.lng,
            nxt.item.site.lat,
            nxt.item.site.lng,
            mode,
            trafficFactor,
            mEnd,
            activeHazards
          );
          if (
            findFeasibleStart(
              mEnd + trAfter.minutes,
              Math.max(25, Math.round(nxt.visitMinutes * 0.75)),
              nxt.item.meta.openingWindows,
              dayEndMin
            ) === null
          ) {
            continue;
          }
        }
        timeline.push({
          ...m,
          order: order++,
          arrivalTime: formatHhmm(mStart),
          departureTime: formatHhmm(mEnd),
          travelFromPrevMinutes: trM.minutes,
          travelFromPrevMeters: trM.meters,
        });
        cursorMin = mEnd;
        prevCoords = [m.lat, m.lng];
        acceptedMeals++;
        acceptedFoodVnd += m.estimatedCostVnd;
      }
    });

    dayMeals = acceptedMeals;
    totalFoodVnd += acceptedFoodVnd;

    const zNode = GEO_ZONES.find((z) => z.path === primaryZone);
    const zLabel = zNode?.labelVi || 'TP. Hồ Chí Minh';
    const visitSum = bestEv.stops.reduce((acc, s) => acc + s.visitMinutes, 0);
    totalSites += bestEv.stops.length;
    totalMeals += dayMeals;
    totalDistM += bestEv.distMSum;

    daysOut.push({
      dayIndex: dIdx + 1,
      themeTitle: `Ngày ${dIdx + 1}: ${zLabel}`,
      primaryZonePath: primaryZone,
      weatherCondition: dayWeather,
      totalDistanceKm: Number((bestEv.distMSum / 1000).toFixed(2)),
      totalTravelMinutes: bestEv.travelMinSum,
      totalVisitMinutes: visitSum,
      timeline,
    });
  }

  return {
    itineraryId: `itin-local-${Date.now().toString(36)}`,
    zonePath: effectiveZone,
    numDays,
    transportMode: mode,
    pace,
    summary: {
      totalSites,
      totalMeals,
      totalDistanceKm: Number((totalDistM / 1000).toFixed(2)),
      estimatedTicketVnd: totalTicketVnd,
      estimatedFoodVnd: totalFoodVnd,
      estimatedTotalVnd: totalTicketVnd + totalFoodVnd,
      solverRuntimeMs: Math.max(1, Date.now() - t0),
      algorithm: 'context-aware-toptw-ils-v1-local',
    },
    warnings: Array.from(new Set(warnings)),
    days: daysOut,
  };
}

export function replanMultiDayItineraryLocal(
  req: ItineraryReplanRequest,
  allSites: HeritageSite[],
  activeHazards: MapHazardItem[] = []
): ItineraryReplanResponse {
  const dayIdx = Math.max(1, Math.min(req.numDays, req.currentDayIndex));
  const remDays = Math.max(1, req.numDays - dayIdx + 1);

  const plannedToday: ItineraryWeather =
    req.plannedWeatherByDay[dayIdx - 1] || 'clear';
  let liveToday: ItineraryWeather =
    req.liveWeatherByDay[dayIdx - 1] || plannedToday;

  const isHighPrev =
    req.previousSeverity === 'warning' || req.previousSeverity === 'critical';
  const rainTriggerProb = isHighPrev ? 60 : 70;
  const trafficTriggerMult = isHighPrev ? 1.55 : 1.65;

  if ((req.windKmh || 0) >= 45) liveToday = 'storm';
  else if ((req.feelsLikeC || 30) >= 37 && (liveToday === 'clear' || liveToday === 'cloudy')) {
    liveToday = 'extreme_heat';
  } else if ((req.precipitationProb || 0) >= rainTriggerProb && (liveToday === 'clear' || liveToday === 'cloudy')) {
    liveToday = 'rain';
  }

  const triggers: DisruptionTrigger[] = [];
  let severity: 'info' | 'opportunity' | 'warning' | 'critical' = 'info';
  const bump = (s: 'info' | 'opportunity' | 'warning' | 'critical') => {
    const rank = { info: 1, opportunity: 2, warning: 3, critical: 4 };
    if (rank[s] > rank[severity]) severity = s;
  };

  if (liveToday === 'storm') {
    bump('critical');
    triggers.push({
      type: 'storm_alert',
      title: 'Cảnh báo giông bão / gió giật mạnh',
      detail: 'Đã kích hoạt chế độ an toàn: chỉ giữ các điểm trong nhà.',
    });
  } else if ((plannedToday === 'clear' || plannedToday === 'cloudy') && liveToday === 'rain') {
    bump('warning');
    triggers.push({
      type: 'weather_clear_to_rain',
      title: `Trời chuyển mưa bất ngờ (${Math.max(req.precipitationProb || 0, 75)}%)`,
      detail: 'Gợi ý chuyển các điểm ngoài trời sắp tới sang không gian trong nhà.',
    });
  } else if ((plannedToday === 'rain' || plannedToday === 'storm') && (liveToday === 'clear' || liveToday === 'cloudy')) {
    bump('opportunity');
    triggers.push({
      type: 'weather_rain_to_clear',
      title: 'Trời hửng nắng đẹp bất ngờ!',
      detail: 'Đã mở khóa lại các điểm ngoài trời, biển & ngắm hoàng hôn hấp dẫn hơn.',
    });
  } else if (liveToday === 'extreme_heat') {
    bump('warning');
    triggers.push({
      type: 'extreme_heat',
      title: `Nắng nóng gay gắt (${Math.round(req.feelsLikeC || 37)}°C)`,
      detail: 'Đã ưu tiên điểm trong nhà có máy lạnh khung giữa trưa.',
    });
  }

  if ((req.trafficDelayFactor || 1) >= trafficTriggerMult) {
    bump('warning');
    triggers.push({
      type: 'heavy_traffic',
      title: `Kẹt xe nặng (thời gian đi tăng x${(req.trafficDelayFactor || 1).toFixed(1)})`,
      detail: 'Đã tối ưu cụm điểm gần vị trí hiện tại để tránh trễ giờ đóng cửa.',
    });
  }

  const floodHazards = activeHazards.filter(
    (h) => h.hazardType === 'flood' && h.severity !== 'low'
  );
  if (floodHazards.length > 0) {
    bump('critical');
    triggers.push({
      type: 'flood_alert',
      title: `Phát hiện ${floodHazards.length} vùng cảnh báo ngập lụt realtime`,
      detail: `Đã tự động né các điểm trong vùng ngập (${floodHazards[0].title}).`,
    });
  }

  if (req.droppedSiteIds.length > 0 || (req.forceAddSiteIds?.length || 0) > 0) {
    triggers.push({
      type: 'user_mid_trip_edit',
      title: 'Cập nhật theo lựa chọn giữa hành trình',
      detail: 'Đã giữ nguyên các điểm đã đi và tối ưu lại phần hành trình còn lại.',
    });
  }

  const remWeather: ItineraryWeather[] = Array.from({ length: remDays }, (_, off) => {
    if (off === 0) return liveToday;
    const idx = dayIdx - 1 + off;
    return req.liveWeatherByDay[idx] || req.plannedWeatherByDay[idx] || 'clear';
  });

  const completedSet = new Set(req.completedSiteIds);
  const excluded = Array.from(new Set([...req.completedSiteIds, ...req.droppedSiteIds]));
  const mustIds = Array.from(
    new Set([...req.lockedSiteIds, ...(req.forceAddSiteIds || [])])
  ).filter((id) => !completedSet.has(id));

  const curTimeMin = parseHhmm(req.currentTime, 660);
  let driftMinutes = 0;
  if (req.plannedCurrentTime) {
    const plannedMin = parseHhmm(req.plannedCurrentTime, curTimeMin);
    driftMinutes = curTimeMin - plannedMin;
    if (driftMinutes <= -15) {
      bump('opportunity');
      triggers.push({
        type: 'schedule_ahead',
        title: `Bạn đang đi sớm hơn kế hoạch ${Math.abs(driftMinutes)} phút!`,
        detail: 'Đã kéo sớm khung giờ phần còn lại và đề xuất thêm điểm vào khoảng thời gian dư.',
      });
    } else if (driftMinutes >= 15 && driftMinutes <= 35) {
      bump('warning');
      triggers.push({
        type: 'schedule_overstay_mild',
        title: `Lệch tiến độ +${driftMinutes} phút (ở lại tham quan lâu hơn dự kiến)`,
        detail: 'Có phương án nén nhẹ thời lượng (~22%) để giữ trọn lộ trình.',
      });
    } else if (driftMinutes > 35) {
      bump('warning');
      triggers.push({
        type: 'schedule_overstay_heavy',
        title: `Trễ tiến độ +${driftMinutes} phút — nguy cơ trễ domino giờ đóng cửa`,
        detail:
          completedSet.size === 0
            ? 'Chưa đi điểm nào hôm nay: đề xuất dời trọn lịch trình sang ngày mai.'
            : 'Đã tái tối ưu phần còn lại từ giờ thực tế.',
      });
    }
  }

  const recommendedPlan = planMultiDayItineraryLocal(
    {
      numDays: remDays,
      zonePath: req.zonePath,
      startLat: req.currentLat,
      startLng: req.currentLng,
      transportMode: req.transportMode,
      pace: req.pace,
      preferredTags: req.preferredTags,
      dayStartTime: req.dayStartTime,
      dayEndTime: req.dayEndTime,
      budgetVnd: req.budgetVnd,
      includeMeals: req.includeMeals,
      weatherByDay: remWeather,
      visitedSiteIds: req.completedSiteIds,
      mustIncludeSiteIds: mustIds,
      excludedSiteIds: excluded,
      trafficDelayFactor: req.trafficDelayFactor,
      language: req.language,
    },
    allSites,
    activeHazards,
    {
      continuitySiteIds: req.originalRemainingSiteIds,
      firstDayStartOverrideMin: curTimeMin,
    }
  );
  recommendedPlan.days.forEach((d, off) => {
    d.dayIndex = dayIdx + off;
  });

  const alternatives: ItineraryAlternative[] = [];

  // Alternative A: Visit-Time Compression (~22%, floor 0.68)
  if (driftMinutes >= 15 || (req.trafficDelayFactor || 1) >= trafficTriggerMult) {
    const compScale = Math.max(
      0.68,
      Number((PACE_CONFIG[req.pace || 'balanced'].visitScale * 0.78).toFixed(2))
    );
    const compressed = planMultiDayItineraryLocal(
      {
        numDays: remDays,
        zonePath: req.zonePath,
        startLat: req.currentLat,
        startLng: req.currentLng,
        transportMode: req.transportMode,
        pace: req.pace,
        preferredTags: req.preferredTags,
        dayStartTime: req.dayStartTime,
        dayEndTime: req.dayEndTime,
        budgetVnd: req.budgetVnd,
        includeMeals: req.includeMeals,
        weatherByDay: remWeather,
        visitedSiteIds: req.completedSiteIds,
        mustIncludeSiteIds: Array.from(
          new Set([
            ...mustIds,
            ...req.originalRemainingSiteIds.filter((id) => !excluded.includes(id)),
          ])
        ),
        excludedSiteIds: excluded,
        trafficDelayFactor: req.trafficDelayFactor,
        language: req.language,
      },
      allSites,
      activeHazards,
      {
        continuitySiteIds: req.originalRemainingSiteIds,
        firstDayStartOverrideMin: curTimeMin,
        visitScaleOverride: compScale,
      }
    );
    compressed.days.forEach((d, off) => {
      d.dayIndex = dayIdx + off;
    });
    alternatives.push({
      strategyId: 'visit_compression',
      label: 'Nén nhẹ thời lượng mỗi điểm (~22%) để giữ trọn toàn bộ điểm còn lại',
      plan: compressed,
    });
  }

  // Alternative B: Shift Entire Schedule to Next Day (when Day 1 unstarted & heavily delayed/storm/flood)
  if (
    completedSet.size === 0 &&
    (driftMinutes > 35 ||
      (req.trafficDelayFactor || 1) >= trafficTriggerMult ||
      liveToday === 'storm' ||
      floodHazards.length > 0)
  ) {
    const shiftedWeather: ItineraryWeather[] = Array.from(
      { length: remDays },
      (_, i) => (i + 1 < remWeather.length ? remWeather[i + 1] : 'clear')
    );
    const shifted = planMultiDayItineraryLocal(
      {
        numDays: remDays,
        zonePath: req.zonePath,
        startLat: req.currentLat,
        startLng: req.currentLng,
        transportMode: req.transportMode,
        pace: req.pace,
        preferredTags: req.preferredTags,
        dayStartTime: req.dayStartTime,
        dayEndTime: req.dayEndTime,
        budgetVnd: req.budgetVnd,
        includeMeals: req.includeMeals,
        weatherByDay: shiftedWeather,
        visitedSiteIds: [],
        mustIncludeSiteIds: mustIds,
        excludedSiteIds: req.droppedSiteIds,
        trafficDelayFactor: 1.0,
        language: req.language,
      },
      allSites,
      [],
      { continuitySiteIds: req.originalRemainingSiteIds }
    );
    shifted.days.forEach((d, off) => {
      d.dayIndex = dayIdx + off;
    });
    alternatives.push({
      strategyId: 'shift_schedule_next_day',
      label: `Dời toàn bộ lịch trình ${remDays} ngày sang ngày mai (${req.dayStartTime || '08:00'}) để giữ trọn vẹn mọi điểm đến`,
      plan: shifted,
    });
  }

  // Alternative C: Spare-Time Bonus Suggestions
  const dayEndMinVal = parseHhmm(req.dayEndTime, 1200);
  const firstTl = recommendedPlan.days[0]?.timeline || [];
  const lastEndMin =
    firstTl.length > 0
      ? parseHhmm(firstTl[firstTl.length - 1].departureTime, curTimeMin)
      : curTimeMin;
  const spareMinutes = Math.max(0, dayEndMinVal - Math.max(curTimeMin, lastEndMin));
  if (driftMinutes <= -15 || (completedSet.size > 0 && spareMinutes >= 75)) {
    if (
      driftMinutes > -15 &&
      !triggers.some((t) => t.type === 'schedule_ahead')
    ) {
      bump('opportunity');
      triggers.push({
        type: 'spare_time_available',
        title: `Còn dư ~${spareMinutes} phút trống trong hôm nay!`,
        detail: 'Bạn đã hoàn thành sớm hơn dự kiến. Có thể chèn thêm 1–2 di tích/quán đặc sản gần đây.',
      });
    }
    const bonus = planMultiDayItineraryLocal(
      {
        numDays: remDays,
        zonePath: req.zonePath,
        startLat: req.currentLat,
        startLng: req.currentLng,
        transportMode: req.transportMode,
        pace: 'packed',
        preferredTags: req.preferredTags,
        dayStartTime: req.dayStartTime,
        dayEndTime: req.dayEndTime,
        budgetVnd: req.budgetVnd,
        includeMeals: req.includeMeals,
        weatherByDay: remWeather,
        excludeVisited: true,
        visitedSiteIds: req.completedSiteIds,
        mustIncludeSiteIds: mustIds,
        excludedSiteIds: excluded,
        trafficDelayFactor: req.trafficDelayFactor,
        language: req.language,
      },
      allSites,
      activeHazards,
      {
        continuitySiteIds: req.originalRemainingSiteIds,
        firstDayStartOverrideMin: curTimeMin,
      }
    );
    bonus.days.forEach((d, off) => {
      d.dayIndex = dayIdx + off;
    });
    alternatives.push({
      strategyId: 'spare_time_bonus_stops',
      label: 'Đề xuất bổ sung thêm địa điểm gần đây vào khoảng thời gian còn trống hôm nay',
      plan: bonus,
    });
  }
  if (
    remDays >= 2 &&
    (liveToday === 'rain' || liveToday === 'storm') &&
    remWeather.slice(1).some((w) => w === 'clear' || w === 'cloudy')
  ) {
    const sunnyOff =
      1 + remWeather.slice(1).findIndex((w) => w === 'clear' || w === 'cloudy');
    const swapped = planMultiDayItineraryLocal(
      {
        numDays: remDays,
        zonePath: req.zonePath,
        startLat: req.currentLat,
        startLng: req.currentLng,
        transportMode: req.transportMode,
        pace: req.pace,
        preferredTags: Array.from(
          new Set([...(req.preferredTags || []), 'beach_island', 'nature_eco', 'photo_checkin'])
        ),
        dayStartTime: req.dayStartTime,
        dayEndTime: req.dayEndTime,
        budgetVnd: req.budgetVnd,
        includeMeals: req.includeMeals,
        weatherByDay: remWeather,
        visitedSiteIds: req.completedSiteIds,
        mustIncludeSiteIds: mustIds,
        excludedSiteIds: excluded,
        trafficDelayFactor: req.trafficDelayFactor,
        language: req.language,
      },
      allSites,
      activeHazards,
      { firstDayStartOverrideMin: parseHhmm(req.currentTime, 660) }
    );
    swapped.days.forEach((d, off) => {
      d.dayIndex = dayIdx + off;
    });
    alternatives.push({
      strategyId: 'cross_day_weather_swap',
      label: `Đẩy điểm ngoài trời sang Ngày ${dayIdx + sunnyOff} (nắng đẹp) · Hôm nay ưu tiên trong nhà`,
      plan: swapped,
    });
  }

  const newRemIds: string[] = [];
  recommendedPlan.days.forEach((d) =>
    d.timeline.forEach((it) => {
      if (it.itemType === 'site' && it.siteId && !completedSet.has(it.siteId)) {
        newRemIds.push(it.siteId);
      }
    })
  );
  const origSet = new Set(req.originalRemainingSiteIds.filter((id) => !completedSet.has(id)));
  const newSet = new Set(newRemIds);
  const day0Sites = (recommendedPlan.days[0]?.timeline || []).filter(
    (it) => it.itemType === 'site'
  );
  const indoorAfter = day0Sites.length
    ? Number(
        (day0Sites.filter((it) => it.spaceType === 'indoor').length / day0Sites.length).toFixed(3)
      )
    : 0;

  return {
    itineraryId: req.itineraryId,
    shouldNotifyUser:
      triggers.length > 0 &&
      (severity !== 'info' ||
        newRemIds.some((id) => !origSet.has(id)) ||
        req.originalRemainingSiteIds.some((id) => !newSet.has(id))),
    severity,
    triggers,
    diffSummary: {
      completedFrozenIds: req.completedSiteIds,
      keptSiteIds: newRemIds.filter((id) => origSet.has(id)),
      removedSiteIds: req.originalRemainingSiteIds.filter(
        (id) => origSet.has(id) && !newSet.has(id)
      ),
      addedSiteIds: newRemIds.filter((id) => !origSet.has(id)),
      indoorRatioBefore: req.originalIndoorRatio ?? indoorAfter,
      indoorRatioAfter: indoorAfter,
    },
    recommendedPlan,
    alternatives,
  };
}

// Snake-case -> camelCase mappers for Backend API responses
export function mapBackendPlan(raw: Record<string, unknown>): MultiDayItineraryResponse {
  const s = (raw.summary || {}) as Record<string, unknown>;
  const rawDays = Array.isArray(raw.days) ? (raw.days as Record<string, unknown>[]) : [];
  return {
    itineraryId: String(raw.itinerary_id || ''),
    zonePath: String(raw.zone_path || 'hcm'),
    numDays: Number(raw.num_days || 1),
    transportMode: (raw.transport_mode || 'motorbike') as ItineraryTransport,
    pace: (raw.pace || 'balanced') as ItineraryPace,
    summary: {
      totalSites: Number(s.total_sites || 0),
      totalMeals: Number(s.total_meals || 0),
      totalDistanceKm: Number(s.total_distance_km || 0),
      estimatedTicketVnd: Number(s.estimated_ticket_vnd || 0),
      estimatedFoodVnd: Number(s.estimated_food_vnd || 0),
      estimatedTotalVnd: Number(s.estimated_total_vnd || 0),
      solverRuntimeMs: Number(s.solver_runtime_ms || 0),
      algorithm: String(s.algorithm || 'context-aware-toptw-ils-v1'),
    },
    warnings: Array.isArray(raw.warnings) ? (raw.warnings as string[]) : [],
    days: rawDays.map((d) => ({
      dayIndex: Number(d.day_index || 1),
      themeTitle: String(d.theme_title || ''),
      primaryZonePath: String(d.primary_zone_path || 'hcm.core'),
      weatherCondition: (d.weather_condition || 'clear') as ItineraryWeather,
      totalDistanceKm: Number(d.total_distance_km || 0),
      totalTravelMinutes: Number(d.total_travel_minutes || 0),
      totalVisitMinutes: Number(d.total_visit_minutes || 0),
      timeline: (Array.isArray(d.timeline) ? (d.timeline as Record<string, unknown>[]) : []).map(
        (it) => ({
          order: Number(it.order || 0),
          itemType: (it.item_type || 'site') as 'site' | 'meal',
          siteId: (it.site_id as string | null) ?? null,
          restaurantId: (it.restaurant_id as string | null) ?? null,
          mealSlot: (it.meal_slot as string | null) ?? null,
          title: String(it.title || ''),
          subtitle: String(it.subtitle || ''),
          zonePath: String(it.zone_path || 'hcm.core'),
          spaceType: String(it.space_type || 'outdoor'),
          lat: Number(it.lat || 0),
          lng: Number(it.lng || 0),
          arrivalTime: String(it.arrival_time || '08:00'),
          departureTime: String(it.departure_time || '09:00'),
          durationMinutes: Number(it.duration_minutes || 45),
          travelFromPrevMinutes: Number(it.travel_from_prev_minutes || 0),
          travelFromPrevMeters: Number(it.travel_from_prev_meters || 0),
          detourMeters: Number(it.detour_meters || 0),
          estimatedCostVnd: Number(it.estimated_cost_vnd || 0),
          score: Number(it.score || 0),
          imageUrl: String(it.image_url || ''),
          reasons: Array.isArray(it.reasons) ? (it.reasons as string[]) : [],
        })
      ),
    })),
  };
}

export async function requestMultiDayItinerary(
  req: MultiDayItineraryRequest,
  allSites: HeritageSite[],
  activeHazards: MapHazardItem[] = []
): Promise<{ plan: MultiDayItineraryResponse; fromBackend: boolean }> {
  if (shouldTryBackendProxy()) {
    const res = await apiRequest<Record<string, unknown>>('/api/v1/ai/itinerary/plan', {
      method: 'POST',
      timeoutMs: 8000,
      body: {
        num_days: req.numDays,
        zone_path: req.zonePath,
        start_lat: req.startLat,
        start_lng: req.startLng,
        transport_mode: req.transportMode,
        pace: req.pace,
        preferred_tags: req.preferredTags || [],
        day_start_time: req.dayStartTime || '08:00',
        day_end_time: req.dayEndTime || '20:00',
        budget_vnd: req.budgetVnd ?? null,
        include_meals: req.includeMeals !== false,
        weather_by_day: req.weatherByDay || [],
        exclude_visited: Boolean(req.excludeVisited),
        allow_island_transfer: Boolean(req.allowIslandTransfer),
        must_include_site_ids: req.mustIncludeSiteIds || [],
        excluded_site_ids: req.excludedSiteIds || [],
        traffic_delay_factor: req.trafficDelayFactor || 1.0,
        live_hazard_sync: true,
        language: req.language || 'vi',
      },
    });
    if (res.ok && res.data) {
      return { plan: mapBackendPlan(res.data), fromBackend: true };
    }
  }
  return {
    plan: planMultiDayItineraryLocal(req, allSites, activeHazards),
    fromBackend: false,
  };
}

export async function requestItineraryReplan(
  req: ItineraryReplanRequest,
  allSites: HeritageSite[],
  activeHazards: MapHazardItem[] = []
): Promise<{ result: ItineraryReplanResponse; fromBackend: boolean }> {
  if (shouldTryBackendProxy()) {
    const res = await apiRequest<Record<string, unknown>>('/api/v1/ai/itinerary/replan', {
      method: 'POST',
      timeoutMs: 8000,
      body: {
        itinerary_id: req.itineraryId,
        zone_path: req.zonePath,
        num_days: req.numDays,
        current_day_index: req.currentDayIndex,
        current_time: req.currentTime,
        current_lat: req.currentLat,
        current_lng: req.currentLng,
        transport_mode: req.transportMode,
        pace: req.pace,
        preferred_tags: req.preferredTags || [],
        day_start_time: req.dayStartTime || '08:00',
        day_end_time: req.dayEndTime || '20:00',
        budget_vnd: req.budgetVnd ?? null,
        include_meals: req.includeMeals !== false,
        completed_site_ids: req.completedSiteIds,
        locked_site_ids: req.lockedSiteIds,
        dropped_site_ids: req.droppedSiteIds,
        force_add_site_ids: req.forceAddSiteIds || [],
        planned_weather_by_day: req.plannedWeatherByDay,
        live_weather_by_day: req.liveWeatherByDay,
        precipitation_prob: req.precipitationProb || 0,
        wind_kmh: req.windKmh || 0,
        feels_like_c: req.feelsLikeC || 30,
        traffic_delay_factor: req.trafficDelayFactor || 1.0,
        original_remaining_site_ids: req.originalRemainingSiteIds,
        original_indoor_ratio: req.originalIndoorRatio ?? null,
        planned_current_time: req.plannedCurrentTime ?? null,
        previous_severity: req.previousSeverity ?? null,
        live_hazard_sync: true,
        language: req.language || 'vi',
      },
    });
    if (res.ok && res.data) {
      const d = res.data;
      const diff = (d.diff_summary || {}) as Record<string, unknown>;
      const alts = Array.isArray(d.alternatives)
        ? (d.alternatives as Record<string, unknown>[]).map((a) => ({
            strategyId: String(a.strategy_id || ''),
            label: String(a.label || ''),
            plan: mapBackendPlan((a.plan || {}) as Record<string, unknown>),
          }))
        : [];
      return {
        result: {
          itineraryId: String(d.itinerary_id || req.itineraryId),
          shouldNotifyUser: Boolean(d.should_notify_user),
          severity: (d.severity || 'info') as ItineraryReplanResponse['severity'],
          triggers: Array.isArray(d.triggers) ? (d.triggers as DisruptionTrigger[]) : [],
          diffSummary: {
            completedFrozenIds: (diff.completed_frozen_ids as string[]) || [],
            keptSiteIds: (diff.kept_site_ids as string[]) || [],
            removedSiteIds: (diff.removed_site_ids as string[]) || [],
            addedSiteIds: (diff.added_site_ids as string[]) || [],
            indoorRatioBefore: Number(diff.indoor_ratio_before || 0),
            indoorRatioAfter: Number(diff.indoor_ratio_after || 0),
          },
          recommendedPlan: mapBackendPlan((d.recommended_plan || {}) as Record<string, unknown>),
          alternatives: alts,
        },
        fromBackend: true,
      };
    }
  }
  return {
    result: replanMultiDayItineraryLocal(req, allSites, activeHazards),
    fromBackend: false,
  };
}
