import { describe, expect, it } from 'vitest';
import {
  MAX_LEG_DISTANCE_M,
  estimateTravelMinutesByMode,
  formatSmartTravelLabel,
  suggestPracticalModeForDistance,
} from './travelTimeUtils';

describe('travelTimeUtils', () => {
  it('picks walking < 1.5km, motorbike 1.5–35km, car 35–150km, and distance-only > 150km', () => {
    const walk = formatSmartTravelLabel(900);
    expect(walk.recommendedMode).toBe('walking');
    expect(walk.fullLabel).toContain('đi bộ');
    expect(walk.fullLabel).toContain('900 m');

    const bike = formatSmartTravelLabel(6200);
    expect(bike.recommendedMode).toBe('motorbike');
    expect(bike.fullLabel).toContain('xe máy');
    expect(bike.fullLabel).toContain('6.2 km');

    const car = formatSmartTravelLabel(52000);
    expect(car.recommendedMode).toBe('car');
    expect(car.fullLabel).toContain('ô tô');

    const far = formatSmartTravelLabel(290000);
    expect(far.recommendedMode).toBeNull();
    expect(far.fullLabel).toBe('Cách 290.0 km');
  });

  it('estimates realistic road-adjusted travel minutes per mode', () => {
    const walkMins = estimateTravelMinutesByMode(1000, 'walking');
    const bikeMins = estimateTravelMinutesByMode(1000, 'motorbike');
    expect(walkMins).toBeGreaterThan(bikeMins);
    expect(walkMins).toBeGreaterThanOrEqual(15);
    expect(bikeMins).toBeLessThanOrEqual(5);
  });

  it('suggests motorbike or car when leg exceeds walking limit', () => {
    expect(suggestPracticalModeForDistance(1200, 'walking')).toBeNull();
    expect(suggestPracticalModeForDistance(6500, 'walking')).toBe('motorbike');
    expect(suggestPracticalModeForDistance(45000, 'motorbike')).toBe('car');
    expect(MAX_LEG_DISTANCE_M.walking).toBe(3500);
  });
});
