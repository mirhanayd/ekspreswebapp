import { and, eq, gt, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { operationsDayRange, shiftOperationsDay } from './operations-time.js';
import { liveHold, SELLABLE_TRIP_STATUSES } from './trip-sales.js';
import { requireUuid } from './validation.js';

type Database = ReturnType<typeof serverDatabase>;
type JsonValue<T> = T extends Date
  ? string
  : T extends Array<infer Item>
    ? Array<JsonValue<Item>>
    : T extends object
      ? { [Key in keyof T]: JsonValue<T[Key]> }
      : T;

export type TripSearch = {
  date?: string;
  /** How many days to read from `date` on; one when left out. */
  days?: number;
  originId?: string;
  destinationId?: string;
};

/** A line the company runs, with the names a passenger reads. */
export type RouteOption = {
  id: string;
  originId: string;
  origin: string;
  destinationId: string;
  destination: string;
  /** Stops between the two ends, in driving order. */
  via: string[];
};

const MAX_SEARCH_DAYS = 31;

/** Keep direct server consumers identical to the JSON HTTP contract. */
function jsonValue<T>(value: T): JsonValue<T> {
  return JSON.parse(JSON.stringify(value)) as JsonValue<T>;
}

function optionalUuid(value: string | undefined, field: string) {
  return value ? requireUuid(value, field) : undefined;
}

/** The bounds of Turkish calendar days, because those are the days a passenger picks. */
function dateRange(value: string | undefined, days = 1) {
  if (!Number.isInteger(days) || days < 1 || days > MAX_SEARCH_DAYS) {
    throw new ServerError(400, `days 1 ile ${MAX_SEARCH_DAYS} arasında olmalıdır.`);
  }
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ServerError(400, 'date YYYY-MM-DD biçiminde olmalıdır.');
  }
  const first = operationsDayRange(value);
  const last = first && operationsDayRange(shiftOperationsDay(value, days - 1));
  if (!first || !last) throw new ServerError(400, 'date geçerli bir tarih olmalıdır.');
  return { start: first.start, end: last.end };
}

export function validateTripSearch(input: TripSearch): TripSearch {
  const range = dateRange(input.date, input.days);
  return {
    date: range ? input.date : undefined,
    days: input.days,
    originId: optionalUuid(input.originId, 'originId'),
    destinationId: optionalUuid(input.destinationId, 'destinationId'),
  };
}

export function createTransportService(database: () => Database = serverDatabase) {
  return {
    async getLocations() {
      const rows = await database().query.locations.findMany({
        orderBy: (locations, { asc }) => [asc(locations.name)],
      });
      return jsonValue(rows);
    },

    async getRoutes() {
      const rows = await database().query.routes.findMany({
        orderBy: (routes, { asc }) => [asc(routes.name)],
      });
      return jsonValue(rows);
    },

    async getRouteOptions(): Promise<RouteOption[]> {
      const place = { columns: { name: true } } as const;
      const rows = await database().query.routes.findMany({
        columns: { id: true, originId: true, destinationId: true },
        with: {
          origin: place,
          destination: place,
          stops: {
            columns: { locationId: true },
            with: { location: place },
            orderBy: (stops, { asc }) => [asc(stops.stopOrder)],
          },
        },
        orderBy: (routes, { asc }) => [asc(routes.name)],
      });
      return rows.map(({ origin, destination, stops, ...route }) => ({
        ...route,
        origin: origin.name,
        destination: destination.name,
        via: stops
          .filter((stop) => ![route.originId, route.destinationId].includes(stop.locationId))
          .map((stop) => stop.location.name),
      }));
    },

    /** Trips a passenger can still book, soonest first, with the seats left on each. */
    async getTrips(input: TripSearch = {}) {
      const query = validateTripSearch(input);
      const range = dateRange(query.date, query.days);
      const now = new Date();
      const conditions: SQL[] = [
        inArray(schema.trips.status, [...SELLABLE_TRIP_STATUSES]),
        gt(schema.trips.departureTime, now),
      ];
      if (query.originId) conditions.push(eq(schema.routes.originId, query.originId));
      if (query.destinationId)
        conditions.push(eq(schema.routes.destinationId, query.destinationId));
      if (range) {
        conditions.push(gte(schema.trips.departureTime, range.start));
        conditions.push(lt(schema.trips.departureTime, range.end));
      }

      const rows = await database()
        .select({
          trip: schema.trips,
          route: schema.routes,
          bus: schema.buses,
          availableSeats: sql<number>`(
            SELECT count(*)::int FROM trip_seats AS seat
            WHERE seat.trip_id = ${schema.trips.id}
              AND (seat.status = 'available' OR (seat.status = 'held' AND NOT EXISTS (
                SELECT 1 FROM seat_holds AS hold
                WHERE hold.trip_seat_id = seat.id AND ${liveHold('hold', now)}
              )))
          )`,
        })
        .from(schema.trips)
        .innerJoin(schema.routes, eq(schema.trips.routeId, schema.routes.id))
        .innerJoin(schema.buses, eq(schema.trips.busId, schema.buses.id))
        .where(and(...conditions))
        .orderBy(schema.trips.departureTime);
      return jsonValue(rows);
    },

    async getTripDetails(tripId: string) {
      optionalUuid(tripId, 'tripId');
      const trip = await database().query.trips.findFirst({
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
      if (!trip) throw new ServerError(404, 'Sefer bulunamadı.');
      return jsonValue(trip);
    },
  };
}

export const transportService = createTransportService();
