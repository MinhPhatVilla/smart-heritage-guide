import { describe, expect, it } from 'vitest';
import {
  buildFallbackCommunityReviews,
  fetchSiteReviews,
} from './reviewsService';
import { HeritageSite } from '../types/heritage';

const MOCK_SITE: HeritageSite = {
  id: 'dinh-doc-lap',
  city: 'Quận 1 · TP.HCM',
  district: 'Quận 1',
  lat: 10.7769,
  lng: 106.6953,
  category: 'imperial',
  rating: 4.8,
  reviewCount: 240,
  ticketPrice: '40.000đ',
  coverImage: 'https://example.com/dinh.jpg',
  translations: {
    vi: {
      name: 'Dinh Độc Lập',
      shortSummary: 'Di tích lịch sử',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: [],
    },
    en: {
      name: 'Independence Palace',
      shortSummary: 'Historic monument',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: [],
    },
    fr: {
      name: 'Palais de la Réunification',
      shortSummary: 'Monument historique',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: [],
    },
    zh: {
      name: '独立宫',
      shortSummary: '历史遗迹',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: [],
    },
    ja: {
      name: '統一会堂',
      shortSummary: '歴史的建造物',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: [],
    },
  },
  mediaGallery: [],
  nearbyRestaurants: [],
};

describe('reviewsService', () => {
  it('builds deterministic Vietnamese community fallback reviews for a site', () => {
    const first = buildFallbackCommunityReviews(MOCK_SITE);
    const second = buildFallbackCommunityReviews(MOCK_SITE);
    expect(first).toHaveLength(3);
    expect(first[0].authorName).toBe(second[0].authorName);
    expect(first[0].comment).toBe(second[0].comment);
    expect(first.every((item) => item.rating >= 4 && item.rating <= 5)).toBe(true);
  });

  it('returns offline-first community reviews cleanly when backend proxy is disabled in tests', async () => {
    const result = await fetchSiteReviews(MOCK_SITE);
    expect(result.siteId).toBe('dinh-doc-lap');
    expect(result.fromCloud).toBe(false);
    expect(result.items.length).toBeGreaterThanOrEqual(3);
    expect(result.averageRating).toBe(4.8);
  });
});
