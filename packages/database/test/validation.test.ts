import { describe, expect, it } from 'vitest';
import { validateDriverLocation } from '../src/server/driver-backend.js';
import { clientAddress } from '../src/server/login-throttle.js';
import { readJsonBody } from '../src/server/validation.js';

describe('request bodies', () => {
  const body = (text: string) => ({ text: async () => text });

  it('reads a JSON object', async () => {
    await expect(readJsonBody(body('{"status":"boarded"}'))).resolves.toEqual({
      status: 'boarded',
    });
  });
  it.each(['', '{', 'null', '[]', '"text"', '7'])(
    'refuses %j as a client mistake',
    async (text) => {
      await expect(readJsonBody(body(text))).rejects.toMatchObject({ status: 400 });
    },
  );
  it('measures the limit in bytes', async () => {
    const text = JSON.stringify({ name: 'ş'.repeat(10) });
    await expect(readJsonBody(body(text), text.length)).rejects.toMatchObject({ status: 413 });
  });
});

describe('client address', () => {
  const from = (headers: Record<string, string>) => clientAddress(new Headers(headers));

  it('takes the first address the hosting proxy reports', () => {
    expect(from({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })).toBe('203.0.113.7');
    expect(from({ 'x-real-ip': '203.0.113.8', 'x-forwarded-for': '10.0.0.1' })).toBe('203.0.113.8');
  });
  it('is unknown without a proxy', () => {
    expect(from({})).toBeNull();
  });
});

describe('driver GPS fixes', () => {
  const now = new Date('2031-01-01T12:00:00.000Z');
  const fix = { longitude: 41.94, latitude: 37.93, speedKph: 62.5, headingDeg: 270 };
  const at = (recordedAt: unknown) => validateDriverLocation({ ...fix, recordedAt }, now);

  it('fills in what a phone may leave out', () => {
    expect(validateDriverLocation({ longitude: 41.94, latitude: 37.93 }, now)).toEqual({
      longitude: 41.94,
      latitude: 37.93,
      speedKph: 0,
      headingDeg: 0,
      recordedAt: now,
    });
  });
  it('accepts a slightly fast clock and fixes kept while the signal was gone', () => {
    expect(at('2031-01-01T12:01:30.000Z').recordedAt.toISOString()).toBe(
      '2031-01-01T12:01:30.000Z',
    );
    expect(at('2031-01-01T04:00:00.000Z')).toBeDefined();
  });
  it.each(['2031-01-01T12:05:00.000Z', '2030-12-31T12:00:00.000Z', 'dün', 7, null])(
    'refuses a fix recorded at %j',
    (recordedAt) => {
      expect(() => at(recordedAt)).toThrow();
    },
  );
  it.each([
    null,
    {},
    { ...fix, longitude: 181 },
    { ...fix, latitude: '37.9' },
    { ...fix, speedKph: -1 },
    { ...fix, speedKph: 500 },
    { ...fix, headingDeg: 361 },
  ])('refuses an impossible position: %j', (input) => {
    expect(() => validateDriverLocation(input, now)).toThrow();
  });
});
