import { ExperienceTag } from '../types/heritage';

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
