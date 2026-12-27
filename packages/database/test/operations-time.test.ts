import { describe, expect, it } from 'vitest';
import {
  operationsDay,
  operationsDayRange,
  operationsInstant,
  shiftOperationsDay,
  utcDate,
} from '../src/server/operations-time.js';

describe('operations time', () => {
  it('uses the Turkish calendar day around midnight', () => {
    expect(operationsDay('2035-01-15T20:59:59.000Z')).toBe('2035-01-15');
    expect(operationsDay('2035-01-15T21:00:00.000Z')).toBe('2035-01-16');
    expect(operationsDay(new Date('2035-12-31T21:30:00.000Z'))).toBe('2036-01-01');
  });

  it('finds the instant a Turkish clock shows', () => {
    expect(operationsInstant('2035-01-15', '09:00')?.toISOString()).toBe(
      '2035-01-15T06:00:00.000Z',
    );
    expect(operationsInstant('2035-01-15', '01:30')?.toISOString()).toBe(
      '2035-01-14T22:30:00.000Z',
    );
    // Türkiye still switched to summer time in 2015, so the offset must follow the date.
    expect(operationsInstant('2015-01-15', '09:00')?.toISOString()).toBe(
      '2015-01-15T07:00:00.000Z',
    );
    expect(operationsInstant('2015-07-15', '09:00')?.toISOString()).toBe(
      '2015-07-15T06:00:00.000Z',
    );
  });

  it.each([
    ['2035-02-30', '09:00'],
    ['2035-1-5', '09:00'],
    ['not-a-date', '09:00'],
    ['2035-01-15', '24:00'],
    ['2035-01-15', '9:00'],
  ])('rejects %s %s', (day, time) => {
    expect(operationsInstant(day, time)).toBeNull();
  });

  it('covers exactly one Turkish day', () => {
    const range = operationsDayRange('2035-01-15');
    expect(range?.start.toISOString()).toBe('2035-01-14T21:00:00.000Z');
    expect(range?.end.toISOString()).toBe('2035-01-15T21:00:00.000Z');
    expect(operationsDayRange('2035-13-01')).toBeNull();
    expect(shiftOperationsDay('2035-02-28', 1)).toBe('2035-03-01');
    expect(shiftOperationsDay('2035-01-01', -1)).toBe('2034-12-31');
  });

  it('reads database text as UTC and keeps an explicit zone', () => {
    const expected = '2030-01-01T10:00:00.000Z';
    expect(utcDate('2030-01-01 10:00:00').toISOString()).toBe(expected);
    expect(utcDate('2030-01-01 10:00:00.123').toISOString()).toBe('2030-01-01T10:00:00.123Z');
    expect(utcDate('2030-01-01T10:00:00.000Z').toISOString()).toBe(expected);
    expect(utcDate('2030-01-01 10:00:00+00').toISOString()).toBe(expected);
    expect(utcDate('2030-01-01 13:00:00+03:00').toISOString()).toBe(expected);
    expect(utcDate(new Date(expected)).toISOString()).toBe(expected);
    expect(() => utcDate('yesterday')).toThrow('Invalid database timestamp.');
  });
});
