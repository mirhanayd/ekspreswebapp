import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  dayDate,
  dayOf,
  daysBetween,
  isDay,
  monthGrid,
  shiftMonth,
  today,
} from '../src/lib/days';

afterEach(() => vi.useRealTimers());

describe('days in Türkiye', () => {
  it('names the Turkish day of an instant, not the UTC one', () => {
    expect(dayOf('2026-12-27T20:59:00Z')).toBe('2026-12-27');
    expect(dayOf('2026-12-27T21:00:00Z')).toBe('2026-12-28');
  });

  it('starts today at Turkish midnight', () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T21:30:00Z') });
    expect(today()).toBe('2027-01-01');
  });

  it('adds and counts days across months, leap years and new year', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-27', '2027-01-03')).toBe(7);
    expect(daysBetween('2027-01-03', '2026-12-27')).toBe(-7);
  });

  it('accepts only days that exist', () => {
    expect(isDay('2026-02-28')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-13-01')).toBe(false);
    expect(isDay('28.02.2026')).toBe(false);
    expect(isDay(undefined)).toBe(false);
  });

  it('keeps the day when it goes back and forth between a day and an instant', () => {
    for (const day of ['2026-01-01', '2026-06-15', '2026-12-31']) {
      expect(dayOf(dayDate(day))).toBe(day);
    }
  });
});

describe('calendar months', () => {
  it('moves by months over the year end', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('lays a month out in whole weeks that start on Monday', () => {
    const cells = monthGrid('2026-12'); // 1 December 2026 is a Tuesday.
    expect(cells.length % 7).toBe(0);
    expect(cells.slice(0, 3)).toEqual([null, '2026-12-01', '2026-12-02']);
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells[6]).toBe('2026-12-06'); // The first Sunday closes the first week.
  });
});
