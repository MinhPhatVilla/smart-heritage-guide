import { describe, expect, it } from 'vitest';
import {
  CANONICAL_FLOOD_PRONE_ZONES,
  buildCirclePolygon,
  buildWeatherAutoHazards,
  findHazardsOnRoute,
} from './hazardsService';

describe('hazardsService — 3-Tier Map Flood/Traffic/Storm Detection', () => {
  it('builds a closed GeoJSON circle ring with valid WGS84 coordinates', () => {
    const ring = buildCirclePolygon(10.7769, 106.6953, 400, 16);
    expect(ring.length).toBe(17);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
  });

  it('hides flood risk zones on clear dry days and auto-activates them on heavy rain or storm', () => {
    const dry = buildWeatherAutoHazards({
      weatherCondition: 'clear',
      rainMm: 0,
      precipitationProb: 10,
    });
    expect(dry.length).toBe(0);

    const preview = buildWeatherAutoHazards({
      weatherCondition: 'clear',
      includeRiskPreview: true,
    });
    expect(preview.length).toBe(CANONICAL_FLOOD_PRONE_ZONES.length);

    const moderateRain = buildWeatherAutoHazards({
      weatherCondition: 'rain',
      rainMm: 8,
      precipitationProb: 85,
    });
    expect(moderateRain.length).toBe(0);

    const rain = buildWeatherAutoHazards({
      weatherCondition: 'rain',
      rainMm: 14,
      precipitationProb: 90,
    });
    expect(rain.length).toBe(CANONICAL_FLOOD_PRONE_ZONES.length);
    expect(rain.every((h) => h.verified && h.severity === 'medium')).toBe(true);

    const storm = buildWeatherAutoHazards({
      weatherCondition: 'storm',
      rainMm: 20,
      windKmh: 55,
    });
    expect(
      storm.some((h) => h.hazardType === 'storm' && h.zonePath === 'hcm.con_dao')
    ).toBe(true);
    expect(
      storm.some((h) => h.hazardType === 'storm' && h.zonePath === 'hcm.vung_tau')
    ).toBe(true);
  });

  it('detects when an active route intersects a flooded zone', () => {
    const rainHazards = buildWeatherAutoHazards({
      weatherCondition: 'rain',
      rainMm: 10,
    });
    const routeThroughNguyenHuuCanh: [number, number][] = [
      [10.7769, 106.6953],
      [10.7905, 106.7155],
      [10.801, 106.725],
    ];
    const hits = findHazardsOnRoute(routeThroughNguyenHuuCanh, rainHazards);
    expect(hits.some((h) => h.id === 'risk-flood-nguyen-huu-canh')).toBe(true);
  });
});
