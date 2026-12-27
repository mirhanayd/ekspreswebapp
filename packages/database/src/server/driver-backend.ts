import { authService } from './auth-service.js';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { serverDatabase as db } from './database.js';
import * as schema from '../schema/index.js';
import { alightingNotifier } from './alighting-notifications.js';
import { buildStopManifest } from './driver-stops.js';
import { utcDate } from './operations-time.js';
import { publishManagedTrackingPosition } from './tracking-service.js';

export { ServerError as DriverBackendError } from './errors.js';
import { ServerError as DriverBackendError } from './errors.js';

export type DriverPrincipal = {
  id: string;
  email: string;
  role: string;
  sessionVersion: number;
};

export async function authenticateDriver(
  email: string,
  password: string,
): Promise<DriverPrincipal> {
  return authService.login({ email: email.trim().toLowerCase(), password }, 'driver');
}

async function getTripDetails(tripId: string) {
  const trip = await db().query.trips.findFirst({
    where: eq(schema.trips.id, tripId),
    with: {
      bus: true,
      route: {
        with: {
          origin: true,
          destination: true,
          stops: {
            with: { location: true },
            orderBy: (stops, { asc }) => [asc(stops.stopOrder)],
          },
        },
      },
    },
  });

  if (!trip) throw new DriverBackendError(404, 'Sefer bulunamadı.');
  return trip;
}

async function assertAssignment(driverId: string, tripId: string) {
  const [driver] = await db()
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      and(
        eq(schema.users.id, driverId),
        eq(schema.users.role, 'driver'),
        eq(schema.users.isActive, true),
      ),
    )
    .limit(1);
  if (!driver) throw new DriverBackendError(403, 'Sürücü hesabı etkin değil.');
  const [assignment] = await db()
    .select({
      tripId: schema.tripDrivers.tripId,
      busId: schema.trips.busId,
      status: schema.trips.status,
    })
    .from(schema.tripDrivers)
    .innerJoin(schema.trips, eq(schema.tripDrivers.tripId, schema.trips.id))
    .where(and(eq(schema.tripDrivers.driverId, driverId), eq(schema.tripDrivers.tripId, tripId)))
    .limit(1);

  if (!assignment) {
    throw new DriverBackendError(403, 'Bu sefer bu sürücüye atanmış değil.');
  }

  return assignment;
}

async function getManifest(tripId: string) {
  const rows = await db()
    .select({
      ticketId: schema.tickets.id,
      ticketNo: schema.tickets.ticketNo,
      seatNo: schema.tripSeats.seatNo,
      firstName: schema.orders.passengerFirstName,
      lastName: schema.orders.passengerLastName,
      phone: schema.orders.passengerPhone,
      email: schema.orders.passengerEmail,
      boardingLocationId: schema.orders.boardingLocationId,
      alightingLocationId: schema.orders.alightingLocationId,
      boardingStatus: schema.passengerBoarding.status,
    })
    .from(schema.tickets)
    .innerJoin(schema.orders, eq(schema.tickets.orderId, schema.orders.id))
    .innerJoin(schema.tripSeats, eq(schema.tickets.tripSeatId, schema.tripSeats.id))
    .leftJoin(schema.passengerBoarding, eq(schema.passengerBoarding.ticketId, schema.tickets.id))
    .where(
      and(eq(schema.tickets.tripId, tripId), inArray(schema.tickets.status, ['active', 'used'])),
    );

  return rows
    .map((row) => ({ ...row, boardingStatus: row.boardingStatus || 'pending' }))
    .sort((a, b) => a.seatNo.localeCompare(b.seatNo, 'tr', { numeric: true }));
}

export async function listDriverTrips(driverId: string) {
  const assignments = await db()
    .select({ tripId: schema.tripDrivers.tripId })
    .from(schema.tripDrivers)
    .where(eq(schema.tripDrivers.driverId, driverId));

  const trips = await Promise.all(
    assignments.map(async ({ tripId }) => {
      const trip = await getTripDetails(tripId);
      const manifest = await getManifest(tripId);
      return {
        ...trip,
        passengerSummary: {
          total: manifest.length,
          // A passenger who has already alighted did board this trip.
          boarded: manifest.filter((passenger) =>
            ['boarded', 'alighted'].includes(passenger.boardingStatus),
          ).length,
          noShow: manifest.filter((passenger) => passenger.boardingStatus === 'no_show').length,
        },
      };
    }),
  );

  // Stable chronological order lets the driver UI pick the active/next trip deterministically.
  return trips.sort(
    (a, b) => new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime(),
  );
}

export async function getDriverTrip(driverId: string, tripId: string) {
  await assertAssignment(driverId, tripId);
  const trip = await getTripDetails(tripId);
  const manifest = await getManifest(tripId);
  const stops = trip.route.stops.map((stop) => ({
    ...stop,
    passengers: manifest.filter(
      (passenger) => (passenger.boardingLocationId || trip.route.originId) === stop.locationId,
    ),
  }));

  const geometryResult = await db().execute<{ geometry: string | null }>(sql`
    SELECT ST_AsGeoJSON(geometry)::text AS geometry
    FROM routes
    WHERE id = ${trip.route.id}
  `);
  const latestResult = await db().execute<{
    trip_id: string;
    bus_id: string;
    longitude: number;
    latitude: number;
    speed_kph: number;
    heading_deg: number;
    recorded_at: string;
    sequence: number;
    source: string;
  }>(sql`
    SELECT trip_id, bus_id,
           ST_X(position)::float8 AS longitude,
           ST_Y(position)::float8 AS latitude,
           speed_kph, heading_deg, recorded_at, sequence, source
    FROM tracking_positions
    WHERE trip_id = ${tripId}
    ORDER BY recorded_at DESC
    LIMIT 1
  `);
  const latest = latestResult.rows[0];
  const latestPosition = latest
    ? {
        tripId: latest.trip_id,
        busId: latest.bus_id,
        longitude: Number(latest.longitude),
        latitude: Number(latest.latitude),
        speedKph: Number(latest.speed_kph),
        headingDeg: Number(latest.heading_deg),
        recordedAt: utcDate(latest.recorded_at).toISOString(),
        sequence: Number(latest.sequence),
        source: latest.source,
      }
    : null;

  return {
    ...trip,
    route: {
      ...trip.route,
      geometry: geometryResult.rows[0]?.geometry
        ? JSON.parse(geometryResult.rows[0].geometry)
        : null,
      stops,
    },
    latestPosition,
    manifest,
  };
}

export async function getDriverStop(driverId: string, tripId: string, locationId: string) {
  await assertAssignment(driverId, tripId);
  const [trip, manifest] = await Promise.all([getTripDetails(tripId), getManifest(tripId)]);
  return buildStopManifest(trip, manifest, locationId);
}

export async function updateDriverTripStatus(
  driverId: string,
  tripId: string,
  status: 'scheduled' | 'boarding' | 'in_transit' | 'completed',
) {
  const assignment = await assertAssignment(driverId, tripId);
  if (assignment.status === 'cancelled') {
    throw new DriverBackendError(409, 'İptal edilen seferin durumu değiştirilemez.');
  }
  const [trip] = await db()
    .update(schema.trips)
    .set({ status })
    .where(eq(schema.trips.id, tripId))
    .returning();

  if (!trip) throw new DriverBackendError(404, 'Sefer bulunamadı.');
  return trip;
}

export async function updateDriverPassengerStatus(
  driverId: string,
  tripId: string,
  ticketId: string,
  status: 'pending' | 'boarded' | 'alighted' | 'no_show',
) {
  await assertAssignment(driverId, tripId);
  const ticket = await db().query.tickets.findFirst({
    where: and(
      eq(schema.tickets.id, ticketId),
      eq(schema.tickets.tripId, tripId),
      ne(schema.tickets.status, 'cancelled'),
    ),
  });

  if (!ticket) throw new DriverBackendError(404, 'Yolcu bileti bulunamadı.');

  // Alighting leaves the recorded boarding time alone; every other state sets or clears it.
  const boardedAt = status === 'boarded' ? new Date() : null;
  const [boarding] = await db()
    .insert(schema.passengerBoarding)
    .values({
      ticketId,
      status,
      updatedBy: driverId,
      boardedAt,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.passengerBoarding.ticketId,
      set: {
        status,
        updatedBy: driverId,
        ...(status === 'alighted' ? {} : { boardedAt }),
        updatedAt: new Date(),
      },
    })
    .returning();

  return boarding;
}

type DriverLocationInput = {
  longitude: number;
  latitude: number;
  speedKph: number;
  headingDeg: number;
  recordedAt?: string;
};

export async function recordDriverLocation(
  driverId: string,
  tripId: string,
  input: DriverLocationInput,
) {
  const assignment = await assertAssignment(driverId, tripId);
  if (assignment.status === 'completed' || assignment.status === 'cancelled') {
    throw new DriverBackendError(409, 'Sefer kapandığı için konum paylaşımı durduruldu.');
  }
  const recordedAt = input.recordedAt ? new Date(input.recordedAt) : new Date();
  const sequence = Math.floor(recordedAt.getTime() / 1000);

  const position = {
    tripId,
    busId: assignment.busId,
    longitude: input.longitude,
    latitude: input.latitude,
    speedKph: input.speedKph,
    headingDeg: input.headingDeg,
    recordedAt: recordedAt.toISOString(),
    sequence,
    source: 'MOBILE_APP' as const,
  };

  const [latest] = await db()
    .select({ recordedAt: schema.trackingPositions.recordedAt })
    .from(schema.trackingPositions)
    .where(eq(schema.trackingPositions.tripId, tripId))
    .orderBy(desc(schema.trackingPositions.recordedAt))
    .limit(1);

  const historyIntervalSeconds = Number(process.env.TRACKING_HISTORY_INTERVAL_SECONDS || 30);
  const shouldPersist =
    !latest ||
    recordedAt.getTime() - new Date(latest.recordedAt).getTime() >= historyIntervalSeconds * 1000;

  if (shouldPersist) {
    await db()
      .insert(schema.trackingPositions)
      .values({
        tripId,
        busId: assignment.busId,
        position: {
          type: 'Point',
          coordinates: [input.longitude, input.latitude],
        },
        speedKph: input.speedKph,
        headingDeg: input.headingDeg,
        recordedAt,
        sequence,
        source: position.source,
      })
      .onConflictDoNothing();
  }

  await publishManagedTrackingPosition(position);
  // Alerts are best effort: a failure here must never reject the driver's GPS fix.
  await alightingNotifier
    .evaluate({
      tripId,
      longitude: input.longitude,
      latitude: input.latitude,
      speedKph: input.speedKph,
    })
    .catch(() => {
      console.error('Alighting notification evaluation failed');
    });
  return position;
}
