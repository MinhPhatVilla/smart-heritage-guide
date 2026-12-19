import { describe, expect, it } from 'vitest';
import {
  mapBackendSiteToHeritageSite,
  mergeCatalogSites,
} from './catalogService';
import { HeritageSite } from '../types/heritage';

const BASE_SITE: HeritageSite = {
  id: 'dinh-doc-lap',
  city: 'Quận 1 · TP.HCM',
  district: 'Quận 1',
  lat: 10.7769,
  lng: 106.6953,
  category: 'imperial',
  rating: 4.8,
  reviewCount: 200,
  ticketPrice: '40.000đ',
  coverImage: 'https://example.com/dinh.jpg',
  translations: {
    vi: {
      name: 'Dinh Độc Lập',
      shortSummary: 'Di tích lịch sử',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: ['Đoạn 1'],
    },
    en: {
      name: 'Independence Palace',
      shortSummary: 'Historic site',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: ['Segment 1'],
    },
    fr: {
      name: 'Palais',
      shortSummary: 'Monument',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: ['Segment 1'],
    },
    zh: {
      name: '独立宫',
      shortSummary: '遗迹',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: ['第一段'],
    },
    ja: {
      name: '統一会堂',
      shortSummary: '史跡',
      historicalEra: '1966',
      openingHours: '08:00 – 16:00',
      architecturalHighlights: [],
      audioScript: ['段落1'],
    },
  },
  mediaGallery: [],
  nearbyRestaurants: [],
};

describe('catalogService', () => {
  it('keeps a valid pair together when an API or local edit has a broken coordinate', () => {
    const partial = mapBackendSiteToHeritageSite({
      id: BASE_SITE.id, city: BASE_SITE.city, category: 'museum', rating: 4,
      lat: 10.97, lng: 0, review_count: 1,
    });
    const [active] = mergeCatalogSites([BASE_SITE], [partial, { ...partial, id: 'no-backup' }], {
      upsertedSites: {}, deletedSiteIds: [],
    });
    expect(active).toMatchObject({ lat: BASE_SITE.lat, lng: BASE_SITE.lng, rating: 4 });
    const local = { ...BASE_SITE, lat: 106.7, lng: 10.77, rating: 3 };
    expect(mergeCatalogSites([BASE_SITE], [], {
      upsertedSites: { [local.id]: local }, deletedSiteIds: [],
    })).toMatchObject([{ lat: BASE_SITE.lat, lng: BASE_SITE.lng, rating: 3 }]);
  });

  it('maps backend snake_case site payload into camelCase HeritageSite cleanly', () => {
    const mapped = mapBackendSiteToHeritageSite({
      id: 'chua-thu-duc-moi',
      city: 'Thủ Đức · TP.HCM',
      district: 'Thủ Đức',
      lat: 10.8492,
      lng: 106.7537,
      category: 'temple',
      rating: 4.9,
      review_count: 15,
      ticket_price: 'Miễn phí',
      address: '39 Đường số 3, Thủ Đức',
      cover_image: 'https://example.com/chua.jpg',
      translations: {
        vi: {
          name: 'Chùa Thủ Đức Mới',
          shortSummary: 'Ngôi chùa cổ tại Thủ Đức',
        },
      },
      nearby_restaurants: [],
    });

    expect(mapped.id).toBe('chua-thu-duc-moi');
    expect(mapped.translations.vi.name).toBe('Chùa Thủ Đức Mới');
    expect(mapped.translations.en.name).toBe('Chùa Thủ Đức Mới');
    expect(mapped.coverImage).toBe('https://example.com/chua.jpg');
    expect(mapped.mediaGallery).toHaveLength(1);
  });

  it('merges newly added cloud and local admin sites to the top and respects deletions', () => {
    const cloudNewSite = mapBackendSiteToHeritageSite({
      id: 'di-tich-moi-admin',
      city: 'Thủ Đức · TP.HCM',
      lat: 10.85,
      lng: 106.75,
      category: 'monument',
      rating: 4.7,
      review_count: 10,
      translations: { vi: { name: 'Di tích mới từ Admin' } },
    });

    const merged = mergeCatalogSites([BASE_SITE], [cloudNewSite], {
      upsertedSites: {},
      deletedSiteIds: [],
    });

    expect(merged.map((s) => s.id)).toEqual(['di-tich-moi-admin', 'dinh-doc-lap']);

    const afterDelete = mergeCatalogSites([BASE_SITE], [cloudNewSite], {
      upsertedSites: {},
      deletedSiteIds: ['di-tich-moi-admin'],
    });
    expect(afterDelete.map((s) => s.id)).toEqual(['dinh-doc-lap']);

    // Cloud soft-delete (`deleted_ids`) removes even static offline sites across devices
    const afterCloudSoftDelete = mergeCatalogSites(
      [BASE_SITE],
      [cloudNewSite],
      { upsertedSites: {}, deletedSiteIds: [] },
      ['dinh-doc-lap']
    );
    expect(afterCloudSoftDelete.map((s) => s.id)).toEqual(['di-tich-moi-admin']);
  });
});
