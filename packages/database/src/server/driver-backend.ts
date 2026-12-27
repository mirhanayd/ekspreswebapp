import { authService } from './auth-service.js';
import { and, desc, eq, exists, gte, inArray, ne, or, sql } from 'drizzle-orm';
import { serverDatabase as db } from './database.js';
import * as schema from '../schema/index.js';
import { alightingNotifier } from './alighting-notifications.js';
import { buildStopManifest } from './driver-stops.js';
import { ServerError } from './errors.js';
import { utcDate } from './operations-time.js';
import { publishManagedTrackingPosition } from './tracking-service.js';
import { lockTrip } from './trip-sales.js';
import { requireUuid } from './validation.js';

/** Used by every driver route: an open session of an active driver whose password is their own. */
export async function requireDriver(token: string | undefined) {
  const user = await authService.session(token);
  if (user.role !== 'driver') {
    throw new ServerError(403, 'Bu hesap sürücü uygulamasına yetkili değil.');
  }
  if (user.mustChangePassword) {
    throw new ServerError(
      403,
      'Devam etmek için geçici şifreni değiştir.',
      'PASSWORD_CHANGE_REQUIRED',
    );
  }
  return user;
}

/** The order a trip runs in. A driver moves one step forward; only an admin can correct a step. */
export const DRIVER_TRIP_STEPS = ['scheduled', 'boarding', 'in_transit', 'completed'] as const;
export type DriverTripStatus = (typeof DRIVER_TRIP_STEPS)[number];
export const BOARDING_STATUSES = ['pending', 'boarded', 'alighted', 'no_show'] as const;
export type BoardingStatus = (typeof BOARDING_STATUSES)[number];

const CLOSED_TRIP_STATUSES = ['completed', 'cancelled'];
/** Finished trips stay in the driver's list this long. */
const RECENT_TRIP_MS = 2 * 24 * 60 * 60 * 1000;

const withRoute = {
  bus: true,
  route: {
    with: {
      origin: true,
      destination: true,
      stops: {
        with: { location: true },
        orderBy: schema.routeStops.stopOrder,
      },
    },
  },
} as const;

async function getTripDetails(tripId: string) {
  const trip = await db().query.trips.findFirst({
    where: eq(schema.trips.id, tripId),
    with: withRoute,
  });

  if (!trip) throw new ServerError(404, 'Sefer bulunamadı.');
  return trip;
}

async function assertAssignment(driverId: string, tripId: string) {
  requireUuid(tripId, 'Sefer kimliği');
  const [row] = await db()
    .select({
      role: schema.users.role,
      isActive: schema.users.isActive,
      busId: schema.trips.busId,
      status: schema.trips.status,
    })
    .from(schema.users)
    .leftJoin(
      schema.tripDrivers,
      and(eq(schema.tripDrivers.driverId, schema.users.id), eq(schema.tripDrivers.tripId, tripId)),
    )
    .leftJoin(schema.trips, eq(schema.trips.id, schema.tripDrivers.tripId))
    .where(eq(schema.users.id, driverId))
    .limit(1);

  if (!row?.isActive || row.role !== 'driver') {
    throw new ServerError(403, 'Sürücü hesabı etkin değil.');
  }
  if (!row.busId || !row.status) {
    throw new ServerError(403, 'Bu sefer bu sürücüye atanmış değil.');
  }
  return { busId: row.busId, status: row.status };
}

/**
 * Everyone travelling on the trip, with only what the driver needs at the door. The phone number
 * is for reaching a passenger who has not turned up, so a closed trip no longer shows it.
 */
async function getManifest(tripId: string, tripStatus: string) {
  const rows = await db()
    .select({
      ticketId: schema.tickets.id,
      ticketNo: schema.tickets.ticketNo,
      seatNo: schema.tripSeats.seatNo,
      firstName: schema.orders.passengerFirstName,
      lastName: schema.orders.passengerLastName,
      phone: schema.orders.passengerPhone,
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

  const closed = CLOSED_TRIP_STATUSES.includes(tripStatus);
  return rows
    .map((row) => ({
      ...row,
      phone: closed ? null : row.phone,
      boardingStatus: row.boardingStatus || 'pending',
    }))
    .sort((a, b) => a.seatNo.localeCompare(b.seatNo, 'tr', { numeric: true }));
}

/** Trips that are running or still ahead, plus the ones that ended recently; soonest first. */
export async function listDriverTrips(driverId: string) {
  const trips = await db().query.trips.findMany({
    where: and(
      exists(
        db()
          .select({ one: sql`1` })
          .from(schema.tripDrivers)
          .where(
            and(
              eq(schema.tripDrivers.tripId, schema.trips.id),
              eq(schema.tripDrivers.driverId, driverId),
            ),
          ),
      ),
      or(
        inArray(schema.trips.status, ['boarding', 'in_transit']),
        gte(schema.trips.arrivalTime, new Date(Date.now() - RECENT_TRIP_MS)),
      ),
    ),
    with: withRoute,
    orderBy: [schema.trips.departureTime, schema.trips.id],
  });
  if (!trips.length) return [];

  const summaries = await db()
    .select({
      tripId: schema.tickets.tripId,
      total: sql<number>`count(*)::int`,
      // A passenger who has already alighted did board this trip.
      boarded: sql<number>`(count(*) FILTER (WHERE ${schema.passengerBoarding.status} IN ('boarded', 'alighted')))::int`,
      noShow: sql<number>`(count(*) FILTER (WHERE ${schema.passengerBoarding.status} = 'no_show'))::int`,
    })
    .from(schema.tickets)
    .leftJoin(schema.passengerBoarding, eq(schema.passengerBoarding.ticketId, schema.tickets.id))
    .where(
      and(
        inArray(
          schema.tickets.tripId,
          trips.map((trip) => trip.id),
        ),
        inArray(schema.tickets.status, ['active', 'used']),
      ),
    )
    .groupBy(schema.tickets.tripId);
  const byTrip = new Map(summaries.map(({ tripId, ...summary }) => [tripId, summary]));

  return trips.map((trip) => ({
    ...trip,
    passengerSummary: byTrip.get(trip.id) ?? { total: 0, boarded: 0, noShow: 0 },
  }));
}

export async function getDriverTrip(driverId: string, tripId: string) {
  const { status } = await assertAssignment(driverId, tripId);
  const [trip, manifest, geometryResult, latestResult] = await Promise.all([
    getTripDetails(tripId),
    getManifest(tripId, status),
    db().execute<{ geometry: string | null }>(sql`
      SELECT ST_AsGeoJSON(r.geometry)::text AS geometry
      FROM trips t JOIN routes r ON r.id = t.route_id
      WHERE t.id = ${tripId}
    `),
    db().execute<{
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
    `),
  ]);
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
    },
    latestPosition,
    manifest,
  };
}

export async function getDriverStop(driverId: string, tripId: string, locationId: string) {
  requireUuid(locationId, 'Durak kimliği');
  const { status } = await assertAssignment(driverId, tripId);
  const [trip, manifest] = await Promise.all([getTripDetails(tripId), getManifest(tripId, status)]);
  return buildStopManifest(trip, manifest, locationId);
}

export async function updateDriverTripStatus(
  driverId: string,
  tripId: string,
  status: DriverTripStatus,
) {
  await assertAssignment(driverId, tripId);
  return db().transaction(async (tx) => {
    const [trip] = await tx
      .select()
      .from(schema.trips)
      .where(eq(schema.trips.id, tripId))
      .for('update');
    if (!trip) throw new ServerError(404, 'Sefer bulunamadı.');
    // The phone repeats a request when the answer got lost on the road.
    if (trip.status === status) return trip;
    if (trip.status === 'cancelled') {
      throw new ServerError(409, 'İptal edilen seferin durumu değiştirilemez.');
    }
    const step = DRIVER_TRIP_STEPS.indexOf(trip.status as DriverTripStatus);
    if (DRIVER_TRIP_STEPS.indexOf(status) !== step + 1) {
      throw new ServerError(
        409,
        trip.status === 'completed'
          ? 'Tamamlanan sefer yeniden açılamaz. Düzeltme için operasyona ulaş.'
          : 'Sefer adımları sırayla ilerler. Düzeltme için operasyona ulaş.',
      );
    }
    const [updated] = await tx
      .update(schema.trips)
      .set({ status })
      .where(eq(schema.trips.id, tripId))
      .returning();
    return updated!;
  });
}

export async function updateDriverPassengerStatus(
  driverId: string,
  tripId: string,
  ticketId: string,
  status: BoardingStatus,
) {
  requireUuid(ticketId, 'Bilet kimliği');
  await assertAssignment(driverId, tripId);
  return db().transaction(async (tx) => {
    const trip = await lockTrip(tx, tripId);
    if (CLOSED_TRIP_STATUSES.includes(trip.status)) {
      throw new ServerError(409, 'Sefer kapandığı için yolcu durumu değiştirilemez.');
    }
    const ticket = await tx.query.tickets.findFirst({
      where: and(
        eq(schema.tickets.id, ticketId),
        eq(schema.tickets.tripId, tripId),
        ne(schema.tickets.status, 'cancelled'),
      ),
    });
    if (!ticket) throw new ServerError(404, 'Yolcu bileti bulunamadı.');

    // The first boarding time stands: a second tap or an undone alighting must not move it.
    const now = new Date();
    const { boardedAt } = schema.passengerBoarding;
    const boardingTime = {
      boarded: sql`coalesce(${boardedAt}, ${now})`,
      alighted: sql`${boardedAt}`,
      pending: null,
      no_show: null,
    }[status];
    const [boarding] = await tx
      .insert(schema.passengerBoarding)
      .values({
        ticketId,
        status,
        updatedBy: driverId,
        boardedAt: status === 'boarded' ? now : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.passengerBoarding.ticketId,
        set: { status, updatedBy: driverId, boardedAt: boardingTime, updatedAt: now },
      })
      .returning();
    return boarding!;
  });
}

const MINUTE_MS = 60 * 1000;
/** Phone clocks drift a little; a fix further ahead than this is a wrong clock. */
const MAX_FIX_AHEAD_MS = 2 * MINUTE_MS;
/** A fix that waited longer than a working day says nothing about the current trip. */
const MAX_FIX_AGE_MS = 12 * 60 * MINUTE_MS;
/** Older fixes, sent after the signal came back, fill in the history but are not "live". */
const MAX_LIVE_FIX_AGE_MS = 2 * MINUTE_MS;

export function validateDriverLocation(input: unknown, now = new Date()) {
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const between = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && value >= min && value <= max;
  const { longitude, latitude } = body;
  const speedKph = body.speedKph ?? 0;
  const headingDeg = body.headingDeg ?? 0;
  const recordedAt = body.recordedAt === undefined ? now : new Date(String(body.recordedAt));
  if (
    !between(longitude, -180, 180) ||
    !between(latitude, -90, 90) ||
    !between(speedKph, 0, 180) ||
    !between(headingDeg, 0, 360) ||
    Number.isNaN(recordedAt.getTime())
  ) {
    throw new ServerError(400, 'Konum verisi geçersiz.');
  }
  const age = now.getTime() - recordedAt.getTime();
  if (age < -MAX_FIX_AHEAD_MS || age > MAX_FIX_AGE_MS) {
    throw new ServerError(
      400,
      'Konumun saati geçersiz. Telefonun tarih ve saat ayarını kontrol et.',
    );
  }
  return { longitude, latitude, speedKph, headingDeg, recordedAt };
}

export async function recordDriverLocation(driverId: string, tripId: string, input: unknown) {
  const now = new Date();
  const { recordedAt, ...fix } = validateDriverLocation(input, now);
  const assignment = await assertAssignment(driverId, tripId);
  if (CLOSED_TRIP_STATUSES.includes(assignment.status)) {
    throw new ServerError(409, 'Sefer kapandığı için konum paylaşımı durduruldu.');
  }

  const position = {
    tripId,
    busId: assignment.busId,
    ...fix,
    recordedAt: recordedAt.toISOString(),
    sequence: Math.floor(recordedAt.getTime() / 1000),
    source: 'MOBILE_APP' as const,
  };

  const [latest] = await db()
    .select({ recordedAt: schema.trackingPositions.recordedAt })
    .from(schema.trackingPositions)
    .where(eq(schema.trackingPositions.tripId, tripId))
    .orderBy(desc(schema.trackingPositions.recordedAt))
    .limit(1);
  const sinceLatest = latest ? recordedAt.getTime() - latest.recordedAt.getTime() : Infinity;

  const historyIntervalMs = Number(process.env.TRACKING_HISTORY_INTERVAL_SECONDS || 30) * 1000;
  if (Math.abs(sinceLatest) >= historyIntervalMs) {
    await db()
      .insert(schema.trackingPositions)
      .values({
        tripId,
        busId: position.busId,
        position: { type: 'Point', coordinates: [fix.longitude, fix.latitude] },
        speedKph: fix.speedKph,
        headingDeg: fix.headingDeg,
        recordedAt,
        sequence: position.sequence,
        source: position.source,
      })
      .onConflictDoNothing();
  }

  // Passengers must never see the bus jump back to where it was before the signal dropped.
  const live = sinceLatest > 0 && now.getTime() - recordedAt.getTime() <= MAX_LIVE_FIX_AGE_MS;
  if (live) {
    await publishManagedTrackingPosition(position);
    // Alerts are best effort: a failure here must never reject the driver's GPS fix.
    await alightingNotifier
      .evaluate({
        tripId,
        longitude: fix.longitude,
        latitude: fix.latitude,
        speedKph: fix.speedKph,
      })
      .catch(() => {
        console.error('Alighting notification evaluation failed');
      });
  }
  return { ...position, live };
}
