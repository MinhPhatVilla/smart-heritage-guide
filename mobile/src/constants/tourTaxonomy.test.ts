import { describe, expect, it } from 'vitest';
import { HERITAGE_SITES } from '../data/heritageSites';
import {
  inferRestaurantMealSlots,
  inferSiteTourMeta,
  parseTicketVnd,
  resolveGeoZoneFromCoords,
  zonePathMatches,
} from './tourTaxonomy';

describe('tourTaxonomy — Hierarchical Geo-Zones & Standardized Editorial Labels', () => {
  it('auto-detects all 5 hierarchical sub-zones of HCMC via Point-in-Polygon', () => {
    const core = resolveGeoZoneFromCoords(10.7769, 106.6953, 'Quận 1 · TP.HCM', 'Quận 1');
    expect(core.zonePath).toBe('hcm.core');
    expect(core.destinationId).toBe('hcm');
    expect(core.accessType).toBe('mainland');

    const cuchi = resolveGeoZoneFromCoords(11.1425, 106.4622, 'Củ Chi · TP.HCM', 'Củ Chi');
    const cangio = resolveGeoZoneFromCoords(10.4114, 106.9547, 'Cần Giờ · TP.HCM', 'Cần Giờ');
    expect(cuchi.zonePath).toBe('hcm.suburban');
    expect(cangio.zonePath).toBe('hcm.suburban');

    const bd = resolveGeoZoneFromCoords(10.9804, 106.6519, 'Thủ Dầu Một · Bình Dương', 'Thủ Dầu Một');
    expect(bd.zonePath).toBe('hcm.binh_duong');

    const vt = resolveGeoZoneFromCoords(10.338, 107.0906, 'Vũng Tàu · TP.HCM', 'Vũng Tàu');
    expect(vt.zonePath).toBe('hcm.vung_tau');

    const cd = resolveGeoZoneFromCoords(8.6833, 106.6075, 'Côn Đảo · TP.HCM', 'Côn Đảo');
    expect(cd.zonePath).toBe('hcm.con_dao');
    expect(cd.accessType).toBe('island');
  });

  it('supports parent-to-child hierarchical zone filtering', () => {
    expect(zonePathMatches('hcm.core', 'hcm')).toBe(true);
    expect(zonePathMatches('hcm.binh_duong', 'hcm')).toBe(true);
    expect(zonePathMatches('hcm.vung_tau', 'hcm')).toBe(true);
    expect(zonePathMatches('hcm.con_dao', 'hcm')).toBe(true);
    expect(zonePathMatches('hcm.vung_tau', 'vn')).toBe(true);
    expect(zonePathMatches('hcm.core', 'hcm.vung_tau')).toBe(false);
    expect(zonePathMatches('hcm.con_dao', 'hcm.vung_tau')).toBe(false);
  });

  it('parses ticket prices and restaurant meal slots accurately', () => {
    expect(parseTicketVnd('Miễn phí tham quan')).toEqual({
      ticketVnd: 0,
      budgetTier: 'free',
    });
    expect(parseTicketVnd('40.000đ')).toEqual({
      ticketVnd: 40000,
      budgetTier: 'low',
    });
    expect(parseTicketVnd('90.000đ – 120.000đ')).toEqual({
      ticketVnd: 105000,
      budgetTier: 'medium',
    });

    const cafeSlots = inferRestaurantMealSlots(
      'Cà Phê Sữa Đá Sài Gòn',
      'Cà phê truyền thống'
    );
    expect(cafeSlots).toContain('cafe');

    const phoSlots = inferRestaurantMealSlots(
      'Phở Hòa Pasteur',
      'Phở truyền thống'
    );
    expect(phoSlots).toContain('breakfast');
    expect(phoSlots).toContain('lunch');
    expect(phoSlots).toContain('dinner');
  });

  it('auto-enriches all mobile heritage sites with complete standardized tourMeta & mealSlots', () => {
    expect(HERITAGE_SITES.length).toBeGreaterThanOrEqual(115);

    const byZone: Record<string, number> = {};
    for (const site of HERITAGE_SITES) {
      expect(site.tourMeta).toBeDefined();
      const meta = site.tourMeta!;
      expect(meta.zonePath.startsWith('hcm.')).toBe(true);
      expect(meta.bestTimeSlots.length).toBeGreaterThan(0);
      expect(meta.experienceTags.length).toBeGreaterThan(0);
      expect(meta.openingWindows.length).toBeGreaterThan(0);
      expect(meta.recommendedVisitMinutes).toBeGreaterThanOrEqual(30);
      byZone[meta.zonePath] = (byZone[meta.zonePath] || 0) + 1;

      if (meta.zonePath === 'hcm.con_dao') {
        expect(meta.accessType).toBe('island');
      }

      for (const rest of site.nearbyRestaurants) {
        expect(rest.mealSlots && rest.mealSlots.length > 0).toBe(true);
      }
    }

    expect(byZone['hcm.core']).toBeGreaterThanOrEqual(54);
    expect(byZone['hcm.suburban']).toBeGreaterThanOrEqual(6);
    expect(byZone['hcm.binh_duong']).toBeGreaterThanOrEqual(12);
    expect(byZone['hcm.vung_tau']).toBeGreaterThanOrEqual(35);
    expect(byZone['hcm.con_dao']).toBeGreaterThanOrEqual(8);
  });

  it('preserves explicit Admin/Editor overrides when inferring tourMeta', () => {
    const overridden = inferSiteTourMeta({
      siteId: 'custom-site',
      nameVi: 'Điểm mới biên tập viên',
      category: 'museum',
      city: 'Quận 1 · TP.HCM',
      district: 'Quận 1',
      lat: 10.7769,
      lng: 106.6953,
      openingHours: '08:00 – 17:00',
      ticketPrice: 'Miễn phí',
      explicit: {
        spaceType: 'outdoor',
        recommendedVisitMinutes: 120,
        bestTimeSlots: ['sunset', 'evening'],
      },
    });
    expect(overridden.spaceType).toBe('outdoor');
    expect(overridden.recommendedVisitMinutes).toBe(120);
    expect(overridden.bestTimeSlots).toEqual(['sunset', 'evening']);
  });
});
