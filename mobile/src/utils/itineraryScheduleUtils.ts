import { ExperienceTag } from '../types/heritage';
import {
  ItineraryDay,
  ItineraryTransport,
} from '../types/itinerary';
import { calculateDistanceMeters } from './geoUtils';

// ---------------------------------------------------------------------------
// 1. Zone <-> Experience Tag Compatibility Rules (Geographic Sanity)
// ---------------------------------------------------------------------------
export const ALLOWED_TAGS_BY_ZONE: Record<string, ExperienceTag[]> = {
  hcm: [
    'history',
    'architecture',
    'museum',
    'spiritual',
    'beach_island',
    'nature_eco',
    'photo_checkin',
    'local_life',
    'nightlife',
  ],
  'hcm.core': [
    'history',
    'architecture',
    'museum',
    'spiritual',
    'photo_checkin',
    'local_life',
    'nightlife',
  ],
  'hcm.suburban': [
    'history',
    'nature_eco',
    'beach_island',
    'spiritual',
    'photo_checkin',
    'local_life',
  ],
  'hcm.binh_duong': [
    'history',
    'architecture',
    'spiritual',
    'nature_eco',
    'photo_checkin',
    'local_life',
  ],
  'hcm.vung_tau': [
    'beach_island',
    'history',
    'architecture',
    'museum',
    'spiritual',
    'nature_eco',
    'photo_checkin',
    'local_life',
    'nightlife',
  ],
  'hcm.con_dao': [
    'beach_island',
    'history',
    'museum',
    'spiritual',
    'nature_eco',
    'photo_checkin',
  ],
};

export function getAllowedTagsForZone(zonePath: string): ExperienceTag[] {
  return ALLOWED_TAGS_BY_ZONE[zonePath] || ALLOWED_TAGS_BY_ZONE.hcm;
}

export function getZoneTagHint(zonePath: string): string | null {
  switch (zonePath) {
    case 'hcm.core':
      return 'Nội thành TP.HCM tập trung di sản, bảo tàng, kiến trúc, ẩm thực & đêm (không gồm Biển đảo / Sinh thái rừng).';
    case 'hcm.binh_duong':
      return 'Bình Dương phù hợp di tích, nhà cổ, chùa cổ, làng nghề & sinh thái (không có Biển đảo).';
    case 'hcm.suburban':
      return 'Củ Chi – Cần Giờ nổi bật lịch sử địa đạo, rừng ngập mặn sinh thái & ven biển Cần Giờ.';
    case 'hcm.vung_tau':
      return 'Vũng Tàu kết hợp biển đảo, hải đăng, kiến trúc cổ, tâm linh & ẩm thực biển.';
    case 'hcm.con_dao':
      return 'Côn Đảo chuyên di tích lịch sử, tâm linh, biển đảo & vườn quốc gia sinh thái.';
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// 2. Date & Time Helpers
// ---------------------------------------------------------------------------
const WEEKDAY_SHORT_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

export function toLocalDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDateIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(y, m - 1, d);
}

export function addDaysIso(iso: string, offsetDays: number): string {
  const dt = parseLocalDateIso(iso);
  dt.setDate(dt.getDate() + offsetDays);
  return toLocalDateIso(dt);
}

export function formatTripDateLabel(iso: string, includeYear = false): string {
  const dt = parseLocalDateIso(iso);
  const wd = WEEKDAY_SHORT_VI[dt.getDay()];
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return includeYear ? `${wd}, ${dd}/${mm}/${dt.getFullYear()}` : `${wd}, ${dd}/${mm}`;
}

export function parseHhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  const safeH = Number.isFinite(h) ? Math.max(0, Math.min(23, h)) : 8;
  const safeM = Number.isFinite(m) ? Math.max(0, Math.min(59, m)) : 0;
  return safeH * 60 + safeM;
}

export function formatMinutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 45, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatVndInputDisplay(rawDigits: string): string {
  const digits = rawDigits.replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('vi-VN');
}

// ---------------------------------------------------------------------------
// 3. Smart Current-Time Awareness (Avoid 08:00 schedules when today is late!)
// ---------------------------------------------------------------------------
export interface SmartDefaultSchedule {
  startDateIso: string;
  dayStartTime: string;
  dayEndTime: string;
  autoShiftedToTomorrow: boolean;
  note: string | null;
}

export function resolveSmartDefaultSchedule(
  now: Date = new Date()
): SmartDefaultSchedule {
  const todayIso = toLocalDateIso(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  // After 19:00, daytime heritage sites are closing -> default to tomorrow 08:00
  if (nowMinutes >= 19 * 60) {
    return {
      startDateIso: addDaysIso(todayIso, 1),
      dayStartTime: '08:00',
      dayEndTime: '19:30',
      autoShiftedToTomorrow: true,
      note: `Bây giờ đã là ${formatMinutesToHhmm(nowMinutes)}, tự động gợi ý khởi hành từ ngày mai (08:00).`,
    };
  }

  // Between 08:00 and 18:59 -> start from next rounded 30-min slot today
  if (nowMinutes > 8 * 60) {
    const nextSlot = Math.min(19 * 60, Math.ceil((nowMinutes + 10) / 30) * 30);
    const endMinutes = Math.min(22 * 60, Math.max(19 * 60 + 30, nextSlot + 180));
    return {
      startDateIso: todayIso,
      dayStartTime: formatMinutesToHhmm(nextSlot),
      dayEndTime: formatMinutesToHhmm(endMinutes),
      autoShiftedToTomorrow: false,
      note: `Đi hôm nay: tự chỉnh giờ bắt đầu từ ${formatMinutesToHhmm(nextSlot)} theo giờ hiện tại.`,
    };
  }

  return {
    startDateIso: todayIso,
    dayStartTime: '08:00',
    dayEndTime: '19:30',
    autoShiftedToTomorrow: false,
    note: null,
  };
}

export interface TodayTimeWarning {
  isToday: boolean;
  isTooLateForToday: boolean;
  isStartInPast: boolean;
  effectiveStartTime: string;
  effectiveEndTime: string;
  message: string | null;
}

export function evaluateTodayTimeWarning(
  startDateIso: string,
  dayStartTime: string,
  dayEndTime: string,
  now: Date = new Date()
): TodayTimeWarning {
  const todayIso = toLocalDateIso(now);
  if (startDateIso !== todayIso) {
    return {
      isToday: false,
      isTooLateForToday: false,
      isStartInPast: false,
      effectiveStartTime: dayStartTime,
      effectiveEndTime: dayEndTime,
      message: null,
    };
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowLabel = formatMinutesToHhmm(nowMinutes);
  const startMins = parseHhmmToMinutes(dayStartTime);
  const endMins = parseHhmmToMinutes(dayEndTime);

  // Too late if current time is >= 20:30 or within 60 mins of dayEndTime
  if (nowMinutes >= 20 * 60 + 30 || nowMinutes >= endMins - 60) {
    const clampedStart = Math.min(22 * 60, Math.ceil((nowMinutes + 5) / 15) * 15);
    const clampedEnd = Math.min(23 * 60 + 30, Math.max(endMins, clampedStart + 90));
    return {
      isToday: true,
      isTooLateForToday: true,
      isStartInPast: true,
      effectiveStartTime: formatMinutesToHhmm(clampedStart),
      effectiveEndTime: formatMinutesToHhmm(clampedEnd),
      message: `Hiện đã là ${nowLabel}, đã quá muộn cho khung giờ hôm nay (${dayStartTime}–${dayEndTime}). Nên chuyển sang ngày mai lúc 08:00.`,
    };
  }

  if (startMins < nowMinutes) {
    const nextSlot = Math.min(endMins - 60, Math.ceil((nowMinutes + 10) / 30) * 30);
    const effectiveStart = formatMinutesToHhmm(Math.max(startMins, nextSlot));
    return {
      isToday: true,
      isTooLateForToday: false,
      isStartInPast: true,
      effectiveStartTime: effectiveStart,
      effectiveEndTime: dayEndTime,
      message: `Giờ bắt đầu ${dayStartTime} đã qua (hiện tại ${nowLabel}). Ngày 1 sẽ tự động bắt đầu từ ${effectiveStart}.`,
    };
  }

  return {
    isToday: true,
    isTooLateForToday: false,
    isStartInPast: false,
    effectiveStartTime: dayStartTime,
    effectiveEndTime: dayEndTime,
    message: null,
  };
}

// ---------------------------------------------------------------------------
// 4. Reorder Stops in a Day's Timeline & Recalculate Arrival / Travel Times
// ---------------------------------------------------------------------------
function estimateTravelMinutesByMode(
  meters: number,
  transportMode: ItineraryTransport
): number {
  if (meters <= 0) return 0;
  const speedKmh =
    transportMode === 'walking' ? 4.5 : transportMode === 'car' ? 22 : 24;
  const roadMeters = meters * 1.32;
  return Math.max(2, Math.round((roadMeters / 1000 / speedKmh) * 60));
}

export interface TimelineWindowConflict {
  order: number;
  siteId: string;
  title: string;
  arrivalTime: string;
  departureTime: string;
  openingHours: string;
  warning: string;
}

function parseOpeningWindowsSimple(hours: string): Array<[number, number]> {
  const cleaned = (hours || '').trim();
  if (!cleaned || /24\/7|cả ngày|24 giờ/i.test(cleaned)) {
    return [[0, 24 * 60]];
  }
  const windows: Array<[number, number]> = [];
  const regex = /(\d{1,2})[:h](\d{2})\s*[-–—]\s*(\d{1,2})[:h](\d{2})/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(cleaned)) !== null) {
    const s = Number(m[1]) * 60 + Number(m[2]);
    const e = Number(m[3]) * 60 + Number(m[4]);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
      windows.push([s, e]);
    }
  }
  return windows.length > 0 ? windows : [[0, 24 * 60]];
}

export function validateTimelineOpeningWindows(
  day: ItineraryDay,
  openingHoursBySiteId: Record<string, string>
): TimelineWindowConflict[] {
  const conflicts: TimelineWindowConflict[] = [];
  for (const item of day.timeline || []) {
    if (item.itemType !== 'site' || !item.siteId) continue;
    const rawHours = openingHoursBySiteId[item.siteId];
    if (!rawHours) continue;
    const windows = parseOpeningWindowsSimple(rawHours);
    const arr = parseHhmmToMinutes(item.arrivalTime);
    const dep = parseHhmmToMinutes(item.departureTime);
    const fitsAny = windows.some(([openM, closeM]) => arr >= openM - 20 && dep <= closeM);
    if (!fitsAny) {
      conflicts.push({
        order: item.order,
        siteId: item.siteId,
        title: item.title,
        arrivalTime: item.arrivalTime,
        departureTime: item.departureTime,
        openingHours: rawHours,
        warning: `${item.title} (${item.arrivalTime}–${item.departureTime}) lệch giờ mở cửa (${rawHours}).`,
      });
    }
  }
  return conflicts;
}

export function reorderDayTimeline(
  day: ItineraryDay,
  fromIndex: number,
  toIndex: number,
  transportMode: ItineraryTransport,
  options?: {
    lockedCompletedSiteIds?: ReadonlySet<string>;
  }
): ItineraryDay {
  const list = Array.isArray(day.timeline) ? [...day.timeline] : [];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return day;
  }

  // Do not allow reordering stops that are already photo-verified/checked-in
  const locked = options?.lockedCompletedSiteIds;
  if (locked) {
    const aId = list[fromIndex]?.siteId;
    const bId = list[toIndex]?.siteId;
    if ((aId && locked.has(aId)) || (bId && locked.has(bId))) {
      return day;
    }
  }

  const [moved] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, moved);

  const firstOriginalStart = day.timeline[0]?.arrivalTime || '08:00';
  let cursorMins = parseHhmmToMinutes(firstOriginalStart);
  let totalDistMeters = 0;
  let totalTravelMins = 0;
  let totalVisitMins = 0;

  const rebuilt = list.map((item, idx) => {
    let travelMeters = 0;
    let travelMins = 0;
    if (idx > 0) {
      const prev = list[idx - 1];
      if (
        Number.isFinite(prev.lat) &&
        Number.isFinite(prev.lng) &&
        Number.isFinite(item.lat) &&
        Number.isFinite(item.lng)
      ) {
        travelMeters = Math.round(
          calculateDistanceMeters(prev.lat, prev.lng, item.lat, item.lng)
        );
        travelMins = estimateTravelMinutesByMode(travelMeters, transportMode);
      }
      cursorMins += travelMins;
    }

    const duration = Math.max(15, Number(item.durationMinutes || 45));
    const arrivalTime = formatMinutesToHhmm(cursorMins);
    const departureTime = formatMinutesToHhmm(cursorMins + duration);
    cursorMins += duration;

    totalDistMeters += travelMeters;
    totalTravelMins += travelMins;
    totalVisitMins += duration;

    return {
      ...item,
      order: idx + 1,
      travelFromPrevMeters: travelMeters,
      travelFromPrevMinutes: travelMins,
      arrivalTime,
      departureTime,
    };
  });

  return {
    ...day,
    totalDistanceKm: Number((totalDistMeters / 1000).toFixed(2)),
    totalTravelMinutes: totalTravelMins,
    totalVisitMinutes: totalVisitMins,
    timeline: rebuilt,
  };
}
