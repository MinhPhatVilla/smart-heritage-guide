import {
  BestTimeSlot,
  BudgetTier,
  ExperienceTag,
  GeoAccessType,
  GeoZoneNode,
  HeritageCategory,
  MealSlot,
  OpeningPreset,
  PriceTier,
  SiteTourMeta,
  SpaceType,
} from '../types/heritage';

/**
 * Cây vùng địa lý phân cấp (Hierarchical Geo-Zones) dùng chung toàn hệ thống.
 * - Chọn vùng cha (`hcm`) tự động bao hàm tất cả vùng con (`hcm.*`).
 * - Hỗ trợ nhận diện tự động vùng từ tọa độ GPS bằng Point-in-Polygon.
 * - Mở rộng tỉnh/thành mới (Hà Nội, Đà Nẵng, Phú Quốc...) chỉ cần thêm node vào mảng này.
 */
export interface GeoZonePolygonNode extends GeoZoneNode {
  polygon?: [number, number][]; // [lng, lat]
  extraPolygons?: [number, number][][];
}

export const GEO_ZONES: GeoZonePolygonNode[] = [
  {
    id: 'vn',
    parentId: null,
    path: 'vn',
    level: 'country',
    labelVi: 'Toàn Việt Nam',
    labelEn: 'All Vietnam',
    accessType: 'mainland',
    center: [10.7775, 106.699],
  },
  {
    id: 'hcm',
    parentId: 'vn',
    path: 'hcm',
    level: 'destination',
    labelVi: 'TP. Hồ Chí Minh (Mở rộng)',
    labelEn: 'Greater Ho Chi Minh City',
    accessType: 'mainland',
    center: [10.7775, 106.699],
  },
  {
    id: 'hcm.con_dao',
    parentId: 'hcm',
    path: 'hcm.con_dao',
    level: 'zone',
    labelVi: 'Đặc khu Côn Đảo',
    labelEn: 'Con Dao Islands',
    accessType: 'island',
    center: [8.693, 106.609],
    polygon: [
      [106.45, 8.55],
      [106.82, 8.55],
      [106.82, 8.85],
      [106.45, 8.85],
      [106.45, 8.55],
    ],
  },
  {
    id: 'hcm.vung_tau',
    parentId: 'hcm',
    path: 'hcm.vung_tau',
    level: 'zone',
    labelVi: 'Bà Rịa – Vũng Tàu & Biển',
    labelEn: 'Ba Ria - Vung Tau Coast',
    accessType: 'mainland',
    center: [10.346, 107.0843],
    polygon: [
      [106.96, 10.28],
      [107.62, 10.28],
      [107.62, 10.8],
      [107.02, 10.8],
      [106.96, 10.6],
      [106.96, 10.28],
    ],
  },
  {
    id: 'hcm.binh_duong',
    parentId: 'hcm',
    path: 'hcm.binh_duong',
    level: 'zone',
    labelVi: 'Khu vực Bình Dương',
    labelEn: 'Binh Duong Area',
    accessType: 'mainland',
    center: [10.9804, 106.6519],
    polygon: [
      [106.54, 10.885],
      [106.96, 10.885],
      [106.96, 11.52],
      [106.35, 11.52],
      [106.54, 11.05],
      [106.54, 10.885],
    ],
  },
  {
    id: 'hcm.suburban',
    parentId: 'hcm',
    path: 'hcm.suburban',
    level: 'zone',
    labelVi: 'Ngoại thành (Củ Chi · Cần Giờ)',
    labelEn: 'Suburban HCMC (Cu Chi & Can Gio)',
    accessType: 'mainland',
    center: [10.5065, 106.8835],
    polygon: [
      [106.32, 10.94],
      [106.64, 10.94],
      [106.64, 11.24],
      [106.32, 11.24],
      [106.32, 10.94],
    ],
    extraPolygons: [
      [
        [106.73, 10.35],
        [107.02, 10.35],
        [107.02, 10.66],
        [106.73, 10.66],
        [106.73, 10.35],
      ],
    ],
  },
  {
    id: 'hcm.core',
    parentId: 'hcm',
    path: 'hcm.core',
    level: 'zone',
    labelVi: 'Nội thành TP.HCM & TP. Thủ Đức',
    labelEn: 'Central HCMC & Thu Duc City',
    accessType: 'mainland',
    center: [10.7775, 106.699],
    polygon: [
      [106.5, 10.64],
      [106.94, 10.64],
      [106.94, 10.91],
      [106.5, 10.91],
      [106.5, 10.64],
    ],
  },
];

export const LEAF_GEO_ZONES = GEO_ZONES.filter((z) => z.level === 'zone');

export const SPACE_TYPE_OPTIONS: Array<{ id: SpaceType; label: string }> = [
  { id: 'indoor', label: 'Trong nhà (có mái che)' },
  { id: 'semi_indoor', label: 'Bán ngoài trời (đền/chùa)' },
  { id: 'outdoor', label: 'Ngoài trời (biển/đồi/phố)' },
];

export const BEST_TIME_SLOT_OPTIONS: Array<{ id: BestTimeSlot; label: string }> = [
  { id: 'morning', label: 'Sáng (06–10h)' },
  { id: 'midday', label: 'Trưa (10–14h)' },
  { id: 'afternoon', label: 'Chiều (14–17h)' },
  { id: 'sunset', label: 'Hoàng hôn' },
  { id: 'evening', label: 'Buổi tối' },
];

export const EXPERIENCE_TAG_OPTIONS: Array<{ id: ExperienceTag; label: string }> = [
  { id: 'history', label: 'Lịch sử' },
  { id: 'architecture', label: 'Kiến trúc' },
  { id: 'museum', label: 'Bảo tàng' },
  { id: 'spiritual', label: 'Tâm linh' },
  { id: 'beach_island', label: 'Biển đảo' },
  { id: 'nature_eco', label: 'Sinh thái' },
  { id: 'photo_checkin', label: 'Check-in đẹp' },
  { id: 'local_life', label: 'Chợ & Đời sống' },
  { id: 'nightlife', label: 'Về đêm' },
];

export const OPENING_PRESET_OPTIONS: Array<{
  id: OpeningPreset;
  label: string;
  windows: [number, number][];
}> = [
  { id: 'daytime', label: 'Ban ngày (07:30–17:30)', windows: [[450, 1050]] },
  {
    id: 'museum_split',
    label: 'Nghỉ trưa (7:30–11:30 & 13:30–17:00)',
    windows: [
      [450, 690],
      [810, 1020],
    ],
  },
  { id: 'temple', label: 'Đền chùa (06:00–19:00)', windows: [[360, 1140]] },
  { id: 'always_open', label: 'Mở tự do 24/7', windows: [[0, 1440]] },
  { id: 'evening_only', label: 'Chiều tối (16:00–23:00)', windows: [[960, 1380]] },
  { id: 'custom', label: 'Theo giờ nhập', windows: [[450, 1050]] },
];

export const VISIT_DURATION_PRESETS = [30, 45, 60, 90, 120, 180] as const;

export const BUDGET_TIER_OPTIONS: Array<{
  id: BudgetTier;
  label: string;
  defaultVnd: number;
}> = [
  { id: 'free', label: 'Miễn phí', defaultVnd: 0 },
  { id: 'low', label: '< 50k', defaultVnd: 35000 },
  { id: 'medium', label: '50k–150k', defaultVnd: 90000 },
  { id: 'high', label: '> 150k', defaultVnd: 200000 },
];

export const MEAL_SLOT_OPTIONS: Array<{ id: MealSlot; label: string }> = [
  { id: 'breakfast', label: 'Ăn sáng' },
  { id: 'lunch', label: 'Ăn trưa' },
  { id: 'cafe', label: 'Cà phê' },
  { id: 'dinner', label: 'Ăn tối' },
];

export const PRICE_TIER_OPTIONS: Array<{
  id: PriceTier;
  label: string;
  defaultVnd: number;
}> = [
  { id: 'budget', label: 'Bình dân (< 60k)', defaultVnd: 45000 },
  { id: 'moderate', label: 'Phổ thông (60k–150k)', defaultVnd: 100000 },
  { id: 'upscale', label: 'Cao cấp (> 150k)', defaultVnd: 250000 },
];

export function pointInPolygon(
  lat: number,
  lng: number,
  ring: [number, number][]
): boolean {
  if (!ring || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function zonePathMatches(
  siteZonePath: string,
  filterPath?: string | null
): boolean {
  if (!filterPath || filterPath === 'all' || filterPath === 'vn' || filterPath === 'auto') {
    return true;
  }
  const s = (siteZonePath || '').trim().toLowerCase();
  const f = filterPath.trim().toLowerCase();
  if (!s) return true;
  return s === f || s.startsWith(`${f}.`);
}

export function resolveGeoZoneFromCoords(
  lat: number,
  lng: number,
  city = '',
  district = ''
): {
  destinationId: string;
  destinationLabelVi: string;
  zoneId: string;
  zonePath: string;
  zoneLabelVi: string;
  accessType: GeoAccessType;
} {
  const hay = `${city} ${district}`.toLowerCase();
  let chosen: GeoZonePolygonNode | undefined;

  if (hay.includes('côn đảo') || lat < 9.5) {
    chosen = GEO_ZONES.find((z) => z.id === 'hcm.con_dao');
  } else if (
    [
      'vũng tàu',
      'bà rịa',
      'long sơn',
      'long hải',
      'long đất',
      'đất đỏ',
      'phú mỹ',
      'châu đức',
      'hồ tràm',
      'hồ cốc',
      'bình châu',
      'xuyên mộc',
      'lộc an',
      'phước hải',
    ].some((k) => hay.includes(k))
  ) {
    chosen = GEO_ZONES.find((z) => z.id === 'hcm.vung_tau');
  } else if (
    ['bình dương', 'thủ dầu một', 'thuận an', 'dĩ an', 'bến cát', 'lái thiêu'].some(
      (k) => hay.includes(k)
    )
  ) {
    chosen = GEO_ZONES.find((z) => z.id === 'hcm.binh_duong');
  } else if (['củ chi', 'cần giờ', 'rừng sác'].some((k) => hay.includes(k))) {
    chosen = GEO_ZONES.find((z) => z.id === 'hcm.suburban');
  }

  if (!chosen) {
    chosen = LEAF_GEO_ZONES.find((z) => {
      const rings: [number, number][][] = [];
      if (z.polygon) rings.push(z.polygon);
      if (z.extraPolygons) rings.push(...z.extraPolygons);
      return rings.some((ring) => pointInPolygon(lat, lng, ring));
    });
  }

  if (!chosen) {
    // Fallback to nearest leaf zone center
    chosen = LEAF_GEO_ZONES.reduce((best, z) => {
      const dBest = Math.hypot(lat - best.center[0], lng - best.center[1]);
      const dCur = Math.hypot(lat - z.center[0], lng - z.center[1]);
      return dCur < dBest ? z : best;
    }, LEAF_GEO_ZONES[LEAF_GEO_ZONES.length - 1]);
  }

  const destId = chosen.parentId || 'hcm';
  const destNode = GEO_ZONES.find((z) => z.id === destId) || GEO_ZONES[1];
  return {
    destinationId: destId,
    destinationLabelVi: destNode.labelVi,
    zoneId: chosen.id,
    zonePath: chosen.path,
    zoneLabelVi: chosen.labelVi,
    accessType: chosen.accessType,
  };
}

export function parseTicketVnd(ticketPrice: string): {
  ticketVnd: number;
  budgetTier: BudgetTier;
} {
  const raw = (ticketPrice || '').trim().toLowerCase();
  if (!raw || raw.startsWith('miễn phí') || raw.includes('free')) {
    return { ticketVnd: 0, budgetTier: 'free' };
  }
  const matches = raw.match(/\d{1,3}(?:[.,]\d{3})+/g);
  let nums = matches
    ? matches.map((m) => Number(m.replace(/[.,]/g, ''))).filter(Number.isFinite)
    : [];
  if (nums.length === 0) {
    const kMatches = [...raw.matchAll(/(\d+)\s*k\b/g)];
    nums = kMatches.map((m) => Number(m[1]) * 1000).filter(Number.isFinite);
  }
  if (nums.length === 0) return { ticketVnd: 0, budgetTier: 'free' };
  const avg = Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
  if (avg <= 0) return { ticketVnd: 0, budgetTier: 'free' };
  if (avg < 50000) return { ticketVnd: avg, budgetTier: 'low' };
  if (avg <= 150000) return { ticketVnd: avg, budgetTier: 'medium' };
  return { ticketVnd: avg, budgetTier: 'high' };
}

export function inferSiteTourMeta(params: {
  siteId?: string;
  nameVi?: string;
  category: HeritageCategory;
  city?: string;
  district?: string;
  lat: number;
  lng: number;
  openingHours?: string;
  ticketPrice?: string;
  explicit?: Partial<SiteTourMeta> | null;
}): SiteTourMeta {
  const explicit = params.explicit || {};
  const hay = `${params.siteId || ''} ${params.nameVi || ''} ${params.city || ''} ${params.district || ''}`.toLowerCase();

  const resolvedGeo = resolveGeoZoneFromCoords(
    params.lat,
    params.lng,
    params.city || '',
    params.district || ''
  );
  const explicitZoneNode = explicit.zonePath
    ? GEO_ZONES.find((z) => z.path === explicit.zonePath || z.id === explicit.zonePath)
    : undefined;

  const zonePath = explicitZoneNode?.path || resolvedGeo.zonePath;
  const zoneId = explicitZoneNode?.id || resolvedGeo.zoneId;
  const destinationId = explicitZoneNode?.parentId || resolvedGeo.destinationId;
  const zoneLabelVi = explicitZoneNode?.labelVi || resolvedGeo.zoneLabelVi;
  const accessType: GeoAccessType = explicitZoneNode?.accessType || resolvedGeo.accessType;

  const isOutdoorNature = [
    'bãi ',
    'biển',
    'hải đăng',
    'đồi ',
    'núi ',
    'đèo ',
    'rừng ',
    'vườn quốc gia',
    'công viên',
    'phố đi bộ',
    'hẻm ',
    'bến bạch đằng',
    'cầu ánh sao',
    'hồ đá xanh',
    'hồ tràm',
    'hồ cốc',
    'tháp tam thắng',
    'marina',
    'tượng chúa',
    'bình châu',
  ].some((k) => hay.includes(k));

  const isIndoor =
    params.category === 'museum' ||
    params.category === 'imperial' ||
    [
      'bảo tàng',
      'dinh ',
      'bưu điện',
      'nhà hát',
      'nhà thờ',
      'nhà cổ',
      'chợ bến thành',
      'chợ bình tây',
      'nhà tù',
      'bitexco',
      'landmark',
    ].some((k) => hay.includes(k));

  const spaceType: SpaceType =
    explicit.spaceType ||
    (isOutdoorNature && !isIndoor
      ? 'outdoor'
      : isIndoor
        ? 'indoor'
        : params.category === 'temple'
          ? 'semi_indoor'
          : 'outdoor');

  const bestTimeSlots: BestTimeSlot[] =
    explicit.bestTimeSlots && explicit.bestTimeSlots.length > 0
      ? explicit.bestTimeSlots
      : isOutdoorNature
        ? ['morning', 'sunset']
        : spaceType === 'indoor'
          ? ['morning', 'midday', 'afternoon']
          : ['morning', 'afternoon'];

  const inferredTags: ExperienceTag[] = [];
  if (params.category === 'museum' || hay.includes('bảo tàng')) {
    inferredTags.push('museum', 'history');
  }
  if (params.category === 'imperial' || ['dinh ', 'bưu điện', 'nhà hát', 'nhà thờ'].some((k) => hay.includes(k))) {
    inferredTags.push('architecture', 'history');
  }
  if (params.category === 'temple' || ['chùa', 'đền', 'miếu', 'lăng', 'tu viện'].some((k) => hay.includes(k))) {
    inferredTags.push('spiritual');
  }
  if (['bãi ', 'biển', 'côn đảo', 'hồ tràm', 'hồ cốc', 'marina'].some((k) => hay.includes(k))) {
    inferredTags.push('beach_island', 'photo_checkin');
  }
  if (['rừng ', 'núi ', 'vườn quốc gia', 'hồ đá xanh', 'suối '].some((k) => hay.includes(k))) {
    inferredTags.push('nature_eco', 'photo_checkin');
  }
  if (['chợ ', 'hẻm ', 'đường sách', 'xóm lưới'].some((k) => hay.includes(k))) {
    inferredTags.push('local_life');
  }
  if (inferredTags.length === 0) inferredTags.push('history', 'architecture');

  const experienceTags: ExperienceTag[] =
    explicit.experienceTags && explicit.experienceTags.length > 0
      ? explicit.experienceTags
      : Array.from(new Set(inferredTags)).slice(0, 4);

  const lowerHrs = (params.openingHours || '').toLowerCase();
  const inferredOpeningPreset: OpeningPreset =
    lowerHrs.includes('24/7') || lowerHrs.includes('cả ngày') || lowerHrs.includes('tự do')
      ? 'always_open'
      : lowerHrs.includes('&') || (lowerHrs.includes('11:30') && lowerHrs.includes('13:30'))
        ? 'museum_split'
        : params.category === 'temple'
          ? 'temple'
          : 'daytime';

  const openingPreset: OpeningPreset = explicit.openingPreset || inferredOpeningPreset;
  const presetObj =
    OPENING_PRESET_OPTIONS.find((p) => p.id === openingPreset) ||
    OPENING_PRESET_OPTIONS[0];

  const inferredVisitMins = ['đại nam', 'địa đạo củ chi', 'rừng sác', 'vườn quốc gia'].some((k) =>
    hay.includes(k)
  )
    ? 120
    : params.category === 'museum' || params.category === 'imperial'
      ? 75
      : ['hẻm ', 'tháp tam thắng', 'bưu điện', 'nhà thờ'].some((k) => hay.includes(k))
        ? 35
        : 50;

  const parsedTicket = parseTicketVnd(params.ticketPrice || '');

  return {
    destinationId,
    zoneId,
    zonePath,
    zoneLabelVi,
    accessType,
    spaceType,
    bestTimeSlots,
    experienceTags,
    openingPreset,
    openingWindows: explicit.openingWindows || presetObj.windows,
    recommendedVisitMinutes: explicit.recommendedVisitMinutes || inferredVisitMins,
    ticketVnd:
      typeof explicit.ticketVnd === 'number'
        ? explicit.ticketVnd
        : parsedTicket.ticketVnd,
    budgetTier: explicit.budgetTier || parsedTicket.budgetTier,
  };
}

export function inferRestaurantMealSlots(
  name: string,
  cuisine = ''
): MealSlot[] {
  const hay = `${name} ${cuisine}`.toLowerCase();
  const slots: MealSlot[] = [];
  if (['cà phê', 'cafe', 'coffee', 'trà ', 'tea', 'bánh ngọt', 'kem ', 'chè '].some((k) => hay.includes(k))) {
    slots.push('cafe');
  }
  if (['phở', 'bún', 'hủ tiếu', 'bánh mì', 'xôi', 'cháo', 'bánh khọt', 'bánh căn'].some((k) => hay.includes(k))) {
    slots.push('breakfast');
  }
  if (slots.length === 0 || ['cơm', 'hải sản', 'lẩu', 'nướng', 'ốc', 'nhà hàng', 'quán', 'phở', 'bún'].some((k) => hay.includes(k))) {
    slots.push('lunch', 'dinner');
  }
  return Array.from(new Set(slots));
}
