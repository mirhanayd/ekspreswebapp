import { and, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { ServerError } from './errors.js';
import type { Transaction } from './trip-sales.js';

type PlannedTrip = { id?: string; departureTime: Date; arrivalTime: Date };

/**
 * Refuses a trip whose bus or driver is on another one at that time. `override` lets an
 * administrator plan it all the same. A trip that needs both takes the bus first, so two
 * administrators never wait for each other.
 */
export async function assertFree(
  tx: Transaction,
  kind: 'vehicle' | 'driver',
  id: string,
  trip: PlannedTrip,
  override = false,
) {
  // Taken for an override too: whoever plans next has to see this trip.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${kind}:${id}`}, 0))`);
  if (override) return;
  const [conflict] = await tx
    .select({ id: schema.trips.id })
    .from(schema.trips)
    .where(
      and(
        kind === 'vehicle'
          ? eq(schema.trips.busId, id)
          : inArray(
              schema.trips.id,
              tx
                .select({ id: schema.tripDrivers.tripId })
                .from(schema.tripDrivers)
                .where(eq(schema.tripDrivers.driverId, id)),
            ),
        trip.id ? ne(schema.trips.id, trip.id) : undefined,
        notInArray(schema.trips.status, ['completed', 'cancelled']),
        sql`${schema.trips.departureTime} < ${trip.arrivalTime}`,
        sql`${schema.trips.arrivalTime} > ${trip.departureTime}`,
      ),
    )
    .limit(1);
  if (conflict) {
    throw new ServerError(
      409,
      `${kind === 'vehicle' ? 'Araç' : 'Şoför'} bu saatlerde başka bir seferde.`,
      'TRIP_OVERLAP',
      { conflictTripId: conflict.id, kind },
    );
  }
}
