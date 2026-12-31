import { getApiBaseUrl } from './apiClient';
import { ItineraryWeather } from '../types/itinerary';

export interface DemoSimState {
  active: boolean;
  version: number;
  label: string;
  weather_condition: ItineraryWeather | null;
  precipitation_prob: number | null;
  wind_kmh: number | null;
  feels_like_c: number | null;
  time_offset_minutes: number;
  traffic_delay_factor: number;
  previous_severity: 'normal' | 'warning' | 'critical' | null;
  inject_q1_flood: boolean;
  inject_q1_jam: boolean;
  updated_at: string;
}

/**
 * Lightweight poll for the laptop Demo Control Panel (`/demo-control`).
 * Returns null silently on network error so normal offline usage is unaffected.
 */
export async function fetchDemoSimState(): Promise<DemoSimState | null> {
  try {
    const base = getApiBaseUrl().replace(/\/+$/, '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    const resp = await fetch(`${base}/api/v1/demo/state`, {
      method: 'GET',
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return (await resp.json()) as DemoSimState;
  } catch {
    return null;
  }
}
