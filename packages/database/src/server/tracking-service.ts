import { createHmac, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { utcDate } from './operations-time.js';
import { requireUuid as uuid } from './validation.js';

const TRACKING_TOKEN_TTL_MS = 5 * 60 * 1000;
const TRACKABLE_TRIP_STATUSES = new Set(['boarding', 'in_transit']);
type Database = ReturnType<typeof serverDatabase>;

export type TrackingPosition = {
  tripId: string;
  busId: string;
  longitude: number;
  latitude: number;
  speedKph: number;
  headingDeg: number;
  recordedAt: string;
  sequence: number;
  source: string;
};

export type ManagedRealtimeTokenRequest = {
  keyName: string;
  ttl: number;
  capability: string;
  clientId: string;
  timestamp: number;
  nonce: string;
  mac: string;
};

export function managedTrackingChannel(tripId: string) {
  return `trip:${uuid(tripId, 'tripId')}:location`;
}

/** Every driver sends positions, so an outage is reported once a minute and not on each one. */
const PUBLISH_FAILURE_REPORT_MS = 60 * 1000;
let publishFailureReportedAt = 0;

function reportPublishFailure(reason: string) {
  if (Date.now() - publishFailureReportedAt < PUBLISH_FAILURE_REPORT_MS) return;
  publishFailureReportedAt = Date.now();
  console.error('Live position was not published:', reason);
}

/** Passengers still get the stored position when this fails, so it never rejects a driver's fix. */
export async function publishManagedTrackingPosition(
  position: TrackingPosition,
  options: { apiKey?: string; fetcher?: typeof fetch } = {},
) {
  const apiKey = options.apiKey ?? process.env.ABLY_API_KEY;
  if (!apiKey) return false;
  const authorization = Buffer.from(apiKey).toString('base64');
  try {
    const response = await (options.fetcher ?? fetch)(
      `https://main.realtime.ably.net/channels/${encodeURIComponent(
        managedTrackingChannel(position.tripId),
      )}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authorization}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'location', data: position }),
        signal: AbortSignal.timeout(2000),
      },
    );
    if (!response.ok) reportPublishFailure(`HTTP ${response.status}`);
    return response.ok;
  } catch (error) {
    reportPublishFailure(error instanceof Error ? error.name : 'unknown error');
    return false;
  }
}

export function createManagedRealtimeTokenRequest(
  apiKey: string,
  input: { userId: string; tripId: string; now?: number; nonce?: string },
): ManagedRealtimeTokenRequest {
  const separator = apiKey.indexOf(':');
  const keyName = apiKey.slice(0, separator);
  const keySecret = apiKey.slice(separator + 1);
  if (separator < 1 || !keySecret) {
    throw new ServerError(500, 'Canlı takip sağlayıcısı yapılandırması geçersiz.');
  }
  const timestamp = input.now ?? Date.now();
  const nonce = input.nonce ?? randomUUID();
  const clientId = `passenger:${uuid(input.userId, 'userId')}`;
  const capability = JSON.stringify({
    [managedTrackingChannel(input.tripId)]: ['subscribe'],
  });
  const signText = `${keyName}\n${TRACKING_TOKEN_TTL_MS}\n${capability}\n${clientId}\n${timestamp}\n${nonce}\n`;
  return {
    keyName,
    ttl: TRACKING_TOKEN_TTL_MS,
    capability,
    clientId,
    timestamp,
    nonce,
    mac: createHmac('sha256', keySecret).update(signText).digest('base64'),
  };
}

/** Tracking belongs to a valid ticket while its trip runs; the code says which of the two ended. */
function trackable<T extends { status: string; trip: { status: string } }>(ticket?: T): T {
  if (!ticket) throw new ServerError(404, 'Bilet bulunamadı.');
  if (ticket.status !== 'active' || ticket.trip.status === 'cancelled') {
    throw new ServerError(409, 'Bilet aktif değil.', 'TICKET_INACTIVE');
  }
  if (ticket.trip.status === 'completed') {
    throw new ServerError(409, 'Sefer tamamlandı.', 'TRIP_FINISHED');
  }
  if (!TRACKABLE_TRIP_STATUSES.has(ticket.trip.status)) {
    throw new ServerError(409, 'Canlı takip bu sefer için aktif değil.', 'TRIP_NOT_STARTED');
  }
  return ticket;
}

export function createTrackingService(database: () => Database = serverDatabase) {
  const ownTicket = (ticketId: string, userId: string) =>
    and(
      eq(schema.tickets.id, uuid(ticketId, 'ticketId')),
      eq(schema.tickets.userId, uuid(userId, 'userId')),
    );

  async function entitledTrip(ticketId: string, userId: string) {
    const ticket = await database().query.tickets.findFirst({
      where: ownTicket(ticketId, userId),
      columns: { status: true, tripId: true },
      with: { trip: { columns: { status: true } } },
    });
    return trackable(ticket);
  }

  async function entitledTicket(ticketId: string, userId: string) {
    const ticket = await database().query.tickets.findFirst({
      where: ownTicket(ticketId, userId),
      with: {
        tripSeat: true,
        order: { with: { alightingLocation: true } },
        trip: {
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
        },
      },
    });
    return trackable(ticket);
  }

  /** `ageSeconds` lets a phone with a wrong clock still tell how fresh the position is. */
  async function latestPosition(
    tripId: string,
  ): Promise<(TrackingPosition & { ageSeconds: number }) | null> {
    const { rows } = await database().execute<{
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
    const latest = rows[0];
    if (!latest) return null;
    const recordedAt = utcDate(latest.recorded_at);
    return {
      tripId: latest.trip_id,
      busId: latest.bus_id,
      longitude: Number(latest.longitude),
      latitude: Number(latest.latitude),
      speedKph: Number(latest.speed_kph),
      headingDeg: Number(latest.heading_deg),
      recordedAt: recordedAt.toISOString(),
      ageSeconds: Math.max(0, Math.round((Date.now() - recordedAt.getTime()) / 1000)),
      sequence: latest.sequence,
      source: latest.source,
    };
  }

  return {
    /** What an open map asks for again and again: the newest stored position, without the route. */
    async getPosition(ticketId: string, userId: string) {
      const ticket = await entitledTrip(ticketId, userId);
      return { status: ticket.trip.status, latestPosition: await latestPosition(ticket.tripId) };
    },

    async getBootstrap(ticketId: string, userId: string) {
      const ticket = await entitledTicket(ticketId, userId);
      const geometryResult = await database().execute<{ geometry: string | null }>(sql`
        SELECT ST_AsGeoJSON(geometry)::text AS geometry
        FROM routes
        WHERE id = ${ticket.trip.routeId}
      `);
      const geometry = geometryResult.rows[0]?.geometry;
      if (!geometry) throw new ServerError(409, 'Takip rota geometrisi bulunamadı.');

      const { departureTime, arrivalTime, route } = ticket.trip;
      const alighting = ticket.order.alightingLocation ?? route.destination;
      const plannedStop =
        alighting.id === route.destinationId
          ? undefined
          : route.stops.find((stop) => stop.locationId === alighting.id);

      return {
        ticketId: ticket.id,
        seatNo: ticket.tripSeat.seatNo,
        alighting: {
          name: alighting.name,
          coordinates: alighting.coordinates,
          plannedTime: (plannedStop
            ? new Date(departureTime.getTime() + plannedStop.estimatedMinutesFromStart * 60_000)
            : arrivalTime
          ).toISOString(),
        },
        trip: {
          id: ticket.trip.id,
          departureTime: departureTime.toISOString(),
          arrivalTime: arrivalTime.toISOString(),
          status: ticket.trip.status,
          bus: {
            plateNumber: ticket.trip.bus.plateNumber,
            model: ticket.trip.bus.model,
          },
          route: {
            origin: { name: route.origin.name },
            destination: { name: route.destination.name },
            stops: route.stops.map((stop) => ({
              id: stop.id,
              stopOrder: stop.stopOrder,
              estimatedMinutesFromStart: stop.estimatedMinutesFromStart,
              location: {
                name: stop.location.name,
                coordinates: stop.location.coordinates,
              },
            })),
          },
        },
        routeGeometry: JSON.parse(geometry) as {
          type: 'LineString';
          coordinates: Array<[number, number]>;
        },
        latestPosition: await latestPosition(ticket.tripId),
        realtime: {
          channel: managedTrackingChannel(ticket.tripId),
          authUrl: `/api/tracking/tickets/${ticket.id}/token`,
        },
      };
    },

    async createRealtimeToken(ticketId: string, userId: string, apiKey = process.env.ABLY_API_KEY) {
      const ticket = await entitledTrip(ticketId, userId);
      if (!apiKey) throw new ServerError(503, 'Canlı takip sağlayıcısı yapılandırılmamış.');
      return createManagedRealtimeTokenRequest(apiKey, { userId, tripId: ticket.tripId });
    },
  };
}

export const trackingService = createTrackingService();

/** Everything a tracking screen starts from; it reaches the browser as JSON. */
export type TrackingBootstrap = Awaited<ReturnType<typeof trackingService.getBootstrap>>;
