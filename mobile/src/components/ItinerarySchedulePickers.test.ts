import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  evaluateTodayTimeWarning,
  formatMinutesToHhmm,
  formatTripDateLabel,
  formatVndInputDisplay,
  getAllowedTagsForZone,
  parseHhmmToMinutes,
  reorderDayTimeline,
  resolveSmartDefaultSchedule,
  validateTimelineOpeningWindows,
} from '../utils/itineraryScheduleUtils';
import { ItineraryDay } from '../types/itinerary';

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

  it('auto-shifts default start date to tomorrow when late at night and clamps daytime start', () => {
    const lateNight = new Date(2026, 11, 17, 22, 50, 0);
    const lateRes = resolveSmartDefaultSchedule(lateNight);
    expect(lateRes.startDateIso).toBe('2026-12-18');
    expect(lateRes.dayStartTime).toBe('08:00');
    expect(lateRes.autoShiftedToTomorrow).toBe(true);

    const afternoon = new Date(2026, 11, 17, 14, 10, 0);
    const aftRes = resolveSmartDefaultSchedule(afternoon);
    expect(aftRes.startDateIso).toBe('2026-12-17');
    expect(aftRes.dayStartTime).toBe('14:30');
    expect(aftRes.autoShiftedToTomorrow).toBe(false);
  });

  it('flags past start time and late-night warnings when user picks today', () => {
    const lateNight = new Date(2026, 11, 17, 22, 52, 0);
    const lateWarn = evaluateTodayTimeWarning('2026-12-17', '08:00', '19:30', lateNight);
    expect(lateWarn.isTooLateForToday).toBe(true);
    expect(lateWarn.message).toContain('22:52');

    const midday = new Date(2026, 11, 17, 13, 15, 0);
    const midWarn = evaluateTodayTimeWarning('2026-12-17', '08:00', '19:30', midday);
    expect(midWarn.isTooLateForToday).toBe(false);
    expect(midWarn.isStartInPast).toBe(true);
    expect(midWarn.effectiveStartTime).toBe('13:30');
  });

  it('reorders timeline stops and recalculates order, travel and arrival times', () => {
    const day: ItineraryDay = {
      dayIndex: 1,
      themeTitle: 'Ngày 1',
      primaryZonePath: 'hcm.core',
      weatherCondition: 'clear',
      totalDistanceKm: 1,
      totalTravelMinutes: 10,
      totalVisitMinutes: 120,
      timeline: [
        {
          order: 1,
          itemType: 'site',
          siteId: 'a',
          restaurantId: null,
          mealSlot: null,
          title: 'Điểm A',
          subtitle: '',
          zonePath: 'hcm.core',
          spaceType: 'indoor',
          lat: 10.777,
          lng: 106.695,
          arrivalTime: '09:00',
          departureTime: '10:00',
          durationMinutes: 60,
          travelFromPrevMinutes: 0,
          travelFromPrevMeters: 0,
          detourMeters: 0,
          estimatedCostVnd: 0,
          score: 0.9,
          imageUrl: '',
          reasons: [],
        },
        {
          order: 2,
          itemType: 'site',
          siteId: 'b',
          restaurantId: null,
          mealSlot: null,
          title: 'Điểm B',
          subtitle: '',
          zonePath: 'hcm.core',
          spaceType: 'outdoor',
          lat: 10.78,
          lng: 106.7,
          arrivalTime: '10:10',
          departureTime: '11:10',
          durationMinutes: 60,
          travelFromPrevMinutes: 10,
          travelFromPrevMeters: 600,
          detourMeters: 0,
          estimatedCostVnd: 0,
          score: 0.8,
          imageUrl: '',
          reasons: [],
        },
      ],
    };

    const reordered = reorderDayTimeline(day, 0, 1, 'walking');
    expect(reordered.timeline[0].siteId).toBe('b');
    expect(reordered.timeline[0].order).toBe(1);
    expect(reordered.timeline[0].arrivalTime).toBe('09:00');
    expect(reordered.timeline[0].departureTime).toBe('10:00');
    expect(reordered.timeline[1].siteId).toBe('a');
    expect(reordered.timeline[1].order).toBe(2);
    expect(reordered.timeline[1].travelFromPrevMeters).toBeGreaterThan(0);
    expect(reordered.timeline[1].travelFromPrevMinutes).toBeGreaterThan(0);

    // Locked checked-in stop cannot be moved
    const lockedAttempt = reorderDayTimeline(day, 0, 1, 'walking', {
      lockedCompletedSiteIds: new Set(['a']),
    });
    expect(lockedAttempt.timeline[0].siteId).toBe('a');

    // Opening-window validation catches stops scheduled past closing time
    const conflicts = validateTimelineOpeningWindows(reordered, {
      a: '07:30 - 09:30',
      b: '08:00 - 17:00',
    });
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].siteId).toBe('a');
  });
});
