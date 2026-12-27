import { and, count, desc, eq, gte, lt, ne, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import {
  OPERATIONS_TIME_ZONE,
  operationsDay,
  operationsDayRange,
  shiftOperationsDay,
  utcDate,
} from './operations-time.js';
import { isUuid, requireUuid } from './validation.js';

type Database = ReturnType<typeof serverDatabase>;
type FleetFreshness = 'live' | 'delayed' | 'stale' | 'offline';

/** Calendar days in the sales report, today included. */
const REPORT_DAYS = 14;
/** How far back the trip board reaches; older trips only count in the reports. */
const TRIP_HISTORY_DAYS = 30;
const TICKET_LIMIT = 100;
const TICKET_STATUSES = ['active', 'used', 'cancelled'];
const DAY_MS = 24 * 60 * 60 * 1000;

const TURKISH_LETTERS = 'ÇĞİÖŞÜÂÎÛçğıöşüâîû';
const PLAIN_LETTERS = 'CGIOSUAIUcgiosuaiu';

/** Lets "yilmaz" find "Yılmaz": letters are compared without case and without Turkish marks. */
function plainText(value: string) {
  const plain = Array.from(value, (letter) => {
    const index = TURKISH_LETTERS.indexOf(letter);
    return index < 0 ? letter : PLAIN_LETTERS[index]!;
  });
  return plain.join('').toLowerCase();
}

const plainColumn = (value: SQLWrapper) =>
  sql`lower(translate(${value}, ${TURKISH_LETTERS}, ${PLAIN_LETTERS}))`;

export type TicketFilter = { query?: string; status?: string; tripId?: string };

export function adminFleetFreshness(ageSeconds: number | null): FleetFreshness {
  if (ageSeconds === null || ageSeconds > 180) return 'offline';
  if (ageSeconds > 60) return 'stale';
  if (ageSeconds > 15) return 'delayed';
  return 'live';
}

export function normalizeAdminTimestamp(value: Date | string | null): Date | null {
  return value === null ? null : utcDate(value);
}

export function createAdminService(database: () => Database = serverDatabase) {
  // The traveller on the order, who need not be the owner of the account that bought it.
  const passengerName = sql<string>`${schema.orders.passengerFirstName} || ' ' || ${schema.orders.passengerLastName}`;
  const ticketQuery = () =>
    database()
      .select({
        id: schema.tickets.id,
        ticketNo: schema.tickets.ticketNo,
        status: schema.tickets.status,
        issuedAt: schema.tickets.issuedAt,
        passenger: passengerName,
        passengerEmail: schema.users.email,
        plateNumber: schema.buses.plateNumber,
        seatNo: schema.tripSeats.seatNo,
        tripId: schema.trips.id,
        routeName: schema.routes.name,
        originName: sql<string>`(select name from locations where id = ${schema.routes.originId})`,
        destinationName: sql<string>`(select name from locations where id = ${schema.routes.destinationId})`,
        departureTime: schema.trips.departureTime,
        tripStatus: schema.trips.status,
        orderNo: schema.orders.orderNo,
        amountMinor: schema.orders.totalMinor,
        currency: schema.orders.currency,
      })
      .from(schema.tickets)
      .innerJoin(schema.users, eq(schema.tickets.userId, schema.users.id))
      .innerJoin(schema.trips, eq(schema.tickets.tripId, schema.trips.id))
      .innerJoin(schema.routes, eq(schema.trips.routeId, schema.routes.id))
      .innerJoin(schema.buses, eq(schema.trips.busId, schema.buses.id))
      .innerJoin(schema.tripSeats, eq(schema.tickets.tripSeatId, schema.tripSeats.id))
      .innerJoin(schema.orders, eq(schema.tickets.orderId, schema.orders.id));

  const service = {
    async getFleet() {
      const rows = await database()
        .select({
          tripId: schema.trips.id,
          busId: schema.buses.id,
          plateNumber: schema.buses.plateNumber,
          model: schema.buses.model,
          routeName: schema.routes.name,
          originName: sql<string>`(select name from locations where id = ${schema.routes.originId})`,
          destinationName: sql<string>`(select name from locations where id = ${schema.routes.destinationId})`,
          departureTime: schema.trips.departureTime,
          arrivalTime: schema.trips.arrivalTime,
          status: schema.trips.status,
          routeGeometry: sql<string | null>`ST_AsGeoJSON(${schema.routes.geometry})`,
          longitude: sql<number | null>`ST_X(latest.position)`,
          latitude: sql<number | null>`ST_Y(latest.position)`,
          speedKph: sql<number | null>`latest.speed_kph`,
          headingDeg: sql<number | null>`latest.heading_deg`,
          recordedAt: sql<Date | string | null>`latest.recorded_at`,
          sequence: sql<number | null>`latest.sequence`,
        })
        .from(schema.trips)
        .innerJoin(schema.routes, eq(schema.trips.routeId, schema.routes.id))
        .innerJoin(schema.buses, eq(schema.trips.busId, schema.buses.id))
        .leftJoin(
          sql`lateral (
            select position, speed_kph, heading_deg, recorded_at, sequence
            from tracking_positions
            where trip_id = ${schema.trips.id}
            order by recorded_at desc
            limit 1
          ) latest`,
          sql`true`,
        )
        .where(sql`${schema.trips.status} in ('boarding', 'in_transit')`)
        .orderBy(schema.trips.departureTime);
      return rows.map((row) => {
        const recordedAt = normalizeAdminTimestamp(row.recordedAt);
        const ageSeconds = recordedAt
          ? Math.max(0, Math.floor((Date.now() - recordedAt.getTime()) / 1000))
          : null;
        const latest =
          recordedAt && row.longitude !== null && row.latitude !== null
            ? {
                tripId: row.tripId,
                busId: row.busId,
                longitude: row.longitude,
                latitude: row.latitude,
                speedKph: row.speedKph ?? 0,
                headingDeg: row.headingDeg ?? 0,
                recordedAt: recordedAt.toISOString(),
                sequence: row.sequence ?? 0,
              }
            : null;
        return {
          tripId: row.tripId,
          busId: row.busId,
          plateNumber: row.plateNumber,
          model: row.model,
          routeName: row.routeName,
          originName: row.originName,
          destinationName: row.destinationName,
          departureTime: row.departureTime.toISOString(),
          arrivalTime: row.arrivalTime.toISOString(),
          status: row.status,
          routeGeometry: row.routeGeometry ? JSON.parse(row.routeGeometry) : null,
          latest,
          ageSeconds,
          freshness: adminFleetFreshness(ageSeconds),
        };
      });
    },

    async getOverview() {
      const today = operationsDayRange(operationsDay())!;
      const [orders, activeTrips, ticketsToday, passengers, fleet] = await Promise.all([
        database()
          .select({
            revenueMinor: sql<string>`coalesce(sum(${schema.orders.totalMinor}), 0)`,
            paidOrders: count(),
          })
          .from(schema.orders)
          .where(eq(schema.orders.status, 'paid')),
        database()
          .select({ value: count() })
          .from(schema.trips)
          .where(sql`${schema.trips.status} in ('boarding', 'in_transit')`),
        database()
          .select({ value: count() })
          .from(schema.tickets)
          .where(
            and(
              gte(schema.tickets.issuedAt, today.start),
              lt(schema.tickets.issuedAt, today.end),
              ne(schema.tickets.status, 'cancelled'),
            ),
          ),
        database()
          .select({ value: count() })
          .from(schema.users)
          .where(eq(schema.users.role, 'passenger')),
        service.getFleet(),
      ]);
      return {
        revenueMinor: Number(orders[0]?.revenueMinor || 0),
        paidOrders: Number(orders[0]?.paidOrders || 0),
        activeTrips: Number(activeTrips[0]?.value || 0),
        ticketsToday: Number(ticketsToday[0]?.value || 0),
        passengers: Number(passengers[0]?.value || 0),
        liveVehicles: fleet.filter((item) => item.freshness === 'live').length,
        generatedAt: new Date().toISOString(),
      };
    },

    async getMetrics() {
      const value = await service.getOverview();
      return {
        totalRevenue: value.revenueMinor / 100,
        activeTrips: value.activeTrips,
        dailyBookings: value.ticketsToday,
      };
    },

    async getTransport() {
      const originName = sql<string>`(select name from locations where id = ${schema.routes.originId})`;
      const destinationName = sql<string>`(select name from locations where id = ${schema.routes.destinationId})`;
      // Subqueries name the outer table themselves: Drizzle writes a bare "id" in a query without
      // joins, and that would mean the inner table's id.
      const [locations, routes, buses, trips] = await Promise.all([
        database().select().from(schema.locations).orderBy(schema.locations.name),
        database()
          .select({
            id: schema.routes.id,
            name: schema.routes.name,
            originId: schema.routes.originId,
            originName,
            destinationId: schema.routes.destinationId,
            destinationName,
            durationMinutes: sql<number>`coalesce((select max(estimated_minutes_from_start) from route_stops where route_id = routes.id), 0)::int`,
          })
          .from(schema.routes)
          .orderBy(schema.routes.name),
        database()
          .select({
            id: schema.buses.id,
            plateNumber: schema.buses.plateNumber,
            model: schema.buses.model,
            totalSeats: schema.buses.totalSeats,
            activeTrips: sql<number>`(select count(*)::int from trips where bus_id = buses.id and status in ('boarding', 'in_transit'))`,
          })
          .from(schema.buses)
          .orderBy(schema.buses.plateNumber),
        database()
          .select({
            id: schema.trips.id,
            routeId: schema.trips.routeId,
            routeName: schema.routes.name,
            originName,
            destinationName,
            busId: schema.trips.busId,
            plateNumber: schema.buses.plateNumber,
            departureTime: schema.trips.departureTime,
            arrivalTime: schema.trips.arrivalTime,
            status: schema.trips.status,
            basePrice: schema.trips.basePrice,
            totalSeats: schema.buses.totalSeats,
            // One seat may carry two passengers on different legs; it is still one seat.
            soldSeats: sql<number>`(select count(distinct trip_seat_id)::int from tickets where trip_id = ${schema.trips.id} and status != 'cancelled')`,
            driverId: sql<
              string | null
            >`(select driver_id from trip_drivers where trip_id = ${schema.trips.id})`,
          })
          .from(schema.trips)
          .innerJoin(schema.routes, eq(schema.trips.routeId, schema.routes.id))
          .innerJoin(schema.buses, eq(schema.trips.busId, schema.buses.id))
          .where(gte(schema.trips.departureTime, new Date(Date.now() - TRIP_HISTORY_DAYS * DAY_MS)))
          .orderBy(desc(schema.trips.departureTime)),
      ]);
      return JSON.parse(JSON.stringify({ locations, routes, buses, trips }));
    },

    /** The newest tickets that match; `query` is looked for in what an operator can read out. */
    async getTickets(filter: TicketFilter = {}) {
      const conditions: Array<SQL | undefined> = [];
      if (filter.status) {
        if (!TICKET_STATUSES.includes(filter.status)) {
          throw new ServerError(400, 'Bilet durumu geçersiz.');
        }
        conditions.push(eq(schema.tickets.status, filter.status));
      }
      if (filter.tripId) {
        conditions.push(eq(schema.tickets.tripId, requireUuid(filter.tripId, 'tripId')));
      }
      const query = plainText((filter.query ?? '').trim().slice(0, 100));
      if (query) {
        const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
        const searched: SQLWrapper[] = [
          schema.tickets.ticketNo,
          schema.orders.orderNo,
          passengerName,
          schema.users.email,
          schema.buses.plateNumber,
        ];
        conditions.push(
          or(...searched.map((column) => sql`${plainColumn(column)} like ${pattern}`)),
        );
      }
      const tickets = await ticketQuery()
        .where(and(...conditions))
        .orderBy(desc(schema.tickets.issuedAt))
        .limit(TICKET_LIMIT);
      return JSON.parse(JSON.stringify(tickets));
    },

    async getTicket(id: string) {
      if (!isUuid(id)) throw new ServerError(400, 'Geçersiz bilet kimliği.');
      const [ticket] = await ticketQuery().where(eq(schema.tickets.id, id)).limit(1);
      if (!ticket) throw new ServerError(404, 'Bilet bulunamadı.');
      return JSON.parse(JSON.stringify(ticket));
    },

    async getReports() {
      const today = operationsDay();
      const firstDay = operationsDayRange(shiftOperationsDay(today, 1 - REPORT_DAYS))!;
      const [sales, tripStatuses, ticketStatuses, occupancy] = await Promise.all([
        database()
          .select({
            date: sql<string>`to_char(${schema.payments.paidAt} at time zone 'UTC' at time zone ${OPERATIONS_TIME_ZONE}, 'YYYY-MM-DD')`,
            tickets: count(),
            revenueMinor: sql<string>`sum(${schema.payments.amountMinor})`,
          })
          .from(schema.payments)
          .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
          .where(
            and(
              eq(schema.payments.status, 'success'),
              // A cancelled trip hands the money back, so it is not a sale any more.
              eq(schema.orders.status, 'paid'),
              gte(schema.payments.paidAt, firstDay.start),
            ),
          )
          .groupBy(sql`1`),
        database()
          .select({ status: schema.trips.status, value: count() })
          .from(schema.trips)
          .groupBy(schema.trips.status),
        database()
          .select({ status: schema.tickets.status, value: count() })
          .from(schema.tickets)
          .groupBy(schema.tickets.status),
        database()
          .select({
            seats: count(),
            sold: sql<number>`count(*) filter (where ${schema.tripSeats.status} = 'purchased')::int`,
          })
          .from(schema.tripSeats)
          .innerJoin(schema.trips, eq(schema.tripSeats.tripId, schema.trips.id))
          .where(ne(schema.trips.status, 'cancelled')),
      ]);
      const salesByDay = new Map(sales.map((row) => [row.date, row]));
      const seats = Number(occupancy[0]?.seats || 0);
      const sold = Number(occupancy[0]?.sold || 0);
      return {
        /** Newest first, with a row for every day, so a quiet day reads as zero. */
        dailySales: Array.from({ length: REPORT_DAYS }, (_, index) => {
          const date = shiftOperationsDay(today, -index);
          const row = salesByDay.get(date);
          return {
            date,
            tickets: Number(row?.tickets ?? 0),
            revenueMinor: Number(row?.revenueMinor ?? 0),
          };
        }),
        tripStatuses: tripStatuses.map((row) => ({ ...row, value: Number(row.value) })),
        ticketStatuses: ticketStatuses.map((row) => ({ ...row, value: Number(row.value) })),
        occupancy: { seats, sold, percent: seats ? Math.round((sold / seats) * 100) : 0 },
        generatedAt: new Date().toISOString(),
      };
    },
  };
  return service;
}

export const adminService = createAdminService();
