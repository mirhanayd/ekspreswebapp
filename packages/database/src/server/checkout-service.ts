import { createHash, randomUUID } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { assertTripOnSale, liveHold, lockTrip } from './trip-sales.js';
import { requireUuid as uuid } from './validation.js';

const ORDER_EXPIRY_SECONDS = 300;
type Database = ReturnType<typeof serverDatabase>;

export type CheckoutOrderInput = {
  tripId: string;
  seatNo: string;
  holdId: string;
  passengerFirstName: string;
  passengerLastName: string;
  passengerPhone?: string;
  passengerEmail?: string;
  idempotencyKey?: string;
  /** What the passenger was shown. The price still comes from the seat; this only refuses a surprise. */
  expectedTotalMinor?: number;
};

/** The seat is no longer the passenger's: too late, or given back in another tab. */
const holdEnded = () =>
  new ServerError(
    409,
    'Koltuğun ayrılma süresi doldu. Yeniden koltuk seçmek gerekiyor.',
    'HOLD_ENDED',
  );

function requiredText(value: unknown, field: string, maximum: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximum) {
    throw new ServerError(400, `${field} geçersizdir.`);
  }
  return value.trim();
}

function optionalText(value: unknown, field: string, maximum: number) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > maximum) {
    throw new ServerError(400, `${field} geçersizdir.`);
  }
  return value.trim() || undefined;
}

export function validateCheckoutOrderInput(input: unknown): CheckoutOrderInput {
  if (!input || typeof input !== 'object') throw new ServerError(400, 'Geçersiz istek.');
  const value = input as Record<string, unknown>;
  const email = optionalText(value.passengerEmail, 'passengerEmail', 320);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ServerError(400, 'passengerEmail geçersizdir.');
  }
  return {
    tripId: uuid(requiredText(value.tripId, 'tripId', 36), 'tripId'),
    seatNo: requiredText(value.seatNo, 'seatNo', 16),
    holdId: uuid(requiredText(value.holdId, 'holdId', 36), 'holdId'),
    passengerFirstName: requiredText(value.passengerFirstName, 'passengerFirstName', 100),
    passengerLastName: requiredText(value.passengerLastName, 'passengerLastName', 100),
    passengerPhone: optionalText(value.passengerPhone, 'passengerPhone', 40),
    passengerEmail: email,
    idempotencyKey: optionalText(value.idempotencyKey, 'idempotencyKey', 200),
    expectedTotalMinor: Number.isSafeInteger(value.expectedTotalMinor)
      ? (value.expectedTotalMinor as number)
      : undefined,
  };
}

function orderNumber() {
  const date = new Date().toISOString().slice(2, 10).replaceAll('-', '');
  return `SKE-${date}-${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
}

function ticketNumber() {
  return `TKT-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
}

export function createCheckoutService(database: () => Database = serverDatabase) {
  return {
    async createOrder(rawInput: unknown, userId: string) {
      const input = validateCheckoutOrderInput(rawInput);
      uuid(userId, 'userId');
      const idempotencyKey = input.idempotencyKey ?? randomUUID();

      const result = await database().transaction(async (tx) => {
        // A global unique index is the final guard; this transaction lock also makes
        // simultaneous retries deterministic before either insert becomes visible.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`);
        const existingByKey = await tx.query.orders.findFirst({
          where: eq(schema.orders.idempotencyKey, idempotencyKey),
        });
        if (existingByKey) {
          if (existingByKey.userId !== userId) {
            throw new ServerError(409, 'Idempotency anahtarı zaten kullanılıyor.');
          }
          return { state: 'existing' as const, order: existingByKey };
        }

        const requestedHold = await tx.query.seatHolds.findFirst({
          where: and(eq(schema.seatHolds.id, input.holdId), eq(schema.seatHolds.userId, userId)),
        });
        if (!requestedHold) throw new ServerError(404, 'Koltuk ayırma kaydı bulunamadı.');

        assertTripOnSale(await lockTrip(tx, input.tripId));
        // A payment in another tab locks the order before its seat, so this has to do the same.
        await tx.execute(sql`
          SELECT id FROM orders
          WHERE user_id = ${userId} AND trip_seat_id = ${requestedHold.tripSeatId}
            AND status = 'pending'
          ORDER BY id
          FOR UPDATE
        `);
        await tx.execute(
          sql`SELECT id FROM trip_seats WHERE id = ${requestedHold.tripSeatId} FOR UPDATE`,
        );
        const hold = await tx.query.seatHolds.findFirst({
          where: and(eq(schema.seatHolds.id, input.holdId), eq(schema.seatHolds.userId, userId)),
          with: { tripSeat: true },
        });
        if (!hold) throw new ServerError(404, 'Koltuk ayırma kaydı bulunamadı.');
        if (hold.status === 'consumed') {
          throw new ServerError(
            409,
            'Bu koltuğun bileti zaten alındı. Biletlerim ekranında görünür.',
          );
        }
        if (hold.status !== 'active') throw holdEnded();

        const now = new Date();
        if (hold.expiresAt <= now) {
          await tx
            .update(schema.seatHolds)
            .set({ status: 'expired', releasedAt: now })
            .where(eq(schema.seatHolds.id, hold.id));
          await tx
            .update(schema.tripSeats)
            .set({ status: 'available' })
            .where(
              and(eq(schema.tripSeats.id, hold.tripSeat.id), eq(schema.tripSeats.status, 'held')),
            );
          return { state: 'expired-hold' as const };
        }

        const seat = hold.tripSeat;
        if (seat.tripId !== input.tripId || seat.seatNo !== input.seatNo) {
          throw new ServerError(400, 'Koltuk ayırma kaydı istenen koltukla eşleşmiyor.');
        }
        if (seat.status !== 'held') throw holdEnded();
        const assertExpectedPrice = (totalMinor: number) => {
          if (input.expectedTotalMinor !== undefined && input.expectedTotalMinor !== totalMinor) {
            throw new ServerError(
              409,
              'Bilet fiyatı değişti. Yeni tutarı kontrol et.',
              'PRICE_CHANGED',
              {
                totalMinor,
              },
            );
          }
        };

        const activeOrder = await tx.query.orders.findFirst({
          where: and(
            eq(schema.orders.userId, userId),
            eq(schema.orders.tripSeatId, seat.id),
            eq(schema.orders.status, 'pending'),
            gt(schema.orders.expiresAt, now),
          ),
        });
        if (activeOrder) {
          assertExpectedPrice(activeOrder.totalMinor);
          // A retry after a failed payment may carry corrected details; the ticket must show them.
          const [order] = await tx
            .update(schema.orders)
            .set({
              passengerFirstName: input.passengerFirstName,
              passengerLastName: input.passengerLastName,
              passengerPhone: input.passengerPhone ?? null,
              passengerEmail: input.passengerEmail ?? null,
            })
            .where(eq(schema.orders.id, activeOrder.id))
            .returning();
          return { state: 'existing' as const, order };
        }

        assertExpectedPrice(seat.priceMinor);
        // Web orders do not choose a stop yet, so the passenger alights at the route end.
        const trip = await tx.query.trips.findFirst({
          where: eq(schema.trips.id, input.tripId),
          with: { route: true },
        });

        const [order] = await tx
          .insert(schema.orders)
          .values({
            orderNo: orderNumber(),
            userId,
            tripId: input.tripId,
            tripSeatId: seat.id,
            alightingLocationId: trip?.route.destinationId ?? null,
            status: 'pending',
            totalMinor: seat.priceMinor,
            currency: 'TRY',
            idempotencyKey,
            passengerFirstName: input.passengerFirstName,
            passengerLastName: input.passengerLastName,
            passengerPhone: input.passengerPhone,
            passengerEmail: input.passengerEmail,
            expiresAt: new Date(now.getTime() + ORDER_EXPIRY_SECONDS * 1000),
          })
          .returning();
        return { state: 'created' as const, order };
      });

      if (result.state === 'expired-hold') throw holdEnded();
      return result.order;
    },

    async processPayment(orderId: string, userId: string) {
      uuid(orderId, 'orderId');
      uuid(userId, 'userId');
      const result = await database().transaction(async (tx) => {
        const ownOrder = and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId));
        const requested = await tx.query.orders.findFirst({ where: ownOrder });
        if (!requested) throw new ServerError(404, 'Sipariş bulunamadı.');
        const trip = await lockTrip(tx, requested.tripId);
        const [order] = await tx.select().from(schema.orders).where(ownOrder).for('update');
        if (!order) throw new ServerError(404, 'Sipariş bulunamadı.');

        const existingPayment = await tx.query.payments.findFirst({
          where: eq(schema.payments.orderId, orderId),
        });
        if (existingPayment?.status === 'success') {
          const ticket = await tx.query.tickets.findFirst({
            where: eq(schema.tickets.orderId, orderId),
          });
          if (!ticket) throw new ServerError(500, 'Ödenmiş siparişin bileti bulunamadı.');
          return { state: 'already-paid' as const, payment: existingPayment, ticket };
        }
        if (order.status !== 'pending') {
          throw new ServerError(409, 'Bu sipariş artık ödenemez. Yeniden koltuk seçmek gerekiyor.');
        }
        assertTripOnSale(trip);

        const now = new Date();
        if (order.expiresAt <= now) {
          await tx
            .update(schema.orders)
            .set({ status: 'expired' })
            .where(eq(schema.orders.id, orderId));
          return { state: 'expired-order' as const };
        }

        await tx.execute(sql`SELECT id FROM trip_seats WHERE id = ${order.tripSeatId} FOR UPDATE`);
        const activeHold = await tx.query.seatHolds.findFirst({
          where: and(
            eq(schema.seatHolds.tripSeatId, order.tripSeatId),
            eq(schema.seatHolds.userId, userId),
            eq(schema.seatHolds.status, 'active'),
          ),
        });
        if (!activeHold || activeHold.expiresAt <= now) {
          if (activeHold) {
            await tx
              .update(schema.seatHolds)
              .set({ status: 'expired', releasedAt: now })
              .where(eq(schema.seatHolds.id, activeHold.id));
          }
          await tx.execute(sql`
            UPDATE trip_seats AS seat SET status = 'available', version = seat.version + 1
            WHERE seat.id = ${order.tripSeatId} AND seat.status = 'held' AND NOT EXISTS (
              SELECT 1 FROM seat_holds AS live
              WHERE live.trip_seat_id = seat.id AND ${liveHold('live', now)}
            )
          `);
          await tx
            .update(schema.orders)
            .set({ status: 'expired' })
            .where(eq(schema.orders.id, orderId));
          return { state: 'expired-hold' as const };
        }

        const [payment] = await tx
          .insert(schema.payments)
          .values({
            orderId,
            provider: 'demo',
            providerPaymentId: `demo_${randomUUID()}`,
            status: 'success',
            amountMinor: order.totalMinor,
            currency: order.currency,
            paidAt: now,
          })
          .returning();
        await tx.update(schema.orders).set({ status: 'paid' }).where(eq(schema.orders.id, orderId));
        await tx
          .update(schema.tripSeats)
          .set({ status: 'purchased' })
          .where(eq(schema.tripSeats.id, order.tripSeatId));
        await tx
          .update(schema.seatHolds)
          .set({ status: 'consumed' })
          .where(eq(schema.seatHolds.id, activeHold.id));

        const qrTokenHash = createHash('sha256').update(randomUUID()).digest('hex');
        const [ticket] = await tx
          .insert(schema.tickets)
          .values({
            ticketNo: ticketNumber(),
            userId: order.userId,
            tripId: order.tripId,
            tripSeatId: order.tripSeatId,
            orderId,
            status: 'active',
            qrTokenHash,
          })
          .returning();
        return { state: 'paid-now' as const, payment, ticket };
      });

      if (result.state !== 'already-paid' && result.state !== 'paid-now') throw holdEnded();
      return {
        payment: result.payment,
        ticket: result.ticket,
        alreadyPaid: result.state === 'already-paid',
      };
    },

    async getOrder(orderId: string, userId: string) {
      uuid(orderId, 'orderId');
      uuid(userId, 'userId');
      const order = await database().query.orders.findFirst({
        where: and(eq(schema.orders.id, orderId), eq(schema.orders.userId, userId)),
        with: {
          trip: { with: { route: { with: { origin: true, destination: true } }, bus: true } },
          tripSeat: true,
          payments: true,
          ticket: true,
        },
      });
      if (!order) throw new ServerError(404, 'Sipariş bulunamadı.');
      return order;
    },
  };
}

export const checkoutService = createCheckoutService();
