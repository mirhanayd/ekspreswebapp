import { sql } from 'drizzle-orm';
import type { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { utcDate } from './operations-time.js';

type Database = ReturnType<typeof serverDatabase>;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** A seat is sold only until departure, on a trip that is still on the timetable or at the stop. */
export const SELLABLE_TRIP_STATUSES = ['scheduled', 'boarding'] as const;

export type LockedTrip = { status: string; departureTime: Date };

/**
 * Reads a trip and keeps it from changing until the transaction ends, so a cancellation cannot
 * slip in between the check and the sale. Booking code locks in the order trip → order → seat;
 * keep that order, because cancelling a trip locks the trip first as well.
 */
export async function lockTrip(tx: Transaction, tripId: string): Promise<LockedTrip> {
  const { rows } = await tx.execute<{ status: string; departure_time: string }>(sql`
    SELECT status, departure_time FROM trips WHERE id = ${tripId} FOR SHARE
  `);
  const trip = rows[0];
  if (!trip) throw new ServerError(404, 'Sefer bulunamadı.');
  return { status: trip.status, departureTime: utcDate(trip.departure_time) };
}

export function assertTripOnSale(trip: LockedTrip, now = new Date()) {
  if (trip.status === 'cancelled') {
    throw new ServerError(409, 'Bu sefer iptal edildi.', 'TRIP_CLOSED');
  }
  if (
    !(SELLABLE_TRIP_STATUSES as readonly string[]).includes(trip.status) ||
    trip.departureTime <= now
  ) {
    throw new ServerError(409, 'Bu seferin bilet satışı kapandı.', 'TRIP_CLOSED');
  }
}

/** True for a seat hold that still reserves its seat. `alias` is the seat_holds table alias. */
export function liveHold(alias: string, now: Date) {
  const hold = sql.identifier(alias);
  return sql`${hold}.status = 'active' AND ${hold}.expires_at > ${now}`;
}
