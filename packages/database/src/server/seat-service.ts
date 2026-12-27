import { and, count, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { assertTripOnSale, liveHold, lockTrip, type Transaction } from './trip-sales.js';
import { requireUuid as uuid } from './validation.js';

const HOLD_TTL_SECONDS = 300;
/** One account may reserve this many seats at a time, so it cannot take a whole bus off sale. */
const MAX_LIVE_HOLDS = 5;
type Database = ReturnType<typeof serverDatabase>;

export function validateSeatHoldInput(input: unknown) {
  if (!input || typeof input !== 'object') throw new ServerError(400, 'Geçersiz istek.');
  const value = input as Record<string, unknown>;
  if (typeof value.tripId !== 'string') throw new ServerError(400, 'tripId zorunludur.');
  if (typeof value.seatNo !== 'string' || !value.seatNo.trim() || value.seatNo.length > 16) {
    throw new ServerError(400, 'seatNo geçersizdir.');
  }
  return { tripId: uuid(value.tripId, 'tripId'), seatNo: value.seatNo.trim() };
}

/** `ttlSeconds` is what is left right now, so a phone with a wrong clock still counts down right. */
function holdResponse(hold: { id: string; expiresAt: Date }, seatNo: string, now: Date) {
  return {
    holdId: hold.id,
    seatNo,
    expiresAt: hold.expiresAt.toISOString(),
    ttlSeconds: Math.max(0, Math.round((hold.expiresAt.getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Puts seats back on sale when their hold ran out, including one a late payment left behind.
 * The seats are locked before the second look, so a hold taken meanwhile is never undone.
 */
async function releaseStaleSeats(tx: Transaction, tripId: string, now: Date) {
  const unheld = sql`seat.status = 'held' AND NOT EXISTS (
    SELECT 1 FROM seat_holds AS live
    WHERE live.trip_seat_id = seat.id AND ${liveHold('live', now)}
  )`;
  const { rows } = await tx.execute<{ id: string }>(sql`
    SELECT seat.id FROM trip_seats AS seat
    WHERE seat.trip_id = ${tripId} AND ${unheld}
    ORDER BY seat.id
    FOR UPDATE
  `);
  if (!rows.length) return;
  const seatIds = sql.join(
    rows.map((row) => sql`${row.id}::uuid`),
    sql`, `,
  );
  await tx.execute(sql`
    UPDATE seat_holds SET status = 'expired', released_at = ${now}
    WHERE trip_seat_id IN (${seatIds}) AND status = 'active' AND expires_at <= ${now}
  `);
  await tx.execute(sql`
    UPDATE trip_seats AS seat SET status = 'available', version = seat.version + 1
    WHERE seat.id IN (${seatIds}) AND ${unheld}
  `);
}

export function createSeatService(database: () => Database = serverDatabase) {
  return {
    /** The seats of a trip and, for a signed-in passenger, the seat they are already holding. */
    async getSeatMap(tripId: string, userId?: string) {
      uuid(tripId, 'tripId');
      if (userId) uuid(userId, 'userId');
      return database().transaction(async (tx) => {
        const trip = await tx.query.trips.findFirst({
          where: eq(schema.trips.id, tripId),
          with: { bus: true },
        });
        if (!trip) throw new ServerError(404, 'Sefer bulunamadı.');

        const now = new Date();
        await releaseStaleSeats(tx, tripId, now);

        const seats = await tx.query.tripSeats.findMany({
          where: eq(schema.tripSeats.tripId, tripId),
          orderBy: (seat, { asc }) => [asc(seat.seatNo)],
        });
        const [held] = userId
          ? await tx
              .select({
                id: schema.seatHolds.id,
                expiresAt: schema.seatHolds.expiresAt,
                seatNo: schema.tripSeats.seatNo,
              })
              .from(schema.seatHolds)
              .innerJoin(schema.tripSeats, eq(schema.seatHolds.tripSeatId, schema.tripSeats.id))
              .where(
                and(
                  eq(schema.tripSeats.tripId, tripId),
                  eq(schema.seatHolds.userId, userId),
                  eq(schema.seatHolds.status, 'active'),
                  gt(schema.seatHolds.expiresAt, now),
                ),
              )
              .orderBy(desc(schema.seatHolds.createdAt))
              .limit(1)
          : [];
        return JSON.parse(
          JSON.stringify({
            tripId,
            bus: trip.bus,
            seatLayout: trip.bus.seatLayout,
            seats,
            hold: held ? holdResponse(held, held.seatNo, now) : null,
          }),
        );
      });
    },

    async createHold(input: unknown, userId: string) {
      const { tripId, seatNo } = validateSeatHoldInput(input);
      uuid(userId, 'userId');
      return database().transaction(async (tx) => {
        // Serializes one passenger's holds, so parallel requests cannot slip past the limit.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`seat-holds:${userId}`}, 0))`,
        );
        assertTripOnSale(await lockTrip(tx, tripId));
        const locked = await tx.execute<{ id: string; status: string; version: number }>(sql`
          SELECT id, status, version
          FROM trip_seats
          WHERE trip_id = ${tripId} AND seat_no = ${seatNo}
          FOR UPDATE
        `);
        const seat = locked.rows[0];
        if (!seat) throw new ServerError(404, 'Bu sefer için koltuk bulunamadı.');

        const now = new Date();
        await tx
          .update(schema.seatHolds)
          .set({ status: 'expired', releasedAt: now })
          .where(
            and(
              eq(schema.seatHolds.tripSeatId, seat.id),
              eq(schema.seatHolds.status, 'active'),
              sql`${schema.seatHolds.expiresAt} <= ${now}`,
            ),
          );

        const active = await tx.query.seatHolds.findFirst({
          where: and(
            eq(schema.seatHolds.tripSeatId, seat.id),
            eq(schema.seatHolds.status, 'active'),
            gt(schema.seatHolds.expiresAt, now),
          ),
        });
        if (active?.userId === userId) return holdResponse(active, seatNo, now);
        if (active || !['available', 'held'].includes(seat.status)) {
          throw new ServerError(409, `Koltuk ${seatNo} uygun değil.`, 'SEAT_TAKEN');
        }
        const [{ held }] = await tx
          .select({ held: count() })
          .from(schema.seatHolds)
          .where(
            and(
              eq(schema.seatHolds.userId, userId),
              eq(schema.seatHolds.status, 'active'),
              gt(schema.seatHolds.expiresAt, now),
            ),
          );
        if (held >= MAX_LIVE_HOLDS) {
          throw new ServerError(
            409,
            `Aynı anda en fazla ${MAX_LIVE_HOLDS} koltuk ayırabilirsin.`,
            'HOLD_LIMIT',
          );
        }

        const expiresAt = new Date(now.getTime() + HOLD_TTL_SECONDS * 1000);
        const [hold] = await tx
          .insert(schema.seatHolds)
          .values({ tripSeatId: seat.id, userId, status: 'active', expiresAt })
          .returning();
        await tx
          .update(schema.tripSeats)
          .set({ status: 'held', version: seat.version + 1 })
          .where(eq(schema.tripSeats.id, seat.id));
        return holdResponse(hold, seatNo, now);
      });
    },

    async releaseHold(holdId: string, userId: string) {
      uuid(holdId, 'holdId');
      uuid(userId, 'userId');
      return database().transaction(async (tx) => {
        const requested = await tx.query.seatHolds.findFirst({
          where: and(eq(schema.seatHolds.id, holdId), eq(schema.seatHolds.userId, userId)),
        });
        if (!requested) throw new ServerError(404, 'Koltuk ayırma kaydı bulunamadı.');

        await tx.execute(
          sql`SELECT id FROM trip_seats WHERE id = ${requested.tripSeatId} FOR UPDATE`,
        );
        const hold = await tx.query.seatHolds.findFirst({
          where: and(eq(schema.seatHolds.id, holdId), eq(schema.seatHolds.userId, userId)),
        });
        if (!hold) throw new ServerError(404, 'Koltuk ayırma kaydı bulunamadı.');
        if (['released', 'expired'].includes(hold.status)) return { released: true };
        if (hold.status !== 'active') {
          throw new ServerError(409, `Koltuk ayırma kaydı serbest bırakılamaz (${hold.status}).`);
        }

        const now = new Date();
        await tx
          .update(schema.seatHolds)
          .set({ status: hold.expiresAt <= now ? 'expired' : 'released', releasedAt: now })
          .where(eq(schema.seatHolds.id, hold.id));
        const competing = await tx.query.seatHolds.findFirst({
          where: and(
            eq(schema.seatHolds.tripSeatId, hold.tripSeatId),
            eq(schema.seatHolds.status, 'active'),
            gt(schema.seatHolds.expiresAt, now),
          ),
        });
        if (!competing) {
          await tx
            .update(schema.tripSeats)
            .set({ status: 'available' })
            .where(
              and(
                eq(schema.tripSeats.id, hold.tripSeatId),
                inArray(schema.tripSeats.status, ['available', 'held']),
              ),
            );
        }
        return { released: true };
      });
    },
  };
}

export const seatService = createSeatService();
