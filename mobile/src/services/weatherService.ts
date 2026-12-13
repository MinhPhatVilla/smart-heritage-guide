export type WeatherConditionKind =
  | 'sunny'
  | 'partly_cloudy'
  | 'cloudy'
  | 'rain'
  | 'storm';

export interface HourlyWeatherPoint {
  isoTime: string;
  hourLabel: string;
  temperatureC: number;
  rainProbabilityPercent: number;
  weatherCode: number;
}

export interface WeatherAiTourAdvice {
  indoorPreferred: boolean;
  comfortLevel: 'ideal' | 'warm' | 'rain_alert';
  headlineVi: string;
  detailVi: string;
}

export interface WeatherSnapshot {
  lat: number;
  lng: number;
  fetchedAt: string;
  isLive: boolean;
  temperatureC: number;
  apparentTemperatureC: number;
  humidityPercent: number;
  rainProbabilityPercent: number;
  next3HoursRainMaxPercent: number;
  precipitationMm: number;
  windSpeedKmh: number;
  uvIndex: number;
  weatherCode: number;
  conditionKind: WeatherConditionKind;
  conditionLabelVi: string;
  hourlyPreview: HourlyWeatherPoint[];
  aiTourAdvice: WeatherAiTourAdvice;
}

export type WeatherSeverity = 'normal' | 'rain_caution' | 'severe_storm';

export interface DailyWeatherForecast {
  dateIso: string; // YYYY-MM-DD
  labelVi: string; // e.g. "Hôm nay", "Ngày mai", "T4 · 16/12"
  weatherCode: number;
  conditionKind: WeatherConditionKind;
  conditionLabelVi: string;
  tempMaxC: number;
  tempMinC: number;
  rainProbabilityMaxPercent: number;
  precipitationSumMm: number;
  windSpeedMaxKmh: number;
  uvIndexMax: number;
  severity: WeatherSeverity;
}

export interface WeatherContextPayload {
  temperature_c: number;
  apparent_temperature_c: number;
  humidity_percent: number;
  rain_probability_percent: number;
  next_3h_rain_max_percent: number;
  condition_kind: WeatherConditionKind;
  condition_label: string;
  indoor_preferred: boolean;
  uv_index?: number;
  wind_speed_kmh?: number;
  precipitation_mm?: number;
  severity?: WeatherSeverity;
}

interface OpenMeteoForecastResponse {
  current?: {
    time?: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    precipitation?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    precipitation_probability?: number[];
    weather_code?: number[];
    uv_index?: number[];
  };
}

export function classifyWeatherCondition(code: number): {
  kind: WeatherConditionKind;
  labelVi: string;
} {
  if (code === 0) return { kind: 'sunny', labelVi: 'Trời quang đãng' };
  if (code === 1 || code === 2) {
    return { kind: 'partly_cloudy', labelVi: 'Ít mây · Nắng nhẹ' };
  }
  if (code === 3 || code === 45 || code === 48) {
    return { kind: 'cloudy', labelVi: 'Nhiều mây · Dịu mát' };
  }
  if (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82)
  ) {
    return {
      kind: 'rain',
      labelVi: code >= 63 || code >= 81 ? 'Mưa vừa đến lớn' : 'Có mưa rào nhẹ',
    };
  }
  if (code >= 95 && code <= 99) {
    return { kind: 'storm', labelVi: 'Mưa dông · Cần chú ý' };
  }
  return { kind: 'partly_cloudy', labelVi: 'Có mây nhẹ' };
}

export function buildWeatherAiAdvice(params: {
  temperatureC: number;
  apparentTemperatureC: number;
  humidityPercent: number;
  rainProbabilityPercent: number;
  next3HoursRainMaxPercent: number;
  precipitationMm: number;
  uvIndex: number;
  conditionKind: WeatherConditionKind;
}): WeatherAiTourAdvice {
  const peakRain = Math.max(
    params.rainProbabilityPercent,
    params.next3HoursRainMaxPercent
  );

  if (
    params.conditionKind === 'storm' ||
    params.precipitationMm >= 0.8 ||
    peakRain >= 60
  ) {
    return {
      indoorPreferred: true,
      comfortLevel: 'rain_alert',
      headlineVi: 'Khả năng mưa cao — AI ưu tiên điểm trong nhà',
      detailVi: `Xác suất mưa tới ${Math.round(peakRain)}% trong 3 giờ tới. Nên mang ô/áo mưa và ưu tiên Bảo tàng, Dinh thự hoặc quán ăn gần nhau.`,
    };
  }

  if (
    params.apparentTemperatureC >= 35 ||
    params.temperatureC >= 34 ||
    params.uvIndex >= 8
  ) {
    return {
      indoorPreferred: true,
      comfortLevel: 'warm',
      headlineVi: 'Trời khá nắng nóng — AI ưu tiên điểm có bóng mát',
      detailVi: `Cảm giác ngoài trời ~${Math.round(params.apparentTemperatureC)}°C, độ ẩm ${Math.round(params.humidityPercent)}%. Nên tham quan Bảo tàng/Chùa vào trưa và đi bộ ngoài trời sau 16h.`,
    };
  }

  if (peakRain >= 35) {
    return {
      indoorPreferred: false,
      comfortLevel: 'warm',
      headlineVi: 'Có thể có mưa rào nhẹ — Nên mang theo ô gấp',
      detailVi: `Nhiệt độ ${Math.round(params.temperatureC)}°C, độ ẩm ${Math.round(params.humidityPercent)}%, xác suất mưa ${Math.round(peakRain)}%. Phù hợp kết hợp di tích ngoài trời và điểm dừng chân ẩm thực.`,
    };
  }

  return {
    indoorPreferred: false,
    comfortLevel: 'ideal',
    headlineVi: 'Thời tiết đẹp — Lý tưởng để đi bộ khám phá',
    detailVi: `Nhiệt độ ${Math.round(params.temperatureC)}°C, độ ẩm ${Math.round(params.humidityPercent)}%, khả năng mưa thấp (${Math.round(peakRain)}%). Rất thuận lợi cho tour đi bộ & chụp ảnh di sản.`,
  };
}

function formatHourLabel(isoTime: string): string {
  const match = /T(\d{2}):\d{2}/.exec(isoTime);
  return match ? `${match[1]}h` : isoTime.slice(-5);
}

export function parseOpenMeteoResponse(
  raw: OpenMeteoForecastResponse,
  lat: number,
  lng: number,
  nowIso: string = new Date().toISOString()
): WeatherSnapshot {
  const cur = raw.current ?? {};
  const hourly = raw.hourly ?? {};

  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const probs = Array.isArray(hourly.precipitation_probability)
    ? hourly.precipitation_probability
    : [];
  const codes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
  const uvs = Array.isArray(hourly.uv_index) ? hourly.uv_index : [];

  const temperatureC = Number.isFinite(cur.temperature_2m)
    ? Number(cur.temperature_2m)
    : Number(temps[0] ?? 30);
  const apparentTemperatureC = Number.isFinite(cur.apparent_temperature)
    ? Number(cur.apparent_temperature)
    : temperatureC + 2;
  const humidityPercent = Number.isFinite(cur.relative_humidity_2m)
    ? Math.max(0, Math.min(100, Math.round(Number(cur.relative_humidity_2m))))
    : 74;
  const precipitationMm = Number.isFinite(cur.precipitation)
    ? Math.max(0, Number(cur.precipitation))
    : 0;
  const windSpeedKmh = Number.isFinite(cur.wind_speed_10m)
    ? Math.max(0, Math.round(Number(cur.wind_speed_10m)))
    : 10;
  const weatherCode = Number.isFinite(cur.weather_code)
    ? Number(cur.weather_code)
    : Number(codes[0] ?? 2);
  const uvIndex = Number.isFinite(uvs[0]) ? Math.max(0, Number(uvs[0])) : 4;

  const rainProbabilityPercent = Number.isFinite(probs[0])
    ? Math.max(0, Math.min(100, Math.round(Number(probs[0]))))
    : precipitationMm > 0
      ? 80
      : 15;

  const next3Probs = probs
    .slice(0, 4)
    .filter((p) => Number.isFinite(p))
    .map((p) => Math.max(0, Math.min(100, Math.round(Number(p)))));
  const next3HoursRainMaxPercent =
    next3Probs.length > 0 ? Math.max(...next3Probs) : rainProbabilityPercent;

  const hourlyPreview: HourlyWeatherPoint[] = times.slice(0, 4).map((t, idx) => ({
    isoTime: t,
    hourLabel: idx === 0 ? 'Hiện tại' : formatHourLabel(t),
    temperatureC: Math.round(Number(temps[idx] ?? temperatureC)),
    rainProbabilityPercent: Math.max(
      0,
      Math.min(100, Math.round(Number(probs[idx] ?? rainProbabilityPercent)))
    ),
    weatherCode: Number(codes[idx] ?? weatherCode),
  }));

  const { kind, labelVi } = classifyWeatherCondition(weatherCode);
  const aiTourAdvice = buildWeatherAiAdvice({
    temperatureC,
    apparentTemperatureC,
    humidityPercent,
    rainProbabilityPercent,
    next3HoursRainMaxPercent,
    precipitationMm,
    uvIndex,
    conditionKind: kind,
  });

  return {
    lat,
    lng,
    fetchedAt: nowIso,
    isLive: true,
    temperatureC: Math.round(temperatureC * 10) / 10,
    apparentTemperatureC: Math.round(apparentTemperatureC * 10) / 10,
    humidityPercent,
    rainProbabilityPercent,
    next3HoursRainMaxPercent,
    precipitationMm,
    windSpeedKmh,
    uvIndex: Math.round(uvIndex * 10) / 10,
    weatherCode,
    conditionKind: kind,
    conditionLabelVi: labelVi,
    hourlyPreview,
    aiTourAdvice,
  };
}

export function toWeatherContextPayload(
  snapshot: WeatherSnapshot | null | undefined
): WeatherContextPayload | undefined {
  if (!snapshot) return undefined;
  const severity = classifyWeatherSeverity({
    conditionKind: snapshot.conditionKind,
    rainProbabilityMaxPercent: Math.max(
      snapshot.rainProbabilityPercent,
      snapshot.next3HoursRainMaxPercent
    ),
    precipitationSumMm: snapshot.precipitationMm,
    windSpeedMaxKmh: snapshot.windSpeedKmh,
  });
  return {
    temperature_c: snapshot.temperatureC,
    apparent_temperature_c: snapshot.apparentTemperatureC,
    humidity_percent: snapshot.humidityPercent,
    rain_probability_percent: snapshot.rainProbabilityPercent,
    next_3h_rain_max_percent: snapshot.next3HoursRainMaxPercent,
    condition_kind: snapshot.conditionKind,
    condition_label: snapshot.conditionLabelVi,
    indoor_preferred: snapshot.aiTourAdvice.indoorPreferred || severity !== 'normal',
    uv_index: snapshot.uvIndex,
    wind_speed_kmh: snapshot.windSpeedKmh,
    precipitation_mm: snapshot.precipitationMm,
    severity,
  };
}

export function classifyWeatherSeverity(params: {
  conditionKind: WeatherConditionKind;
  rainProbabilityMaxPercent: number;
  precipitationSumMm: number;
  windSpeedMaxKmh: number;
}): WeatherSeverity {
  if (
    params.conditionKind === 'storm' ||
    params.precipitationSumMm >= 25 ||
    params.windSpeedMaxKmh >= 45 ||
    (params.rainProbabilityMaxPercent >= 85 && params.precipitationSumMm >= 15)
  ) {
    return 'severe_storm';
  }
  if (
    params.conditionKind === 'rain' ||
    params.rainProbabilityMaxPercent >= 55 ||
    params.precipitationSumMm >= 3
  ) {
    return 'rain_caution';
  }
  return 'normal';
}

export function formatDayLabelVi(dateIso: string, indexOffset?: number): string {
  if (indexOffset === 0) return 'Hôm nay';
  if (indexOffset === 1) return 'Ngày mai';
  const parts = dateIso.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateIso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const dd = parts[2] < 10 ? `0${parts[2]}` : `${parts[2]}`;
  const mm = parts[1] < 10 ? `0${parts[1]}` : `${parts[1]}`;
  return `${dayNames[d.getDay()]} · ${dd}/${mm}`;
}

export function dailyForecastToWeatherContext(
  day: DailyWeatherForecast
): WeatherContextPayload {
  const avgTemp = Math.round((day.tempMaxC + day.tempMinC) / 2);
  return {
    temperature_c: day.tempMaxC,
    apparent_temperature_c: Math.max(day.tempMaxC, avgTemp + 2),
    humidity_percent: day.severity === 'normal' ? 68 : 84,
    rain_probability_percent: day.rainProbabilityMaxPercent,
    next_3h_rain_max_percent: day.rainProbabilityMaxPercent,
    condition_kind: day.conditionKind,
    condition_label: day.conditionLabelVi,
    indoor_preferred: day.severity !== 'normal',
    uv_index: day.uvIndexMax,
    wind_speed_kmh: day.windSpeedMaxKmh,
    precipitation_mm: day.precipitationSumMm,
    severity: day.severity,
  };
}

export function findBestClearDay(
  dailyForecasts: DailyWeatherForecast[],
  afterDateIso?: string
): DailyWeatherForecast | null {
  if (!Array.isArray(dailyForecasts) || dailyForecasts.length === 0) return null;
  const candidates = dailyForecasts.filter((d) =>
    afterDateIso ? d.dateIso > afterDateIso : true
  );
  const pool = candidates.length > 0 ? candidates : dailyForecasts;

  const normalDays = pool.filter((d) => d.severity === 'normal');
  if (normalDays.length > 0) {
    // Prefer the soonest clear day with low rain probability
    return [...normalDays].sort(
      (a, b) =>
        a.rainProbabilityMaxPercent - b.rainProbabilityMaxPercent ||
        a.dateIso.localeCompare(b.dateIso)
    )[0];
  }
  // Fallback: least severe / lowest precipitation day
  return [...pool].sort(
    (a, b) =>
      a.precipitationSumMm - b.precipitationSumMm ||
      a.rainProbabilityMaxPercent - b.rainProbabilityMaxPercent
  )[0];
}

interface OpenMeteoDailyResponse {
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
    precipitation_sum?: number[];
    wind_speed_10m_max?: number[];
    uv_index_max?: number[];
  };
}

export function buildFallbackSevenDayForecast(): DailyWeatherForecast[] {
  const result: DailyWeatherForecast[] = [];
  const base = new Date();
  for (let i = 0; i < 7; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = d.getMonth() + 1 < 10 ? `0${d.getMonth() + 1}` : `${d.getMonth() + 1}`;
    const dd = d.getDate() < 10 ? `0${d.getDate()}` : `${d.getDate()}`;
    const dateIso = `${yyyy}-${mm}-${dd}`;
    const code = i === 2 ? 61 : 1;
    const { kind, labelVi } = classifyWeatherCondition(code);
    const rainProb = i === 2 ? 65 : 20;
    const precip = i === 2 ? 6.5 : 0.2;
    const wind = i === 2 ? 22 : 12;
    result.push({
      dateIso,
      labelVi: formatDayLabelVi(dateIso, i),
      weatherCode: code,
      conditionKind: kind,
      conditionLabelVi: labelVi,
      tempMaxC: i === 2 ? 30 : 33,
      tempMinC: 25,
      rainProbabilityMaxPercent: rainProb,
      precipitationSumMm: precip,
      windSpeedMaxKmh: wind,
      uvIndexMax: i === 2 ? 4 : 7,
      severity: classifyWeatherSeverity({
        conditionKind: kind,
        rainProbabilityMaxPercent: rainProb,
        precipitationSumMm: precip,
        windSpeedMaxKmh: wind,
      }),
    });
  }
  return result;
}

const DAILY_CACHE_TTL_MS = 10 * 60 * 1000;
const dailyForecastCache = new Map<
  string,
  { expiresAt: number; data: DailyWeatherForecast[] }
>();

export async function fetchSevenDayForecast(
  lat: number,
  lng: number,
  options?: { forceRefresh?: boolean }
): Promise<DailyWeatherForecast[]> {
  const key = cacheKeyForCoords(lat, lng);
  const cached = dailyForecastCache.get(key);
  if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max',
    forecast_days: '7',
    timezone: 'auto',
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
      { signal: controller.signal }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as OpenMeteoDailyResponse;
    const d = json.daily;
    const times = d?.time ?? [];
    if (times.length === 0) throw new Error('Empty daily forecast');

    const parsed: DailyWeatherForecast[] = times.map((dateIso, idx) => {
      const code = Number(d?.weather_code?.[idx] ?? 1);
      const { kind, labelVi } = classifyWeatherCondition(code);
      const rainProb = Math.round(Number(d?.precipitation_probability_max?.[idx] ?? 20));
      const precip = Number((Number(d?.precipitation_sum?.[idx] ?? 0)).toFixed(1));
      const wind = Math.round(Number(d?.wind_speed_10m_max?.[idx] ?? 12));
      const uv = Math.round(Number(d?.uv_index_max?.[idx] ?? 6));
      return {
        dateIso,
        labelVi: formatDayLabelVi(dateIso, idx),
        weatherCode: code,
        conditionKind: kind,
        conditionLabelVi: labelVi,
        tempMaxC: Math.round(Number(d?.temperature_2m_max?.[idx] ?? 32)),
        tempMinC: Math.round(Number(d?.temperature_2m_min?.[idx] ?? 25)),
        rainProbabilityMaxPercent: rainProb,
        precipitationSumMm: precip,
        windSpeedMaxKmh: wind,
        uvIndexMax: uv,
        severity: classifyWeatherSeverity({
          conditionKind: kind,
          rainProbabilityMaxPercent: rainProb,
          precipitationSumMm: precip,
          windSpeedMaxKmh: wind,
        }),
      };
    });

    dailyForecastCache.set(key, {
      expiresAt: Date.now() + DAILY_CACHE_TTL_MS,
      data: parsed,
    });
    return parsed;
  } catch {
    if (cached) return cached.data;
    return buildFallbackSevenDayForecast();
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function getWeatherForecastForDate(
  lat: number,
  lng: number,
  targetDateIso: string
): Promise<DailyWeatherForecast | null> {
  const days = await fetchSevenDayForecast(lat, lng);
  return days.find((d) => d.dateIso === targetDateIso) || days[0] || null;
}

export function buildFallbackWeatherSnapshot(
  lat: number,
  lng: number
): WeatherSnapshot {
  const hour = new Date().getHours();
  const isEvening = hour >= 18 || hour < 6;
  const temp = isEvening ? 28 : hour >= 11 && hour <= 15 ? 33 : 30;
  const humidity = isEvening ? 78 : 70;
  const rainProb = 25;
  const code = isEvening ? 2 : 1;
  const { kind, labelVi } = classifyWeatherCondition(code);
  const nowIso = new Date().toISOString();

  return {
    lat,
    lng,
    fetchedAt: nowIso,
    isLive: false,
    temperatureC: temp,
    apparentTemperatureC: temp + 2,
    humidityPercent: humidity,
    rainProbabilityPercent: rainProb,
    next3HoursRainMaxPercent: rainProb,
    precipitationMm: 0,
    windSpeedKmh: 11,
    uvIndex: isEvening ? 0 : 6,
    weatherCode: code,
    conditionKind: kind,
    conditionLabelVi: labelVi,
    hourlyPreview: [0, 1, 2, 3].map((offset) => {
      const h = (hour + offset) % 24;
      return {
        isoTime: nowIso,
        hourLabel: offset === 0 ? 'Hiện tại' : `${h < 10 ? '0' : ''}${h}h`,
        temperatureC: temp - Math.min(2, offset),
        rainProbabilityPercent: rainProb,
        weatherCode: code,
      };
    }),
    aiTourAdvice: buildWeatherAiAdvice({
      temperatureC: temp,
      apparentTemperatureC: temp + 2,
      humidityPercent: humidity,
      rainProbabilityPercent: rainProb,
      next3HoursRainMaxPercent: rainProb,
      precipitationMm: 0,
      uvIndex: isEvening ? 0 : 6,
      conditionKind: kind,
    }),
  };
}

// In-memory cache theo ô tọa độ (~2km) trong 5 phút để chuyển tab không gọi lặp
const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;
const weatherCache = new Map<string, { expiresAt: number; data: WeatherSnapshot }>();

function cacheKeyForCoords(lat: number, lng: number): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

export async function fetchLiveWeather(
  lat: number,
  lng: number,
  options?: { forceRefresh?: boolean }
): Promise<WeatherSnapshot> {
  const key = cacheKeyForCoords(lat, lng);
  const cached = weatherCache.get(key);
  if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code,uv_index',
    forecast_hours: '6',
    timezone: 'auto',
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
      { signal: controller.signal }
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as OpenMeteoForecastResponse;
    const parsed = parseOpenMeteoResponse(json, lat, lng);
    weatherCache.set(key, {
      expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
      data: parsed,
    });
    return parsed;
  } catch {
    if (cached) {
      return cached.data;
    }
    return buildFallbackWeatherSnapshot(lat, lng);
  } finally {
    clearTimeout(timeoutId);
  }
}
