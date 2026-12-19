import { describe, expect, it } from 'vitest';
import { HeritageSite } from '../types/heritage';
import {
  DailyWeatherForecast,
  classifyWeatherSeverity,
  findBestClearDay,
} from '../services/weatherService';
import {
  SavedTourPlan,
  classifySiteVenueType,
  computeAdaptiveUserWeights,
  evaluateSavedTourWeather,
  rankPersonalizedSites,
  swapOutdoorStopsToIndoor,
} from './recommendationEngine';

function makeSite(
  id: string,
  name: string,
  category: HeritageSite['category'],
  lat = 10.777,
  lng = 106.7
): HeritageSite {
  return {
    id,
    city: 'Quận 1 · TP.HCM',
    district: 'Quận 1',
    category,
    lat,
    lng,
    coverImage: 'https://example.com/site.jpg',
    rating: 4.7,
    reviewCount: 250,
    ticketPrice: '40.000đ',
    translations: {
      vi: {
        name,
        shortSummary: 'Mô tả',
        historicalEra: 'Thế kỷ XX',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: ['Kiến trúc Pháp'],
        audioScript: [],
      },
      en: {
        name,
        shortSummary: 'Summary',
        historicalEra: '20th century',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: ['French colonial'],
        audioScript: [],
      },
      fr: {
        name,
        shortSummary: 'Résumé',
        historicalEra: 'XXe',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
      zh: {
        name,
        shortSummary: '简介',
        historicalEra: '20世纪',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
      ja: {
        name,
        shortSummary: '概要',
        historicalEra: '20世紀',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
    },
    nearbyRestaurants: [],
    mediaGallery: [],
  };
}

describe('recommendationEngine & 7-day weather adaptation', () => {
  it('classifies venue types consistently (indoor / mixed / outdoor)', () => {
    expect(classifySiteVenueType(makeSite('m1', 'Bảo tàng Mỹ thuật', 'museum'))).toBe('indoor');
    expect(classifySiteVenueType(makeSite('o1', 'Công viên Bến Bạch Đằng', 'monument'))).toBe('outdoor');
    expect(classifySiteVenueType(makeSite('t1', 'Chùa Ngọc Hoàng', 'temple'))).toBe('mixed');
  });

  it('ranks indoor sites above outdoor sites during rain and uses journey similarity', () => {
    const visitedMuseum = makeSite('m0', 'Bảo tàng Chứng tích', 'museum', 10.779, 106.692);
    const candMuseum = makeSite('m1', 'Bảo tàng Mỹ thuật', 'museum', 10.770, 106.699);
    const candOutdoor = makeSite('o1', 'Phố đi bộ Nguyễn Huệ', 'ancient_town', 10.770, 106.699);

    const res = rankPersonalizedSites({
      sites: [visitedMuseum, candOutdoor, candMuseum],
      userLocation: [10.770, 106.699],
      visitedRecords: [
        {
          id: 'v1',
          siteId: 'm0',
          siteName: 'Bảo tàng Chứng tích',
          city: 'Quận 3',
          coverImage: 'https://example.com/site.jpg',
          visitedAt: new Date().toISOString(),
          walkingDurationSeconds: 900,
          walkingDistanceMeters: 1200,
          routeCoordinates: [[10.77, 106.7]],
          userNote: '',
          userRating: 5,
          photos: [],
        },
      ],
      language: 'vi',
      weatherContext: {
        temperature_c: 27,
        apparent_temperature_c: 29,
        humidity_percent: 88,
        rain_probability_percent: 80,
        next_3h_rain_max_percent: 80,
        condition_kind: 'rain',
        condition_label: 'Mưa vừa',
        indoor_preferred: true,
        severity: 'rain_caution',
      },
    });

    expect(res.weatherAdapted).toBe(true);
    expect(res.items[0].site.id).toBe('m1');
    expect(res.items[0].venueType).toBe('indoor');
    expect(res.items[0].similarToName).toBe('Bảo tàng Chứng tích');
  });

  it('classifies weather severity and finds best clear day', () => {
    expect(
      classifyWeatherSeverity({
        conditionKind: 'storm',
        rainProbabilityMaxPercent: 90,
        precipitationSumMm: 30,
        windSpeedMaxKmh: 50,
      })
    ).toBe('severe_storm');

    expect(
      classifyWeatherSeverity({
        conditionKind: 'rain',
        rainProbabilityMaxPercent: 65,
        precipitationSumMm: 6,
        windSpeedMaxKmh: 18,
      })
    ).toBe('rain_caution');

    const days: DailyWeatherForecast[] = [
      {
        dateIso: '2026-12-13',
        labelVi: 'Hôm nay',
        weatherCode: 95,
        conditionKind: 'storm',
        conditionLabelVi: 'Mưa dông',
        tempMaxC: 29,
        tempMinC: 24,
        rainProbabilityMaxPercent: 90,
        precipitationSumMm: 32,
        windSpeedMaxKmh: 52,
        uvIndexMax: 3,
        severity: 'severe_storm',
      },
      {
        dateIso: '2026-12-14',
        labelVi: 'Ngày mai',
        weatherCode: 1,
        conditionKind: 'partly_cloudy',
        conditionLabelVi: 'Nắng nhẹ',
        tempMaxC: 32,
        tempMinC: 25,
        rainProbabilityMaxPercent: 15,
        precipitationSumMm: 0,
        windSpeedMaxKmh: 12,
        uvIndexMax: 7,
        severity: 'normal',
      },
    ];

    expect(findBestClearDay(days, '2026-12-13')?.dateIso).toBe('2026-12-14');
  });

  it('handles Scenario 2A (swap outdoor to indoor on rain) and 2B (cancel/reschedule on storm)', () => {
    const indoorA = makeSite('m1', 'Bảo tàng Mỹ thuật', 'museum', 10.770, 106.699);
    const outdoorA = makeSite('o1', 'Công viên Bến Bạch Đằng', 'ancient_town', 10.771, 106.706);

    const savedPlan: SavedTourPlan = {
      id: 'tour-1',
      targetDate: '2026-12-14',
      createdAt: '2026-12-13T08:00:00Z',
      plannedWeatherSeverity: 'normal',
      status: 'active',
      plan: {
        stops: [
          {
            order: 1,
            stop_type: 'heritage',
            site_id: 'o1',
            name: 'Công viên Bến Bạch Đằng',
            category: 'ancient_town',
            venue_type: 'outdoor',
            lat: 10.771,
            lng: 106.706,
            cover_image: '',
            arrival_time: '09:00',
            departure_time: '09:45',
            stay_minutes: 45,
            walk_from_prev_meters: 500,
            walk_from_prev_minutes: 7,
            score: 0.8,
            reasons: [],
            specialty_dishes: [],
          },
        ],
        total_sites: 1,
        total_walking_meters: 500,
        total_walking_minutes: 7,
        total_visit_minutes: 45,
        total_duration_minutes: 52,
        distance_saved_meters: 0,
        initial_distance_meters: 500,
        optimized_distance_meters: 500,
        optimization_method: 'nearest_neighbor_2opt',
        route_polyline: [[10.77, 106.7], [10.771, 106.706]],
        meal_stop_included: false,
        summary: 'Test',
      },
    };

    const rainDay: DailyWeatherForecast = {
      dateIso: '2026-12-14',
      labelVi: 'Ngày mai',
      weatherCode: 61,
      conditionKind: 'rain',
      conditionLabelVi: 'Mưa vừa',
      tempMaxC: 29,
      tempMinC: 24,
      rainProbabilityMaxPercent: 75,
      precipitationSumMm: 8,
      windSpeedMaxKmh: 20,
      uvIndexMax: 4,
      severity: 'rain_caution',
    };

    const evalRain = evaluateSavedTourWeather(savedPlan, rainDay, [rainDay], [indoorA, outdoorA]);
    expect(evalRain.actionRecommended).toBe('swap_indoor');
    expect(evalRain.affectedOutdoorStops.length).toBe(1);

    const swapped = swapOutdoorStopsToIndoor({
      savedPlan,
      allSites: [indoorA, outdoorA],
      userLocation: [10.77, 106.7],
      language: 'vi',
    });
    expect(swapped.replacements).toHaveLength(1);
    expect(swapped.updatedPlan.stops[0].site_id).toBe('m1');
    expect(swapped.updatedPlan.stops[0].venue_type).toBe('indoor');

    const stormDay: DailyWeatherForecast = {
      ...rainDay,
      conditionKind: 'storm',
      precipitationSumMm: 35,
      windSpeedMaxKmh: 55,
      severity: 'severe_storm',
    };
    const evalStorm = evaluateSavedTourWeather(savedPlan, stormDay, [stormDay], [indoorA, outdoorA]);
    expect(evalStorm.actionRecommended).toBe('cancel_or_reschedule');
  });

  it('applies adaptive user weights, hazard penalty, and MMR diversity parity with backend', () => {
    const cold = computeAdaptiveUserWeights({ indoorMode: false, visitedCount: 0 });
    const exp = computeAdaptiveUserWeights({
      indoorMode: false,
      visitedCount: 5,
      avgJourneyDistanceM: 8000,
    });
    expect(Math.abs(cold.dist + cold.nov + cold.sim + cold.rat + cold.sta + cold.wea - 1)).toBeLessThan(0.005);
    expect(Math.abs(exp.dist + exp.nov + exp.sim + exp.rat + exp.sta + exp.wea - 1)).toBeLessThan(0.005);
    expect(exp.sim).toBeGreaterThan(cold.sim);
    expect(exp.dist).toBeLessThan(cold.dist);

    const m1 = makeSite('m1', 'Bảo tàng A', 'museum', 10.777, 106.695);
    const m2 = makeSite('m2', 'Bảo tàng B', 'museum', 10.7771, 106.6951);
    const m3 = makeSite('m3', 'Bảo tàng C', 'museum', 10.7772, 106.6952);
    const t1 = makeSite('t1', 'Chùa Ngọc Hoàng', 'temple', 10.792, 106.698);
    const f1 = makeSite('f1', 'Điểm bị ngập', 'monument', 10.7769, 106.6951);

    const res = rankPersonalizedSites({
      sites: [m1, m2, m3, t1, f1],
      userLocation: [10.777, 106.695],
      visitedRecords: [],
      language: 'vi',
      activeHazards: [
        {
          id: 'hz-1',
          hazardType: 'flood',
          severity: 'high',
          title: 'Ngập sâu',
          description: '',
          zonePath: 'hcm.core',
          centerLat: 10.7769,
          centerLng: 106.6951,
          radiusMeters: 50,
          polygonCoords: [],
          source: 'open_meteo_live',
          reportCount: 1,
          verified: true,
          createdAt: '',
          expiresAt: '',
        },
      ],
      useMmrDiversity: true,
      limit: 4,
    });
    expect(res.items[0].site.id).not.toBe('f1');
    expect(res.items.slice(0, 3).map((x) => x.site.id)).toContain('t1');
  });
});
