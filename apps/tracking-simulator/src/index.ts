import { sql } from 'drizzle-orm';
import Redis from 'ioredis';
import * as dotenv from 'dotenv';
import path from 'path';
import { createServer } from 'node:http';
import { assertLocalDatabase, createDatabaseClient, recordDriverLocation } from '@ekspres/database';
import { Coordinate, headingBetween, nextProgress, pointAtProgress } from './route-progress.js';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const TICK_RATE_MS = 2000;
const START_PROGRESS = Number(process.env.SIMULATOR_START_PERCENT || 18) / 100;
const configuredTrackingTtl = Number(process.env.TRACKING_LATEST_TTL_SECONDS || 120);
const TRACKING_LATEST_TTL_SECONDS =
  Number.isInteger(configuredTrackingTtl) && configuredTrackingTtl >= 30
    ? configuredTrackingTtl
    : 120;

type ActiveTripRow = {
  tripId: string;
  driverId: string | null;
  geometry: string;
};

type ActiveTripState = {
  driverId: string | null;
  coordinates: Coordinate[];
  progress: number;
};

/**
 * Plays the driver's phone on every trip that is under way: positions take the same way in as the
 * real ones, so the passenger's map, the fleet screen and the alighting alerts all follow.
 */
async function main() {
  console.log('Tracking simulator starting...');
  assertLocalDatabase(process.env.DATABASE_URL, 'the tracking simulator');
  // Without a managed realtime key the apps only see stored positions, so every one is stored.
  process.env.TRACKING_HISTORY_INTERVAL_SECONDS = '1';
  const { db } = createDatabaseClient();
  // Only the legacy API listens here; the simulation goes on without Redis.
  const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: 0,
  });
  redis.on('error', () => undefined);
  const activeTrips = new Map<string, ActiveTripState>();

  async function syncActiveTrips() {
    const { rows } = await db.execute<ActiveTripRow>(sql`
      SELECT
        t.id AS "tripId",
        d.driver_id AS "driverId",
        ST_AsGeoJSON(r.geometry)::text AS geometry
      FROM trips t
      INNER JOIN routes r ON r.id = t.route_id
      LEFT JOIN trip_drivers d ON d.trip_id = t.id
      WHERE t.status = 'in_transit' AND r.geometry IS NOT NULL
    `);
    const currentIds = new Set(rows.map((trip) => trip.tripId));
    for (const tripId of activeTrips.keys()) {
      if (!currentIds.has(tripId)) activeTrips.delete(tripId);
    }
    for (const { tripId, driverId, geometry } of rows) {
      const known = activeTrips.get(tripId);
      if (known) {
        known.driverId = driverId;
        continue;
      }
      const geoJson = JSON.parse(geometry) as { type: string; coordinates: Coordinate[] };
      if (geoJson.type !== 'LineString' || geoJson.coordinates.length < 2) continue;
      activeTrips.set(tripId, {
        driverId,
        coordinates: geoJson.coordinates,
        progress: START_PROGRESS,
      });
      console.log(
        driverId
          ? `Simulating in-transit trip ${tripId} on its PostGIS route.`
          : `Trip ${tripId} has no driver, so nobody reports its position. Assign one first.`,
      );
    }
  }

  async function move(tripId: string, state: ActiveTripState) {
    if (!state.driverId) return;
    const [longitude, latitude] = pointAtProgress(state.coordinates, state.progress);
    const lookAhead = pointAtProgress(state.coordinates, state.progress + 0.005);
    const arrived = state.progress >= 1;
    const { live, ...position } = await recordDriverLocation(state.driverId, tripId, {
      longitude,
      latitude,
      speedKph: arrived ? 0 : 72,
      headingDeg: arrived ? 0 : headingBetween([longitude, latitude], lookAhead),
      recordedAt: new Date().toISOString(),
    });
    if (!live) console.log(`Trip ${tripId} already has a newer position; waiting for it to pass.`);
    const message = JSON.stringify({ ...position, source: 'SIMULATOR' });
    void redis
      .multi()
      .set(`tracking:latest:${tripId}`, message, 'EX', TRACKING_LATEST_TTL_SECONDS)
      .publish('trip_locations', message)
      .exec()
      .catch(() => undefined);
    state.progress = nextProgress(state.progress, START_PROGRESS);
  }

  await syncActiveTrips();
  if (!activeTrips.size) console.log('No trip is under way. Run "pnpm demo:reset" for one.');
  const healthPort = Number(process.env.SIMULATOR_HEALTH_PORT || 0);
  const healthServer = healthPort
    ? createServer((request, response) => {
        if (request.url !== '/status') {
          response.writeHead(404).end();
          return;
        }
        response
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ status: 'ok', activeTrips: activeTrips.size }));
      }).listen(healthPort, '127.0.0.1')
    : null;
  // A trip can end or change drivers between two looks; the next one sorts it out.
  const report = (error: Error) => console.error('Position not stored:', error.message);
  let ticking = false;
  const interval = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    await syncActiveTrips().catch(report);
    for (const [tripId, state] of activeTrips) await move(tripId, state).catch(report);
    ticking = false;
  }, TICK_RATE_MS);

  function shutdown() {
    clearInterval(interval);
    healthServer?.close();
    redis.disconnect();
    process.exit(0);
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error: Error) => {
  console.error('Tracking simulator failed:', error.message);
  process.exit(1);
});
