import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  formatKm,
  formatLongDate,
  formatMinorPrice,
  formatNearDay,
  formatPrice,
  formatTime,
  minutesBetween,
  placeShortName,
} from '../src/lib/format';

describe('times and days', () => {
  it('shows the clock in Türkiye for an instant from the server', () => {
    expect(formatTime('2026-12-28T06:00:00.000Z')).toBe('09:00');
    expect(formatTime(new Date('2026-12-27T21:05:00Z'))).toBe('00:05');
    expect(formatLongDate('2026-12-27T21:05:00Z')).toBe('28 Aralık Pazartesi');
  });

  it('names the days around today and dates the others', () => {
    const near = (value: string, short = false) =>
      formatNearDay(value, { now: '2026-12-28', short });
    expect(near('2026-12-27T12:00:00Z')).toBe('Dün');
    expect(near('2026-12-28T12:00:00Z')).toBe('Bugün');
    expect(near('2026-12-28T21:30:00Z')).toBe('Yarın');
    expect(near('2027-01-02T12:00:00Z')).toBe('2 Ocak');
    expect(near('2027-01-02T12:00:00Z', true)).toBe('2 Oca');
  });

  it('writes durations without empty parts', () => {
    expect(formatDuration(200)).toBe('3 sa 20 dk');
    expect(formatDuration(180)).toBe('3 sa');
    expect(formatDuration(7.4)).toBe('7 dk');
    expect(formatDuration(-5)).toBe('0 dk');
    expect(minutesBetween('2026-12-28T06:00:00Z', '2026-12-28T09:20:00Z')).toBe(200);
  });
});

describe('prices and distances', () => {
  it('writes kuruş only when there are any and keeps the sign on the line', () => {
    expect(formatPrice(450)).toBe('450\u00a0₺');
    expect(formatPrice(275.5)).toBe('275,50\u00a0₺');
    expect(formatPrice(1250)).toBe('1.250\u00a0₺');
    expect(formatMinorPrice(27550)).toBe('275,50\u00a0₺');
  });

  it('writes tenths of a kilometre only close to the stop', () => {
    expect(formatKm(0.04)).toBe('0,0');
    expect(formatKm(7.24)).toBe('7,2');
    expect(formatKm(9.94)).toBe('9,9');
    expect(formatKm(9.96)).toBe('10');
    expect(formatKm(158.4)).toBe('158');
  });

  it('shortens a terminal to its town', () => {
    expect(placeShortName('Diyarbakır Şehirlerarası Terminali')).toBe('Diyarbakır');
    expect(placeShortName('Kurtalan')).toBe('Kurtalan');
  });
});
