import { describe, expect, it } from 'vitest';
import { HERITAGE_SITES } from '../data/heritageSites';
import reviews from '../data/siteCoordinates.json';
import { tripInfo } from '../services/trip';
import { mergeCatalogSites } from '../services/catalogService';
import { calculateDistanceMeters } from './geoUtils';
import { reviewedSite, siteEntrance, validSitePoint } from './siteCoordinates';

describe('heritage coordinates', () => {
  it('checks IDs, unique pins, review provenance and entrance offsets across the catalogue', () => {
    const sites = new Map(HERITAGE_SITES.map(s => [s.id, s]));
    expect(sites.size).toBe(HERITAGE_SITES.length);
    expect(new Set(HERITAGE_SITES.map(s => [s.lat, s.lng].join(','))).size).toBe(sites.size);
    for (const site of HERITAGE_SITES) expect(validSitePoint(site), site.id).toBe(true);
    for (const [id, review] of Object.entries(reviews)) {
      const site = sites.get(id)!;
      expect([site.lat, site.lng], id).toEqual(review.pin);
      expect(review.osm).toMatch(/^[nw]\d+$/);
      for (const [lat, lng] of review.legacy) {
        expect(reviewedSite({ id, lat, lng })).toEqual({ id, lat: site.lat, lng: site.lng });
      }
      const entrance = siteEntrance(site);
      if (entrance) {
        expect(calculateDistanceMeters(site.lat, site.lng, ...entrance)).toBeLessThan(100);
        expect(entrance).not.toEqual(review.pin);
      }
    }
  });

  it('routes to the main entrance while the photo and check-in keep the building location', () => {
    const site = HERITAGE_SITES.find(s => s.id === 'dinh-doc-lap')!;
    const info = tripInfo([10.78, 106.69], site, 'walking');
    expect(info.destination).toEqual([10.7771887, 106.695548]);
    expect([site.lat, site.lng]).toEqual([10.777, 106.6953]);
    const edited = { ...site, lat: 10.78 };
    expect(siteEntrance(edited)).toBeUndefined();
    expect(tripInfo([10.78, 106.69], edited, 'auto').destination).toEqual([edited.lat, edited.lng]);
  });

  it('recognises a stale seed without replacing newer admin or local coordinates', () => {
    const site = HERITAGE_SITES.find(s => s.id === 'nha-tho-tan-dinh')!;
    const legacy = { ...site, lat: 10.7889, lng: 106.6907 };
    const edit = { ...site, lat: 10.7891 };
    const empty = { upsertedSites: {}, deletedSiteIds: [] };
    expect(mergeCatalogSites([site], [legacy], empty)[0].lat).toBe(site.lat);
    expect(mergeCatalogSites([site], [edit], empty)[0].lat).toBe(edit.lat);
    expect(mergeCatalogSites([site], [edit], { ...empty, upsertedSites: { [site.id]: legacy } })[0]).toBe(legacy);
  });
});
