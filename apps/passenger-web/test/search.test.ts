import { describe, expect, it } from 'vitest';
import {
  findRoute,
  groupByDay,
  nearestDays,
  readSearch,
  searchHref,
  searchWindow,
  WINDOW_DAYS,
  type FoundTrip,
} from '../src/lib/search';

const SIIRT = '11111111-1111-4111-8111-111111111111';
const DIYARBAKIR = '22222222-2222-4222-8222-222222222222';

const trip = (id: string, departureTime: string) =>
  ({ trip: { id, departureTime }, route: {}, bus: {}, availableSeats: 1 }) as unknown as FoundTrip;

describe('what a search address asks for', () => {
  it('keeps valid places and a coming day', () => {
    const query = { originId: SIIRT, destinationId: DIYARBAKIR, date: '2026-12-29' };
    expect(readSearch(query, '2026-12-27')).toEqual(query);
    expect(searchHref(query)).toBe(
      `/search?originId=${SIIRT}&destinationId=${DIYARBAKIR}&date=2026-12-29`,
    );
  });

  it('leaves out broken ids, impossible days and days that are over', () => {
    const read = (date: string) => readSearch({ originId: 'x', date }, '2026-12-27');
    expect(read('2026-12-26')).toEqual({});
    expect(read('2026-02-30')).toEqual({});
    expect(read('2026-12-27').date).toBe('2026-12-27');
    expect(searchHref({})).toBe('/search');
  });
});

describe('the day strip', () => {
  it('covers two weeks from today', () => {
    const days = searchWindow('2026-12-27', '2027-01-09');
    expect(days).toHaveLength(WINDOW_DAYS);
    expect([days[0], days[13]]).toEqual(['2026-12-27', '2027-01-09']);
  });

  it('moves with a later day, so the picked day stays on it', () => {
    const days = searchWindow('2026-12-27', '2027-02-10');
    expect(days[0]).toBe('2027-02-07');
    expect(days).toContain('2027-02-10');
  });
});

describe('trips by day', () => {
  const groups = groupByDay([
    trip('a', '2026-12-27T20:00:00Z'),
    trip('b', '2026-12-27T21:00:00Z'), // Already the 28th in Türkiye.
    trip('c', '2026-12-28T06:00:00Z'),
    trip('d', '2026-12-31T06:00:00Z'),
  ]);

  it('groups by the Turkish day', () => {
    expect(groups.map(({ day, trips }) => [day, trips.map((item) => item.trip.id)])).toEqual([
      ['2026-12-27', ['a']],
      ['2026-12-28', ['b', 'c']],
      ['2026-12-31', ['d']],
    ]);
  });

  it('offers the next days with trips first, then earlier ones', () => {
    expect(nearestDays(groups, '2026-12-29').map(({ day }) => day)).toEqual([
      '2026-12-31',
      '2026-12-28',
    ]);
    expect(nearestDays(groups, '2027-01-05').map(({ day }) => day)).toEqual([
      '2026-12-31',
      '2026-12-28',
    ]);
  });
});

it('finds a route only in its own direction', () => {
  const route = { id: 'r', originId: SIIRT, destinationId: DIYARBAKIR } as never;
  expect(findRoute([route], SIIRT, DIYARBAKIR)).toBe(route);
  expect(findRoute([route], DIYARBAKIR, SIIRT)).toBeUndefined();
});
