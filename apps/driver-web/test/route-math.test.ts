import { describe, expect, it } from 'vitest';
import { legProgress, type Coordinates } from '../src/lib/route-math';

// A due-west line along latitude 37.9: one degree of longitude is about 87.7 km.
const KM_PER_DEGREE = 87.74;
const line: Coordinates = [
  [42, 37.9],
  [41, 37.9],
];
const at = (km: number) => ({ longitude: 42 - km / KM_PER_DEGREE, latitude: 37.9 });
const bus = (km: number, speedKph = 60) => ({ ...at(km), speedKph });

describe('progress between two stops', () => {
  it('counts down to the next stop', () => {
    const progress = legProgress(line, at(10), at(50), bus(20));
    expect(progress.remaining).toBeCloseTo(30, 1);
    expect(progress.minutes).toBe(30);
    expect(progress.percent).toBeCloseTo(25, 1);
    expect(progress.passedBy).toBeNull();
  });

  it('plans with a normal speed while the bus stands or crawls', () => {
    expect(legProgress(line, at(10), at(50), bus(23, 0)).minutes).toBe(30);
  });

  it('stays at the stop while the position scatters around it', () => {
    for (const km of [49.6, 50, 50.6]) {
      const progress = legProgress(line, at(10), at(50), bus(km));
      expect(progress.remaining).toBeLessThan(0.5);
      expect(progress.passedBy).toBeNull();
    }
  });

  it('says how far back a stop is that the driver never marked', () => {
    const progress = legProgress(line, at(10), at(50), bus(62));
    expect(progress.remaining).toBe(0);
    expect(progress.percent).toBe(100);
    expect(progress.passedBy).toBeCloseTo(12, 1);
  });
});
