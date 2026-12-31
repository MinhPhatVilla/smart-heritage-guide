import { describe, expect, it, vi } from 'vitest';
import { subscribeDemoState } from './demoSimService';
import { resolveMapClock } from './mapTiles';

vi.mock('./apiClient', () => ({ getApiBaseUrl: () => 'http://localhost:8000' }));

describe('demo map lighting', () => {
  const night = new Date(2026, 11, 31, 22, 39);
  it.each([
    ['04:59', 'night'], ['05:00', 'dawn'], ['06:59', 'dawn'],
    ['07:00', 'day'], ['08:30', 'day'], ['16:59', 'day'],
    ['17:00', 'dusk'], ['18:59', 'dusk'], ['19:00', 'night'],
  ])('uses %s instead of the device clock', (time, preset) => {
    expect(resolveMapClock(time, night)).toMatchObject({ clockLabel: time, preset });
  });

  it('restores local time for automatic or invalid clock values', () => {
    for (const time of [null, '', '25:00', '12:61']) {
      expect(resolveMapClock(time, night)).toEqual({
        clockLabel: '22:39', preset: 'night', fixed: null,
      });
    }
  });

  it('shares one poll across maps and itinerary and delivers reset without remounting', async () => {
    vi.useFakeTimers();
    const active = { version: 2, active: true, simulated_time_hhmm: '08:30' };
    const reset = { version: 3, active: false, simulated_time_hhmm: null };
    const fetchState = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => active })
      .mockResolvedValueOnce({ ok: true, json: async () => reset });
    vi.stubGlobal('fetch', fetchState);
    const map = vi.fn();
    const itinerary = vi.fn();
    const stopMap = subscribeDemoState(map);
    const stopItinerary = subscribeDemoState(itinerary);
    try {
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchState).toHaveBeenCalledTimes(1);
      expect(map).toHaveBeenCalledWith(active);
      expect(itinerary).toHaveBeenCalledWith(active);
      stopItinerary();
      await vi.advanceTimersByTimeAsync(2500);
      expect(map).toHaveBeenLastCalledWith(reset);
      expect(itinerary).toHaveBeenCalledTimes(1);
      stopMap();
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchState).toHaveBeenCalledTimes(2);
    } finally {
      stopMap();
      stopItinerary();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
