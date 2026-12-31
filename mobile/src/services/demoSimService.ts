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
  simulated_time_hhmm: string | null;
  simulate_completed_count: number | null;
  traffic_delay_factor: number;
  previous_severity: 'normal' | 'warning' | 'critical' | null;
  inject_q1_flood: boolean;
  inject_q1_jam: boolean;
  selected_itinerary_id: string | null;
  updated_at: string;
}

export interface PhoneItinerarySnapshotPayload {
  itinerary_id: string;
  title: string;
  zone_path: string;
  num_days: number;
  current_day_index: number;
  transport_mode: string;
  pace: string;
  day_start_time: string;
  day_end_time: string;
  budget_vnd: number | null;
  include_meals: boolean;
  completed_site_ids: string[];
  locked_site_ids: string[];
  dropped_site_ids: string[];
  planned_weather_by_day: string[];
  remaining_site_ids: string[];
  planned_anchor_time: string;
  current_lat: number;
  current_lng: number;
  stops_preview: Array<{
    day: number;
    site_id: string;
    title: string;
    arrival: string;
    departure: string;
    completed: boolean;
  }>;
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

/**
 * Silently mirror the phone's currently open itinerary (newly built or loaded from saved)
 * to the backend so `/demo-control` computes on the exact same schedule.
 */
export async function pushPhoneItinerarySnapshot(
  payload: PhoneItinerarySnapshotPayload
): Promise<void> {
  try {
    const base = getApiBaseUrl().replace(/\/+$/, '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    await fetch(`${base}/api/v1/demo/active-itinerary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
  } catch {
    // Silent no-op when offline
  }
}
