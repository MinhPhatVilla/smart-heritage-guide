import { describe, expect, it } from 'vitest';
import { HERITAGE_SITES } from '../data/heritageSites';
import {
  buildDynamicItinerarySuggestions,
  generatePlanFromPreset,
  pickNextDynamicSuggestion,
} from './savedItineraryService';

describe('savedItineraryService — Dynamic AI Suggestions with Verified Photos & Auto-Replacement', () => {
  it('generates dynamic suggestions with real verified cover & preview photos from HERITAGE_SITES', () => {
    const suggestions = buildDynamicItinerarySuggestions(HERITAGE_SITES, {
      count: 6,
      liveWeather: 'clear',
    });
    expect(suggestions.length).toBe(6);
    for (const s of suggestions) {
      expect(s.coverImage.startsWith('http')).toBe(true);
      expect((s.previewImages || []).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('auto-replaces saved/completed suggestions with fresh new recommendations (even beyond all 12 blueprints)', () => {
    const initial = buildDynamicItinerarySuggestions(HERITAGE_SITES, {
      count: 6,
    });
    const usedIds = initial.map((s) => s.id);
    const nextBatch = buildDynamicItinerarySuggestions(HERITAGE_SITES, {
      excludeIds: usedIds,
      count: 6,
    });
    expect(nextBatch.length).toBe(6);
    for (const item of nextBatch) {
      expect(usedIds).not.toContain(item.id);
      expect(item.coverImage.startsWith('http')).toBe(true);
    }

    const singleNext = pickNextDynamicSuggestion(HERITAGE_SITES, {
      excludeIds: [...usedIds, ...nextBatch.map((s) => s.id)],
      seed: 3,
    });
    expect(singleNext.id.startsWith('sug-auto-')).toBe(true);
    expect(singleNext.coverImage.startsWith('http')).toBe(true);
  });

  it('generates valid zero-duplicate multi-day timelines from every dynamic suggestion', async () => {
    const suggestions = buildDynamicItinerarySuggestions(HERITAGE_SITES, {
      count: 6,
    });
    for (const sug of suggestions) {
      const { plan } = await generatePlanFromPreset(sug, HERITAGE_SITES);
      expect(plan.days.length).toBe(sug.numDays);
      expect(plan.summary.totalSites).toBeGreaterThanOrEqual(2);
      const allSiteIds = plan.days
        .flatMap((d) => d.timeline)
        .filter((it) => it.itemType === 'site' && it.siteId)
        .map((it) => it.siteId!);
      expect(new Set(allSiteIds).size).toBe(allSiteIds.length);
    }
  });
});
