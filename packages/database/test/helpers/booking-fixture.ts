import { randomUUID } from 'node:crypto';
import { inArray, sql } from 'drizzle-orm';
import { createDatabaseClient } from '../../src/client.js';
import * as schema from '../../src/schema/index.js';

export type TestClient = ReturnType<typeof createDatabaseClient>;

/** Integration tests write and delete rows, so they only ever run on a local or CI database. */
export function createIsolatedClient(): TestClient {
  const url = process.env.DATABASE_URL;
  if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) {
    throw new Error('Integration tests require an isolated local/CI PostgreSQL database.');
  }
  return createDatabaseClient({ url });
}

export type BookingWorld = Awaited<ReturnType<typeof createBookingWorld>>;

const HOUR_MS = 60 * 60 * 1000;

/**
 * One route with three stops, one bus and as many trips as a test asks for. `cleanup` removes
 * everything that was booked on those trips.
 */
export async function createBookingWorld(client: TestClient) {
  const { db } = client;
  const marker = randomUUID();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const adminId = randomUUID();
  const driverId = randomUUID();
  const otherDriverId = randomUUID();
  const userIds = [userId, otherUserId, adminId, driverId, otherDriverId];
  const stopIds = [randomUUID(), randomUUID(), randomUUID()];
  const routeId = randomUUID();
  const busId = randomUUID();
  const tripIds: string[] = [];

  await db.insert(schema.users).values(
    (
      [
        [userId, 'passenger'],
        [otherUserId, 'passenger'],
        [adminId, 'admin'],
        [driverId, 'driver'],
        [otherDriverId, 'driver'],
      ] as const
    ).map(([id, role]) => ({
      id,
      role,
      email: `${role}-${id}@example.test`,
      passwordHash: 'test-only',
      firstName: 'Test',
      lastName: 'Kullanıcı',
    })),
  );
  await db
    .insert(schema.locations)
    .values(
      stopIds.map((id, index) => ({ id, name: `Durak ${index + 1} ${marker}`, type: 'terminal' })),
    );
  await db.insert(schema.routes).values({
    id: routeId,
    name: `Test ${marker}`,
    originId: stopIds[0]!,
    destinationId: stopIds[2]!,
  });
  // Stored last stop first, so a query that forgets to order the stops is noticed.
  await db.insert(schema.routeStops).values(
    stopIds
      .map((locationId, index) => ({
        routeId,
        locationId,
        stopOrder: index + 1,
        estimatedMinutesFromStart: index * 45,
      }))
      .reverse(),
  );
  const busIds: string[] = [];
  async function bus(seats = ['1', '2', '3', '4', '5', '6', '7'], id: string = randomUUID()) {
    busIds.push(id);
    await db.insert(schema.buses).values({
      id,
      plateNumber: `T-${id.slice(0, 12)}`,
      model: 'Test Coach',
      seatLayout: {
        layout: '2+1',
        items: seats.map((seatNo, index) => ({ type: 'seat', seatNo, row: index + 1, column: 1 })),
      },
      totalSeats: seats.length,
    });
    return id;
  }
  await bus(undefined, busId);

  async function trip({
    departsInHours = 24,
    status = 'scheduled',
    seats = ['1', '2', '3', '4', '5', '6', '7'],
    departure = new Date(Date.now() + departsInHours * HOUR_MS),
  }: {
    departsInHours?: number;
    status?: string;
    seats?: string[];
    departure?: Date;
  } = {}) {
    const id = randomUUID();
    tripIds.push(id);
    await db.insert(schema.trips).values({
      id,
      routeId,
      busId,
      departureTime: departure,
      arrivalTime: new Date(departure.getTime() + 1.5 * HOUR_MS),
      status,
      basePrice: 450,
    });
    await db
      .insert(schema.tripSeats)
      .values(seats.map((seatNo) => ({ tripId: id, seatNo, priceMinor: 45000 })));
    return id;
  }

  /** A paid ticket, as checkout leaves it, optionally for one leg of the route. */
  async function ticket(tripId: string, seatNo: string, { from = 1, to = 3 } = {}) {
    const [seat] = await db
      .update(schema.tripSeats)
      .set({ status: 'purchased' })
      .where(sql`${schema.tripSeats.tripId} = ${tripId} AND ${schema.tripSeats.seatNo} = ${seatNo}`)
      .returning();
    const [order] = await db
      .insert(schema.orders)
      .values({
        orderNo: `TEST-${randomUUID()}`,
        userId,
        tripId,
        tripSeatId: seat!.id,
        boardingLocationId: stopIds[from - 1],
        alightingLocationId: stopIds[to - 1],
        status: 'paid',
        totalMinor: 45000,
        passengerFirstName: 'Test',
        passengerLastName: `Yolcu ${seatNo}`,
        passengerPhone: '0555 000 00 00',
        passengerEmail: 'yolcu@example.test',
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning();
    await db.insert(schema.payments).values({
      orderId: order!.id,
      status: 'success',
      amountMinor: 45000,
      paidAt: new Date(),
    });
    const [row] = await db
      .insert(schema.tickets)
      .values({
        ticketNo: `TEST-${randomUUID()}`,
        userId,
        tripId,
        tripSeatId: seat!.id,
        orderId: order!.id,
        legFrom: from,
        legTo: to,
      })
      .returning();
    return row!;
  }

  /** Hands a trip made elsewhere to this world, so cleanup removes it too. */
  function track(tripId: string) {
    tripIds.push(tripId);
  }

  async function assignDriver(tripId: string, assignee = driverId) {
    await db.insert(schema.tripDrivers).values({ tripId, driverId: assignee });
  }

  async function cleanup() {
    const allTrips = await db.query.trips.findMany({ where: sql`route_id = ${routeId}` });
    const ids = [...new Set([...tripIds, ...allTrips.map((item) => item.id)])];
    if (ids.length) {
      const orderIds = db
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(inArray(schema.orders.tripId, ids));
      const seatIds = db
        .select({ id: schema.tripSeats.id })
        .from(schema.tripSeats)
        .where(inArray(schema.tripSeats.tripId, ids));
      await db.delete(schema.tickets).where(inArray(schema.tickets.tripId, ids));
      await db.delete(schema.payments).where(inArray(schema.payments.orderId, orderIds));
      await db.delete(schema.orders).where(inArray(schema.orders.tripId, ids));
      await db.delete(schema.seatHolds).where(inArray(schema.seatHolds.tripSeatId, seatIds));
      await db.delete(schema.tripSeats).where(inArray(schema.tripSeats.tripId, ids));
      await db.delete(schema.tripDrivers).where(inArray(schema.tripDrivers.tripId, ids));
      await db
        .delete(schema.trackingPositions)
        .where(inArray(schema.trackingPositions.tripId, ids));
      await db.delete(schema.trips).where(inArray(schema.trips.id, ids));
    }
    await db.delete(schema.adminAuditLog).where(inArray(schema.adminAuditLog.actorId, userIds));
    await db.delete(schema.buses).where(inArray(schema.buses.id, busIds));
    await db.delete(schema.routeStops).where(inArray(schema.routeStops.routeId, [routeId]));
    await db.delete(schema.routes).where(inArray(schema.routes.id, [routeId]));
    await db.delete(schema.locations).where(inArray(schema.locations.id, stopIds));
    await db.delete(schema.users).where(inArray(schema.users.id, [userId, otherUserId, adminId]));
  }

  return {
    userId,
    otherUserId,
    adminId,
    driverId,
    otherDriverId,
    stopIds,
    routeId,
    busId,
    bus,
    trip,
    track,
    ticket,
    assignDriver,
    cleanup,
  };
}
