import { describe, expect, it } from 'vitest';
import { HERITAGE_SITES } from '../data/heritageSites';
import { buildWeatherAutoHazards } from './hazardsService';
import {
  planMultiDayItineraryLocal,
  replanMultiDayItineraryLocal,
} from './itineraryPlanner';

describe('itineraryPlanner — Offline-First Multi-Day TOPTW + ILS & Mid-Trip Re-Plan', () => {
  it('plans a 3-day Greater HCMC trip with zero duplicate sites/restaurants and island isolation', () => {
    const plan = planMultiDayItineraryLocal(
      {
        numDays: 3,
        zonePath: 'hcm',
        startLat: 10.7769,
        startLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        preferredTags: ['history', 'architecture', 'beach_island'],
        includeMeals: true,
      },
      HERITAGE_SITES
    );

    expect(plan.days.length).toBe(3);
    expect(plan.summary.totalSites).toBeGreaterThanOrEqual(8);
    expect(plan.summary.totalMeals).toBeGreaterThanOrEqual(3);
    expect(plan.summary.solverRuntimeMs).toBeLessThan(500);

    const seenSites = new Set<string>();
    const seenRestaurants = new Set<string>();
    for (const day of plan.days) {
      for (const item of day.timeline) {
        if (item.itemType === 'site' && item.siteId) {
          expect(seenSites.has(item.siteId)).toBe(false);
          seenSites.add(item.siteId);
          expect(item.zonePath).not.toBe('hcm.con_dao');
        } else if (item.itemType === 'meal' && item.restaurantId) {
          expect(seenRestaurants.has(item.restaurantId)).toBe(false);
          seenRestaurants.add(item.restaurantId);
        }
      }
    }
  });

  it('re-plans mid-trip on unexpected rain + flood hazards while freezing completed stops & offering Cross-Day Swap', () => {
    const base = planMultiDayItineraryLocal(
      {
        numDays: 2,
        zonePath: 'hcm',
        startLat: 10.7769,
        startLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        weatherByDay: ['clear', 'clear'],
      },
      HERITAGE_SITES
    );

    const day1Sites = base.days[0].timeline
      .filter((it) => it.itemType === 'site' && it.siteId)
      .map((it) => it.siteId!);
    const completed = day1Sites[0];
    const remIds = base.days
      .flatMap((d) => d.timeline)
      .filter((it) => it.itemType === 'site' && it.siteId && it.siteId !== completed)
      .map((it) => it.siteId!);

    const rainHazards = buildWeatherAutoHazards({
      weatherCondition: 'rain',
      rainMm: 10,
    });

    const replanned = replanMultiDayItineraryLocal(
      {
        itineraryId: base.itineraryId,
        zonePath: 'hcm',
        numDays: 2,
        currentDayIndex: 1,
        currentTime: '10:30',
        currentLat: 10.7769,
        currentLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        completedSiteIds: [completed],
        lockedSiteIds: [],
        droppedSiteIds: [],
        plannedWeatherByDay: ['clear', 'clear'],
        liveWeatherByDay: ['rain', 'clear'],
        precipitationProb: 85,
        trafficDelayFactor: 1.9,
        originalRemainingSiteIds: remIds,
        originalIndoorRatio: 0.3,
      },
      HERITAGE_SITES,
      rainHazards
    );

    const triggerTypes = new Set(replanned.triggers.map((t) => t.type));
    expect(triggerTypes.has('weather_clear_to_rain')).toBe(true);
    expect(triggerTypes.has('heavy_traffic')).toBe(true);
    expect(triggerTypes.has('flood_alert')).toBe(true);
    expect(
      replanned.alternatives.some((a) => a.strategyId === 'cross_day_weather_swap')
    ).toBe(true);

    const newSiteIds = replanned.recommendedPlan.days
      .flatMap((d) => d.timeline)
      .filter((it) => it.itemType === 'site' && it.siteId)
      .map((it) => it.siteId!);
    expect(newSiteIds).not.toContain(completed);
  });

  it('triggers opportunity replan on rain -> clear and hard indoor safety guard on storm', () => {
    const sunnyOpp = replanMultiDayItineraryLocal(
      {
        itineraryId: 'itin-test-1',
        zonePath: 'hcm.core',
        numDays: 1,
        currentDayIndex: 1,
        currentTime: '09:30',
        currentLat: 10.7769,
        currentLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        completedSiteIds: [],
        lockedSiteIds: [],
        droppedSiteIds: [],
        plannedWeatherByDay: ['rain'],
        liveWeatherByDay: ['clear'],
        originalRemainingSiteIds: ['dinh-doc-lap'],
      },
      HERITAGE_SITES
    );
    expect(sunnyOpp.severity).toBe('opportunity');
    expect(sunnyOpp.triggers.some((t) => t.type === 'weather_rain_to_clear')).toBe(true);

    const stormGuard = replanMultiDayItineraryLocal(
      {
        itineraryId: 'itin-test-2',
        zonePath: 'hcm',
        numDays: 1,
        currentDayIndex: 1,
        currentTime: '09:30',
        currentLat: 10.7769,
        currentLng: 106.6953,
        transportMode: 'car',
        pace: 'balanced',
        completedSiteIds: [],
        lockedSiteIds: [],
        droppedSiteIds: [],
        plannedWeatherByDay: ['clear'],
        liveWeatherByDay: ['storm'],
        windKmh: 55,
        originalRemainingSiteIds: [],
      },
      HERITAGE_SITES
    );
    expect(stormGuard.severity).toBe('critical');
    const stops = stormGuard.recommendedPlan.days[0].timeline.filter(
      (it) => it.itemType === 'site'
    );
    expect(stops.length).toBeGreaterThan(0);
    expect(stops.every((st) => st.spaceType === 'indoor')).toBe(true);
  });

  it('supports offline Schedule Drift strategies and strict zero-overlap timeline chronology', () => {
    const base = planMultiDayItineraryLocal(
      {
        numDays: 2,
        zonePath: 'hcm.core',
        startLat: 10.7769,
        startLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        includeMeals: true,
      },
      HERITAGE_SITES
    );
    const toMin = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number);
      return h * 60 + m;
    };
    for (const day of base.days) {
      for (let i = 1; i < day.timeline.length; i++) {
        expect(toMin(day.timeline[i].arrivalTime)).toBeGreaterThanOrEqual(
          toMin(day.timeline[i - 1].departureTime)
        );
      }
    }

    const earlyRes = replanMultiDayItineraryLocal(
      {
        itineraryId: base.itineraryId,
        zonePath: 'hcm.core',
        numDays: 1,
        currentDayIndex: 1,
        currentTime: '09:30',
        plannedCurrentTime: '10:15',
        currentLat: 10.7769,
        currentLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        completedSiteIds: ['dinh-doc-lap'],
        lockedSiteIds: [],
        droppedSiteIds: [],
        plannedWeatherByDay: ['clear'],
        liveWeatherByDay: ['clear'],
        originalRemainingSiteIds: ['buu-dien-trung-tam-sai-gon'],
      },
      HERITAGE_SITES
    );
    expect(earlyRes.triggers.some((t) => t.type === 'schedule_ahead')).toBe(true);
    expect(earlyRes.alternatives.some((a) => a.strategyId === 'spare_time_bonus_stops')).toBe(true);

    const shiftRes = replanMultiDayItineraryLocal(
      {
        itineraryId: base.itineraryId,
        zonePath: 'hcm.core',
        numDays: 2,
        currentDayIndex: 1,
        currentTime: '11:30',
        plannedCurrentTime: '08:00',
        currentLat: 10.7769,
        currentLng: 106.6953,
        transportMode: 'motorbike',
        pace: 'balanced',
        completedSiteIds: [],
        lockedSiteIds: [],
        droppedSiteIds: [],
        plannedWeatherByDay: ['clear', 'clear'],
        liveWeatherByDay: ['clear', 'clear'],
        originalRemainingSiteIds: ['dinh-doc-lap'],
      },
      HERITAGE_SITES
    );
    expect(shiftRes.triggers.some((t) => t.type === 'schedule_overstay_heavy')).toBe(true);
    expect(shiftRes.alternatives.some((a) => a.strategyId === 'shift_schedule_next_day')).toBe(true);
  });
});
