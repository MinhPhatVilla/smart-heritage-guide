import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  formatMinutesToHhmm,
  formatTripDateLabel,
  formatVndInputDisplay,
  getAllowedTagsForZone,
  parseHhmmToMinutes,
} from '../utils/itineraryScheduleUtils';

describe('ItinerarySchedulePickers helpers & zone-tag compatibility', () => {
  it('excludes beach_island from urban HCMC core and Binh Duong', () => {
    expect(getAllowedTagsForZone('hcm.core')).not.toContain('beach_island');
    expect(getAllowedTagsForZone('hcm.binh_duong')).not.toContain('beach_island');
    expect(getAllowedTagsForZone('hcm.vung_tau')).toContain('beach_island');
    expect(getAllowedTagsForZone('hcm.con_dao')).toContain('beach_island');
    expect(getAllowedTagsForZone('hcm.suburban')).toContain('beach_island');
  });

  it('computes calendar date offsets and formats labels accurately', () => {
    expect(addDaysIso('2026-12-30', 3)).toBe('2027-01-02');
    expect(formatTripDateLabel('2026-12-17', true)).toContain('17/12/2026');
  });

  it('parses and formats wheel time minutes and manual VND budget cleanly', () => {
    expect(parseHhmmToMinutes('08:45')).toBe(525);
    expect(formatMinutesToHhmm(525)).toBe('08:45');
    expect(formatVndInputDisplay('750000')).toMatch(/750[.,]000/);
    expect(formatVndInputDisplay('')).toBe('');
  });
});
