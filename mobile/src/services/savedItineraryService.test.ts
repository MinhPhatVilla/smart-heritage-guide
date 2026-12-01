import { describe, expect, it } from 'vitest';
import { HERITAGE_SITES } from '../data/heritageSites';
import {
  CURATED_ITINERARY_PRESETS,
  generatePlanFromPreset,
} from './savedItineraryService';

describe('savedItineraryService — Curated Ready-Made Presets across Greater HCMC', () => {
  it('exposes 6 diverse ready-made presets covering core, rainy day, Cu Chi, Vung Tau, 3-day HCMC, and Con Dao', () => {
    expect(CURATED_ITINERARY_PRESETS.length).toBe(6);
    const zonePaths = new Set(CURATED_ITINERARY_PRESETS.map((p) => p.zonePath));
    expect(zonePaths.has('hcm.core')).toBe(true);
    expect(zonePaths.has('hcm')).toBe(true);
    expect(zonePaths.has('hcm.vung_tau')).toBe(true);
    expect(zonePaths.has('hcm.con_dao')).toBe(true);
  });

  it('generates valid, non-empty multi-day timelines from every single preset offline-first', async () => {
    for (const preset of CURATED_ITINERARY_PRESETS) {
      const { plan } = await generatePlanFromPreset(preset, HERITAGE_SITES);
      expect(plan.days.length).toBe(preset.numDays);
      expect(plan.summary.totalSites).toBeGreaterThanOrEqual(2);
      const allSiteIds = plan.days
        .flatMap((d) => d.timeline)
        .filter((it) => it.itemType === 'site' && it.siteId)
        .map((it) => it.siteId!);
      // Zero duplicates within preset plan
      expect(new Set(allSiteIds).size).toBe(allSiteIds.length);
    }
  });
});
