import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackingPosition } from '@ekspres/database';
import { alertDistances } from '../src/lib/alerts';
import { freshness, newer, received } from '../src/lib/position';
import {
  distanceKm,
  measureRoute,
  minutesLeft,
  pointAtRouteKm,
  projectOnRoute,
  timetableSpeed,
  type Coordinates,
} from '../src/lib/route-progress';

/** Straight east along the 38th parallel: one degree is about 87.6 km. */
const ROUTE: Coordinates = [
  [41, 38],
  [42, 38],
  [43, 38],
];

describe('progress along the road', () => {
  const metrics = measureRoute(ROUTE);

  it('measures the line', () => {
    expect(metrics.cumulative).toHaveLength(3);
    expect(metrics.totalKm).toBeCloseTo(175.24, 1);
  });

  it('puts a bus beside the road on the closest part of it', () => {
    const on = projectOnRoute(ROUTE, metrics, { longitude: 42.5, latitude: 38.01 });
    expect(on?.index).toBe(1);
    expect(on?.travelledKm).toBeCloseTo(metrics.totalKm * 0.75, 1);
  });

  it('stays on the line before the start and after the end', () => {
    const at = (longitude: number) =>
      projectOnRoute(ROUTE, metrics, { longitude, latitude: 38 })?.travelledKm;
    expect(at(40)).toBeCloseTo(0, 5);
    expect(at(44)).toBeCloseTo(metrics.totalKm, 5);
    expect(
      projectOnRoute([[41, 38]], measureRoute([[41, 38]]), { longitude: 41, latitude: 38 }),
    ).toBe(null);
  });

  it('finds the point a given distance down the road', () => {
    const point = pointAtRouteKm(ROUTE, metrics, metrics.totalKm - 5);
    expect(distanceKm(point, { longitude: 43, latitude: 38 })).toBeCloseTo(5, 2);
    expect(pointAtRouteKm(ROUTE, metrics, 9999)).toEqual({ longitude: 43, latitude: 38 });
    expect(pointAtRouteKm(ROUTE, metrics, -1)).toEqual({ longitude: 41, latitude: 38 });
  });
});

describe('minutes left', () => {
  it('follows the timetable far away and the bus itself near the stop', () => {
    expect(timetableSpeed(180, 180)).toBe(60);
    expect(minutesLeft(60, 95, 60)).toBe(60);
    expect(minutesLeft(10, 60, 80)).toBe(10);
  });

  it('does not count on a standing bus, a wild speed or a broken timetable', () => {
    expect(minutesLeft(10, 0, 60)).toBe(10);
    expect(minutesLeft(10, 400, 60)).toBe(6);
    expect(timetableSpeed(180, 0)).toBe(25);
    expect(timetableSpeed(180, 10)).toBe(100);
    expect(minutesLeft(0, 60, 60)).toBe(1);
  });
});

describe('how far a position can be trusted', () => {
  const NOW = Date.parse('2026-12-27T10:00:00Z');
  const sent = (recordedAt: string) =>
    ({ longitude: 41, latitude: 38, speedKph: 70, headingDeg: 90, recordedAt }) as TrackingPosition;
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  it('uses the age from the server, whatever the clocks say', () => {
    // The driver's phone is an hour ahead; the server received the position ten seconds ago.
    const position = received(sent('2026-12-27T11:00:00Z'), 10);
    expect(freshness(position, NOW, true)).toEqual({ level: 'live', label: 'CANLI' });
  });

  it('tells how old a position is and when the connection is gone', () => {
    const position = received(sent('2026-12-27T09:57:00Z'), 180);
    expect(freshness(position, NOW, true)).toEqual({ level: 'late', label: '3 dk önce' });
    expect(freshness(position, NOW, false).label).toBe('Bağlantı yok · 3 dk önce');
    expect(freshness(position, NOW + 3 * 60_000, true).level).toBe('stale');
    expect(freshness(position, NOW + 2 * 3_600_000, true).label).toBe('2 sa önce');
    expect(freshness(null, NOW, true)).toEqual({ level: 'none', label: 'Konum bekleniyor' });
    expect(freshness(null, NOW, false).label).toBe('Bağlantı yok');
  });

  it('never goes back to an older position', () => {
    const first = received(sent('2026-12-27T09:59:30Z'), 30);
    const older = received(sent('2026-12-27T09:59:00Z'), 60);
    expect(newer(first, older)).toBe(first);
    expect(newer(older, first)).toBe(first);
    expect(newer(null, older)).toBe(older);
  });
});

it('names the alert distances that are on', () => {
  expect(alertDistances({ km5: true, km1: true })).toBe('5 ve 1 km');
  expect(alertDistances({ km5: true, km1: false })).toBe('5 km');
  expect(alertDistances({ km5: false, km1: true })).toBe('1 km');
  expect(alertDistances({ km5: false, km1: false })).toBe('');
});
