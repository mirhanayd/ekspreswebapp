import { describe, expect, it } from 'vitest';
import { headingBetween, nextProgress, pointAtProgress } from './route-progress';

describe('route progress', () => {
  const route: Array<[number, number]> = [
    [41.9419, 37.9274],
    [41.7058, 37.9261],
    [41.1322, 37.8812],
    [40.2189, 37.9144],
  ];

  it('keeps every interpolated point on the seeded LineString', () => {
    expect(pointAtProgress(route, 0)).toEqual(route[0]);
    expect(pointAtProgress(route, 1)).toEqual(route[route.length - 1]);
    const midpoint = pointAtProgress(route, 0.5);
    expect(midpoint[0]).toBeLessThan(route[0][0]);
    expect(midpoint[0]).toBeGreaterThan(route[route.length - 1][0]);
  });

  it('drives to the terminal, waits there and starts over', () => {
    const lap = [0.18];
    let next = nextProgress(0.18, 0.18);
    for (; next !== 0.18; next = nextProgress(next, 0.18)) lap.push(next);
    expect(lap).toEqual([...lap].sort((x, y) => x - y));

    // A step takes two seconds and an open map asks every fifteen, so it needs at least eight steps
    // to see the bus between the alerts (5 km and 1 km of about 150) and standing at the terminal.
    const steps = (from: number, to: number) =>
      lap.filter((progress) => progress >= from && progress < to).length;
    expect(steps(0.967, 0.993)).toBeGreaterThan(8);
    expect(steps(1, Infinity)).toBeGreaterThan(8);
  });

  it('produces a normalized heading', () => {
    const heading = headingBetween(route[0], route[1]);
    expect(heading).toBeGreaterThanOrEqual(0);
    expect(heading).toBeLessThan(360);
  });
});
