export type Point = { longitude: number; latitude: number };
/** A line of `[longitude, latitude]` pairs, as GeoJSON stores it. */
export type Coordinates = Array<[number, number]>;

/** The same radius and projection as the server, which decides when the 5 km alert is due. */
const EARTH_RADIUS_KM = 6371.0088;
const toRadians = (value: number) => (value * Math.PI) / 180;

/** Equirectangular approximation — accurate enough at intercity scale. */
export function distanceKm(a: Point, b: Point): number {
  const meanLatitude = toRadians((a.latitude + b.latitude) / 2);
  const x = toRadians(b.longitude - a.longitude) * Math.cos(meanLatitude);
  const y = toRadians(b.latitude - a.latitude);
  return Math.sqrt(x * x + y * y) * EARTH_RADIUS_KM;
}

export type RouteMetrics = {
  /** Cumulative distance in km at each vertex. */
  cumulative: number[];
  totalKm: number;
};

export function measureRoute(coordinates: Coordinates): RouteMetrics {
  const cumulative = [0];
  for (let index = 1; index < coordinates.length; index += 1) {
    const previous = coordinates[index - 1];
    const current = coordinates[index];
    cumulative.push(
      cumulative[index - 1] +
        distanceKm(
          { longitude: previous[0], latitude: previous[1] },
          { longitude: current[0], latitude: current[1] },
        ),
    );
  }
  return { cumulative, totalKm: cumulative[cumulative.length - 1] || 0 };
}

export type Projection = {
  /** Index of the vertex that starts the closest segment. */
  index: number;
  /** Distance travelled along the route in km. */
  travelledKm: number;
};

/** Projects a point onto the line and tells how far along the route it is. */
export function projectOnRoute(
  coordinates: Coordinates,
  metrics: RouteMetrics,
  point: Point,
): Projection | null {
  if (coordinates.length < 2) return null;

  let best: Projection | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const start = { longitude: coordinates[index][0], latitude: coordinates[index][1] };
    const end = { longitude: coordinates[index + 1][0], latitude: coordinates[index + 1][1] };

    // A degree of longitude is shorter than one of latitude this far north.
    const shrink = Math.cos(toRadians((start.latitude + end.latitude) / 2));
    const segmentX = (end.longitude - start.longitude) * shrink;
    const segmentY = end.latitude - start.latitude;
    const lengthSquared = segmentX * segmentX + segmentY * segmentY;
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.longitude - start.longitude) * shrink * segmentX +
                (point.latitude - start.latitude) * segmentY) /
                lengthSquared,
            ),
          );

    const closest = {
      longitude: start.longitude + t * (end.longitude - start.longitude),
      latitude: start.latitude + t * segmentY,
    };
    const gap = distanceKm(point, closest);
    if (gap < bestDistance) {
      bestDistance = gap;
      best = { index, travelledKm: metrics.cumulative[index] + distanceKm(start, closest) };
    }
  }

  return best;
}

/** The point `km` along the route from its start (clamped to the line). */
export function pointAtRouteKm(coordinates: Coordinates, metrics: RouteMetrics, km: number): Point {
  const target = Math.min(Math.max(km, 0), metrics.totalKm);
  for (let index = 1; index < coordinates.length; index += 1) {
    if (metrics.cumulative[index] < target) continue;
    const span = metrics.cumulative[index] - metrics.cumulative[index - 1];
    const t = span ? (target - metrics.cumulative[index - 1]) / span : 0;
    const [x1, y1] = coordinates[index - 1];
    const [x2, y2] = coordinates[index];
    return { longitude: x1 + (x2 - x1) * t, latitude: y1 + (y2 - y1) * t };
  }
  const [longitude, latitude] = coordinates[coordinates.length - 1];
  return { longitude, latitude };
}

/** Closer than this the speed the bus is driving at tells more than the timetable. */
const NEAR_KM = 15;
/** Below it the bus is in town, at a stop or in traffic; the server's alert text agrees. */
const DRIVING_KPH = 25;
const TOP_KPH = 100;

/** Average speed the timetable asks for, within what a coach really drives. */
export function timetableSpeed(totalKm: number, minutes: number) {
  const speed = minutes > 0 ? (totalKm / minutes) * 60 : 0;
  return Math.min(TOP_KPH, Math.max(DRIVING_KPH, speed));
}

/** Whole minutes to cover `km`. */
export function minutesLeft(km: number, speedKph: number, timetableKph: number) {
  const driving = km <= NEAR_KM && speedKph >= DRIVING_KPH;
  const speed = driving ? Math.min(speedKph, TOP_KPH) : timetableKph;
  return Math.max(1, Math.round((km / speed) * 60));
}
