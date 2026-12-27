import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passenger } from '../src/components/DriverProvider';
import { dayKey, dayLabel, formatDuration, formatTime, formatToday } from '../src/lib/format';
import { gpsStatus } from '../src/lib/gps-status';
import { readMarks, withMarks, writeMarks } from '../src/lib/pending-marks';
import { groupTrips } from '../src/lib/trip-list';

describe('times on the driver screens', () => {
  // 20 minutes past midnight in Turkey, still the evening before in London and New York.
  const midnight = Date.parse('2026-12-27T21:20:00Z');

  it('are Turkish, whatever zone the phone is set to', () => {
    expect(formatTime('2026-12-27T11:05:00Z')).toBe('14:05');
    expect(formatToday(midnight)).toBe('28 Aralık Pazartesi · 00:20');
    expect(dayKey(midnight)).toBe('2026-12-28');
  });

  it('name the day a trip leaves', () => {
    expect(dayLabel('2026-12-28T06:00:00Z', midnight)).toBe('Bugün');
    expect(dayLabel('2026-12-28T21:30:00Z', midnight)).toBe('Yarın');
    expect(dayLabel('2027-01-02T06:00:00Z', midnight)).toBe('2 Ocak Cumartesi');
    expect(dayLabel('2027-01-02T06:00:00Z', midnight, true)).toBe('2 Oca Cmt');
  });

  it('give durations in the unit a driver would use', () => {
    expect([0, 45, 60, 89, 420, 435, 1440, 2900].map(formatDuration)).toEqual([
      '0 dk',
      '45 dk',
      '1 sa',
      '1 sa 29 dk',
      '7 sa',
      '7 sa',
      '1 gün',
      '2 gün',
    ]);
  });
});

describe('GPS status', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const status = (sharing: boolean, secondsAgo: number | null) =>
    gpsStatus({
      sharing,
      now,
      lastLocationAt: secondsAgo === null ? null : now - secondsAgo * 1000,
    });

  it('counts only positions the server confirmed as live', () => {
    expect(status(false, 5)).toEqual({ state: 'off' });
    expect(status(true, null)).toEqual({ state: 'waiting' });
    expect(status(true, 20)).toEqual({ state: 'live' });
    expect(status(true, 61)).toEqual({ state: 'stale', minutes: 1 });
    expect(status(true, 400)).toEqual({ state: 'stale', minutes: 6 });
  });
});

describe('marks made without signal', () => {
  const manifest = [
    { ticketId: 'a', boardingStatus: 'pending' },
    { ticketId: 'b', boardingStatus: 'boarded' },
  ] as Passenger[];

  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('cover the server list until they are sent', () => {
    expect(withMarks(manifest, { a: 'boarded' }).map((item) => item.boardingStatus)).toEqual([
      'boarded',
      'boarded',
    ]);
    expect(withMarks(manifest, {})).toBe(manifest);
  });

  it('survive a closed page, per trip', () => {
    writeMarks('trip-1', { a: 'boarded', b: 'alighted' });
    expect(readMarks('trip-1')).toEqual({ a: 'boarded', b: 'alighted' });
    expect(readMarks('trip-2')).toEqual({});
    writeMarks('trip-1', {});
    expect(readMarks('trip-1')).toEqual({});
  });

  it('ignore storage that is damaged or missing', () => {
    window.localStorage.setItem('ske-driver-marks:trip-1', '{"a":"teleported","b":"boarded"}');
    expect(readMarks('trip-1')).toEqual({ b: 'boarded' });
    window.localStorage.setItem('ske-driver-marks:trip-1', 'not json');
    expect(readMarks('trip-1')).toEqual({});
    vi.stubGlobal('window', {});
    expect(readMarks('trip-1')).toEqual({});
    expect(() => writeMarks('trip-1', { a: 'boarded' })).not.toThrow();
  });
});

describe('trip lists', () => {
  const trip = (id: string, departureTime: string, status = 'scheduled') => ({
    id,
    departureTime,
    status,
  });

  it('split today from later days and keep a running trip in sight', () => {
    const now = Date.parse('2026-12-27T21:20:00Z');
    const { today, later } = groupTrips(
      [
        trip('night', '2026-12-27T19:00:00Z', 'in_transit'),
        trip('missed', '2026-12-27T08:00:00Z'),
        trip('morning', '2026-12-28T05:00:00Z'),
        trip('called-off', '2026-12-28T09:00:00Z', 'cancelled'),
        trip('tomorrow', '2026-12-28T21:30:00Z'),
        trip('called-off-later', '2026-12-30T09:00:00Z', 'cancelled'),
      ],
      now,
    );
    expect(today.map((item) => item.id)).toEqual(['night', 'morning', 'called-off']);
    expect(later.map((item) => item.id)).toEqual(['tomorrow']);
  });
});
