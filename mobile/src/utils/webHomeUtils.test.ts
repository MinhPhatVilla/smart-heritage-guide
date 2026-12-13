import { describe, expect, it } from 'vitest';
import { HeritageSite } from '../types/heritage';
import {
  computeWebHomeStats,
  findNearestWebSite,
  selectFeaturedWebSites,
} from './webHomeUtils';

function makeSite(overrides: Partial<HeritageSite>): HeritageSite {
  return {
    id: overrides.id ?? 'site-1',
    city: overrides.city ?? 'TP.HCM',
    district: overrides.district ?? 'Quận 1',
    category: overrides.category ?? 'monument',
    lat: overrides.lat ?? 10.777,
    lng: overrides.lng ?? 106.695,
    coverImage: overrides.coverImage ?? 'https://example.com/photo.jpg',
    rating: overrides.rating ?? 4.6,
    reviewCount: overrides.reviewCount ?? 100,
    ticketPrice: overrides.ticketPrice ?? '40.000đ',
    unescoRecognized: overrides.unescoRecognized ?? false,
    nationalSpecialMonument: overrides.nationalSpecialMonument ?? false,
    translations: {
      vi: {
        name: overrides.id ?? 'Di tích mẫu',
        shortSummary: 'Mô tả ngắn',
        historicalEra: 'Thế kỷ XIX',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
      en: {
        name: overrides.id ?? 'Sample Site',
        shortSummary: 'Short summary',
        historicalEra: '19th century',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
      fr: {
        name: overrides.id ?? 'Site exemple',
        shortSummary: 'Résumé',
        historicalEra: 'XIXe siècle',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
      zh: {
        name: overrides.id ?? '示例景点',
        shortSummary: '简介',
        historicalEra: '19世纪',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
      ja: {
        name: overrides.id ?? 'サンプル名所',
        shortSummary: '概要',
        historicalEra: '19世紀',
        openingHours: '08:00 - 17:00',
        architecturalHighlights: [],
        audioScript: [],
      },
    },
    nearbyRestaurants: overrides.nearbyRestaurants ?? [],
    mediaGallery: [],
  };
}

describe('webHomeUtils', () => {
  it('computes accurate live catalog counters', () => {
    const sites = [
      makeSite({
        id: 'unesco-1',
        unescoRecognized: true,
        nearbyRestaurants: [
          {
            id: 'r1',
            name: 'Phở A',
            cuisine: 'Việt',
            specialtyDishes: ['Phở'],
            rating: 4.8,
            reviewCount: 120,
            priceRange: '50k',
            lat: 10.77,
            lng: 106.7,
            address: 'Q1',
            openHours: '07:00 - 21:00',
            imageUrl: 'https://example.com/r1.jpg',
          },
          {
            id: 'r2',
            name: 'Cơm B',
            cuisine: 'Việt',
            specialtyDishes: ['Cơm tấm'],
            rating: 4.7,
            reviewCount: 95,
            priceRange: '45k',
            lat: 10.77,
            lng: 106.7,
            address: 'Q1',
            openHours: '07:00 - 21:00',
            imageUrl: 'https://example.com/r2.jpg',
          },
        ],
      }),
      makeSite({
        id: 'special-1',
        nationalSpecialMonument: true,
        nearbyRestaurants: [],
      }),
    ];

    expect(computeWebHomeStats(sites)).toEqual({
      totalSites: 2,
      totalRestaurants: 2,
      unescoCount: 1,
      nationalSpecialCount: 1,
    });
  });

  it('prioritizes UNESCO, National Special Monument, then rating when selecting featured sites', () => {
    const sites = [
      makeSite({ id: 'regular-high', rating: 4.9, reviewCount: 2000 }),
      makeSite({ id: 'regular-low', rating: 4.2, reviewCount: 100 }),
      makeSite({ id: 'special', nationalSpecialMonument: true, rating: 4.6 }),
      makeSite({ id: 'unesco', unescoRecognized: true, rating: 4.5 }),
    ];

    const featured = selectFeaturedWebSites(sites, 3);
    expect(featured.map((s) => s.id)).toEqual([
      'unesco',
      'special',
      'regular-high',
    ]);
  });

  it('returns empty array safely for empty input or zero limit', () => {
    expect(selectFeaturedWebSites([], 6)).toEqual([]);
    expect(selectFeaturedWebSites([makeSite({ id: 'a' })], 0)).toEqual([]);
  });

  it('picks the nearest heritage site with a cover image to userLocation', () => {
    const farSite = makeSite({ id: 'con-dao', lat: 8.683, lng: 106.606 });
    const nearSite = makeSite({ id: 'dinh-doc-lap', lat: 10.7769, lng: 106.6953 });
    const midSite = makeSite({ id: 'cu-chi', lat: 11.142, lng: 106.462 });

    const chosen = findNearestWebSite([farSite, midSite, nearSite], [10.777, 106.7]);
    expect(chosen?.id).toBe('dinh-doc-lap');
    expect(findNearestWebSite([], [10.777, 106.7])).toBeNull();
  });
});
