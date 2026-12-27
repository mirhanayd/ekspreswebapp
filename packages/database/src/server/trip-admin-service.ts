import { and, asc, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import {
  operationsDay,
  operationsInstant,
  shiftOperationsDay,
  utcDate,
} from './operations-time.js';
import { SELLABLE_TRIP_STATUSES, type Transaction } from './trip-sales.js';
import { isUuid } from './validation.js';

type Database = ReturnType<typeof serverDatabase>;

const MINUTE_MS = 60 * 1000;
/** Further ahead than this, a date is a typing mistake. */
const MAX_DAYS_AHEAD = 365;
const MAX_PRICE = 100_000;
const MIN_REASON_LENGTH = 3;
/** What an administrator may correct a trip to. Cancelling is separate: it refunds tickets. */
const CORRECTABLE_STATUSES = ['scheduled', 'boarding', 'in_transit', 'completed'];

function invalid(message: string) {
  return new ServerError(422, message);
}

function fields(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('Sefer bilgileri geçersiz.');
  }
  return input as Record<string, unknown>;
}

function requiredId(value: unknown, message: string) {
  if (!isUuid(value)) throw invalid(message);
  return value;
}

function requiredReason(value: unknown) {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (reason.length < MIN_REASON_LENGTH || reason.length > 500) throw invalid('Gerekçe gerekli.');
  return reason;
}

/** A price in liras with at most two decimals. */
function tripPrice(value: unknown) {
  if (
    typeof value !== 'number' ||
    !(value > 0 && value <= MAX_PRICE) ||
    Math.abs(value * 100 - Math.round(value * 100)) > 1e-6
  ) {
    throw invalid('Fiyat 0 ile 100.000 ₺ arasında olmalı.');
  }
  return Math.round(value * 100) / 100;
}

function tripDeparture(day: unknown, time: unknown, now: Date) {
  const departure =
    typeof day === 'string' && typeof time === 'string' ? operationsInstant(day, time) : null;
  if (!departure) throw invalid('Geçerli bir kalkış tarihi ve saati gerekli.');
  if (departure <= now) throw invalid('Kalkış zamanı geçmişte olamaz.');
  if (operationsDay(departure) > shiftOperationsDay(operationsDay(now), MAX_DAYS_AHEAD)) {
    throw invalid('Kalkış en fazla bir yıl sonrası için açılabilir.');
  }
  return departure;
}

/** Seat numbers from the bus drawing; an older bus without one is numbered in order. */
function seatNumbers(bus: { seatLayout: { items?: unknown[] }; totalSeats: number }) {
  const drawn = ((bus.seatLayout.items ?? []) as Array<{ type?: string; seatNo?: string }>)
    .filter((item) => item.type === 'seat' && item.seatNo)
    .map((item) => item.seatNo!);
  return drawn.length
    ? drawn
    : Array.from({ length: bus.totalSeats }, (_, index) => String(index + 1));
}

async function routeDurationMs(tx: Transaction, routeId: string) {
  const stops = await tx
    .select({ minutes: schema.routeStops.estimatedMinutesFromStart })
    .from(schema.routeStops)
    .where(eq(schema.routeStops.routeId, routeId))
    .orderBy(asc(schema.routeStops.stopOrder));
  const minutes = Math.max(0, ...stops.map((stop) => stop.minutes));
  if (!minutes) throw new ServerError(409, 'Güzergâhın durak süreleri tanımlı değil.');
  return minutes * MINUTE_MS;
}

/** Same lock as driver assignment, so two administrators cannot plan one bus twice at once. */
async function assertBusFree(
  tx: Transaction,
  busId: string,
  departureTime: Date,
  arrivalTime: Date,
  exceptTripId?: string,
) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`bus:${busId}`}, 0))`);
  const [conflict] = await tx
    .select({ id: schema.trips.id })
    .from(schema.trips)
    .where(
      and(
        eq(schema.trips.busId, busId),
        exceptTripId ? ne(schema.trips.id, exceptTripId) : undefined,
        notInArray(schema.trips.status, ['completed', 'cancelled']),
        sql`${schema.trips.departureTime} < ${arrivalTime}`,
        sql`${schema.trips.arrivalTime} > ${departureTime}`,
      ),
    )
    .limit(1);
  if (conflict) {
    throw new ServerError(409, 'Araç bu saatlerde başka bir seferde.', 'TRIP_OVERLAP', {
      conflictTripId: conflict.id,
      kind: 'vehicle',
    });
  }
}

async function lockForChange(tx: Transaction, tripId: string) {
  const [trip] = await tx
    .select()
    .from(schema.trips)
    .where(eq(schema.trips.id, requiredId(tripId, 'Sefer kimliği geçersiz.')))
    .for('update');
  if (!trip) throw new ServerError(404, 'Sefer bulunamadı.');
  return trip;
}

/** Opens, changes and closes trips. Every change is written to the audit log with its author. */
export function createTripAdminService(database: () => Database = serverDatabase) {
  const audit = (
    tx: Transaction,
    entry: Omit<typeof schema.adminAuditLog.$inferInsert, 'entity'>,
  ) => tx.insert(schema.adminAuditLog).values({ entity: 'trip', ...entry });

  return {
    async createTrip(adminId: string, input: unknown) {
      const value = fields(input);
      const routeId = requiredId(value.routeId, 'Güzergâh seçin.');
      const busId = requiredId(value.busId, 'Otobüs seçin.');
      const departureTime = tripDeparture(value.day, value.time, new Date());
      const price = tripPrice(value.price);

      return database().transaction(async (tx) => {
        const route = await tx.query.routes.findFirst({
          columns: { name: true },
          where: eq(schema.routes.id, routeId),
        });
        if (!route) throw new ServerError(404, 'Güzergâh bulunamadı.');
        const bus = await tx.query.buses.findFirst({ where: eq(schema.buses.id, busId) });
        if (!bus) throw new ServerError(404, 'Otobüs bulunamadı.');
        const arrivalTime = new Date(
          departureTime.getTime() + (await routeDurationMs(tx, routeId)),
        );
        await assertBusFree(tx, busId, departureTime, arrivalTime);

        const [trip] = await tx
          .insert(schema.trips)
          .values({
            routeId,
            busId,
            departureTime,
            arrivalTime,
            status: 'scheduled',
            basePrice: price,
          })
          .returning({ id: schema.trips.id });
        await tx.insert(schema.tripSeats).values(
          seatNumbers(bus).map((seatNo) => ({
            tripId: trip!.id,
            seatNo,
            priceMinor: Math.round(price * 100),
          })),
        );
        await audit(tx, {
          actorId: adminId,
          action: 'create',
          entityId: trip!.id,
          after: {
            route: route.name,
            bus: bus.plateNumber,
            departureTime: departureTime.toISOString(),
            price: String(price),
          },
        });
        return { id: trip!.id };
      });
    },

    /**
     * Price and bus can change while seats are on sale, for instance when a coach breaks down; the
     * departure time only while nobody has a ticket.
     */
    async updateTrip(adminId: string, tripId: string, input: unknown) {
      const value = fields(input);
      const price = value.price === undefined ? undefined : tripPrice(value.price);
      const busId =
        value.busId === undefined ? undefined : requiredId(value.busId, 'Otobüs seçin.');
      const departureTime =
        value.day === undefined && value.time === undefined
          ? undefined
          : tripDeparture(value.day, value.time, new Date());
      if (price === undefined && !busId && !departureTime) throw invalid('Değişiklik yok.');

      return database().transaction(async (tx) => {
        const trip = await lockForChange(tx, tripId);
        if (!(SELLABLE_TRIP_STATUSES as readonly string[]).includes(trip.status)) {
          throw new ServerError(409, 'Kalkmış veya kapanmış sefer değiştirilemez.');
        }
        const before: Record<string, string> = {};
        const after: Record<string, string> = {};
        const change: Partial<typeof schema.trips.$inferInsert> = {};

        if (busId && busId !== trip.busId) {
          const bus = await tx.query.buses.findFirst({ where: eq(schema.buses.id, busId) });
          if (!bus) throw new ServerError(404, 'Otobüs bulunamadı.');
          const [previous, tripSeats] = [
            await tx.query.buses.findFirst({ where: eq(schema.buses.id, trip.busId) }),
            await tx
              .select({ seatNo: schema.tripSeats.seatNo })
              .from(schema.tripSeats)
              .where(eq(schema.tripSeats.tripId, tripId)),
          ];
          const offered = new Set(seatNumbers(bus));
          if (
            offered.size !== tripSeats.length ||
            tripSeats.some((seat) => !offered.has(seat.seatNo))
          ) {
            throw new ServerError(409, 'Bu otobüsün koltuk planı seferinkinden farklı.');
          }
          change.busId = busId;
          before.bus = previous?.plateNumber ?? trip.busId;
          after.bus = bus.plateNumber;
        }
        if (departureTime && departureTime.getTime() !== trip.departureTime.getTime()) {
          const [sold] = await tx
            .select({ id: schema.tickets.id })
            .from(schema.tickets)
            .where(and(eq(schema.tickets.tripId, tripId), ne(schema.tickets.status, 'cancelled')))
            .limit(1);
          if (sold) {
            throw new ServerError(
              409,
              'Bilet satılmış seferin saati değiştirilemez. Seferi iptal edip yenisini açın.',
            );
          }
          const arrivalTime = new Date(
            departureTime.getTime() + (await routeDurationMs(tx, trip.routeId)),
          );
          Object.assign(change, { departureTime, arrivalTime });
          before.departureTime = trip.departureTime.toISOString();
          after.departureTime = departureTime.toISOString();
        }
        if (change.busId || change.departureTime) {
          await assertBusFree(
            tx,
            change.busId ?? trip.busId,
            change.departureTime ?? trip.departureTime,
            change.arrivalTime ?? trip.arrivalTime,
            tripId,
          );
        }
        if (price !== undefined && price !== trip.basePrice) {
          change.basePrice = price;
          before.price = String(trip.basePrice);
          after.price = String(price);
          // Sold seats keep what was paid. An order already confirmed keeps its own total, and
          // checkout refuses a new one that was started at the old price.
          await tx
            .update(schema.tripSeats)
            .set({ priceMinor: Math.round(price * 100) })
            .where(
              and(eq(schema.tripSeats.tripId, tripId), ne(schema.tripSeats.status, 'purchased')),
            );
        }
        if (!Object.keys(change).length) return { id: tripId, unchanged: true };
        await tx.update(schema.trips).set(change).where(eq(schema.trips.id, tripId));
        await audit(tx, { actorId: adminId, action: 'update', entityId: tripId, before, after });
        return { id: tripId, unchanged: false };
      });
    },

    /**
     * Closes a trip that will not run. The trip row is locked first, as in booking, so no seat is
     * sold while its tickets are being cancelled.
     */
    async cancelTrip(adminId: string, tripId: string, input: unknown) {
      const reason = requiredReason(fields(input).reason);
      return database().transaction(async (tx) => {
        const trip = await lockForChange(tx, tripId);
        if (trip.status === 'cancelled') {
          return { cancelledTickets: 0, refundMinor: 0, unchanged: true };
        }
        if (!(SELLABLE_TRIP_STATUSES as readonly string[]).includes(trip.status)) {
          throw new ServerError(409, 'Yola çıkmış veya tamamlanmış sefer iptal edilemez.');
        }
        const now = new Date();
        const ofTrip = eq(schema.tripSeats.tripId, tripId);
        const orders = await tx
          .select({
            id: schema.orders.id,
            status: schema.orders.status,
            totalMinor: schema.orders.totalMinor,
          })
          .from(schema.orders)
          .where(
            and(
              eq(schema.orders.tripId, tripId),
              inArray(schema.orders.status, ['paid', 'pending']),
            ),
          )
          .for('update');
        const refundMinor = orders
          .filter((order) => order.status === 'paid')
          .reduce((sum, order) => sum + order.totalMinor, 0);
        if (orders.length) {
          await tx
            .update(schema.orders)
            .set({ status: 'cancelled' })
            .where(
              inArray(
                schema.orders.id,
                orders.map((order) => order.id),
              ),
            );
        }
        const cancelled = await tx
          .update(schema.tickets)
          .set({ status: 'cancelled', cancelledAt: now })
          .where(and(eq(schema.tickets.tripId, tripId), ne(schema.tickets.status, 'cancelled')))
          .returning({ id: schema.tickets.id });
        await tx
          .update(schema.tripSeats)
          .set({ status: 'available', version: sql`${schema.tripSeats.version} + 1` })
          .where(and(ofTrip, inArray(schema.tripSeats.status, ['held', 'purchased'])));
        await tx
          .update(schema.seatHolds)
          .set({ status: 'released', releasedAt: now })
          .where(
            and(
              eq(schema.seatHolds.status, 'active'),
              inArray(
                schema.seatHolds.tripSeatId,
                tx.select({ id: schema.tripSeats.id }).from(schema.tripSeats).where(ofTrip),
              ),
            ),
          );
        await tx
          .update(schema.trips)
          .set({ status: 'cancelled' })
          .where(eq(schema.trips.id, tripId));
        await audit(tx, {
          actorId: adminId,
          action: 'cancel',
          entityId: tripId,
          before: { status: trip.status },
          after: {
            status: 'cancelled',
            tickets: String(cancelled.length),
            refundMinor: String(refundMinor),
          },
          reason,
        });
        return { cancelledTickets: cancelled.length, refundMinor, unchanged: false };
      });
    },

    /** Undoes a driver's mistake, which the driver app itself does not allow. */
    async setTripStatus(adminId: string, tripId: string, input: unknown) {
      const value = fields(input);
      const status = CORRECTABLE_STATUSES.find((item) => item === value.status);
      if (!status) throw invalid('Sefer durumu geçersiz.');
      const reason = requiredReason(value.reason);
      return database().transaction(async (tx) => {
        const trip = await lockForChange(tx, tripId);
        if (trip.status === 'cancelled') {
          throw new ServerError(409, 'İptal edilen sefer yeniden açılamaz.');
        }
        if (trip.status === status) return { status, unchanged: true };
        await tx.update(schema.trips).set({ status }).where(eq(schema.trips.id, tripId));
        await audit(tx, {
          actorId: adminId,
          action: 'override_status',
          entityId: tripId,
          before: { status: trip.status },
          after: { status },
          reason,
        });
        return { status, unchanged: false };
      });
    },

    /** Who changed what on a trip, its driver assignment included; newest first. */
    async getTripHistory(tripId: string) {
      const rows = await database()
        .select({
          id: schema.adminAuditLog.id,
          action: schema.adminAuditLog.action,
          entity: schema.adminAuditLog.entity,
          before: schema.adminAuditLog.before,
          after: schema.adminAuditLog.after,
          reason: schema.adminAuditLog.reason,
          createdAt: schema.adminAuditLog.createdAt,
          actor: sql<string>`${schema.users.firstName} || ' ' || ${schema.users.lastName}`,
        })
        .from(schema.adminAuditLog)
        .innerJoin(schema.users, eq(schema.users.id, schema.adminAuditLog.actorId))
        .where(
          and(
            inArray(schema.adminAuditLog.entity, ['trip', 'trip_driver']),
            eq(schema.adminAuditLog.entityId, requiredId(tripId, 'Sefer kimliği geçersiz.')),
          ),
        )
        .orderBy(sql`${schema.adminAuditLog.createdAt} desc`)
        .limit(50);
      return rows.map((row) => ({ ...row, createdAt: utcDate(row.createdAt).toISOString() }));
    },
  };
}

export const tripAdminService = createTripAdminService();
