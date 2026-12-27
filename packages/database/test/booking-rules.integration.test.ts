import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import * as schema from '../src/schema/index.js';
import { createCheckoutService } from '../src/server/checkout-service.js';
import { createNotificationService } from '../src/server/notification-service.js';
import { createSeatService } from '../src/server/seat-service.js';
import { createTicketService } from '../src/server/ticket-service.js';
import { createTrackingService } from '../src/server/tracking-service.js';
import { createTransportService } from '../src/server/transport-service.js';
import {
  createBookingWorld,
  createIsolatedClient,
  type BookingWorld,
  type TestClient,
} from './helpers/booking-fixture.js';

describe('booking rules against PostgreSQL', () => {
  let client: TestClient;
  let world: BookingWorld;
  let seats: ReturnType<typeof createSeatService>;
  let checkout: ReturnType<typeof createCheckoutService>;
  let transport: ReturnType<typeof createTransportService>;

  beforeAll(() => {
    client = createIsolatedClient();
    seats = createSeatService(() => client.db);
    checkout = createCheckoutService(() => client.db);
    transport = createTransportService(() => client.db);
  });
  beforeEach(async () => {
    world = await createBookingWorld(client);
  });
  afterEach(async () => {
    await world.cleanup();
  });
  afterAll(async () => {
    await client.close();
  });

  const orderInput = (tripId: string, seatNo: string, holdId: string, patch = {}) => ({
    tripId,
    seatNo,
    holdId,
    passengerFirstName: 'Ayşe',
    passengerLastName: 'Yılmaz',
    idempotencyKey: randomUUID(),
    ...patch,
  });
  const seatStatus = async (tripId: string, seatNo: string) =>
    (
      await client.db.query.tripSeats.findFirst({
        where: and(eq(schema.tripSeats.tripId, tripId), eq(schema.tripSeats.seatNo, seatNo)),
      })
    )?.status;

  it('puts a departure shortly after midnight on its Turkish calendar day', async () => {
    // 01:30 on 17 January in Istanbul is still 16 January in UTC.
    const tripId = await world.trip({ departure: new Date('2035-01-16T22:30:00.000Z') });
    const search = (date: string) =>
      transport.getTrips({ date, originId: world.stopIds[0], destinationId: world.stopIds[2] });
    expect((await search('2035-01-17')).map((item) => item.trip.id)).toEqual([tripId]);
    expect(await search('2035-01-16')).toEqual([]);
  });

  it('lists only trips a passenger can still board', async () => {
    const open = await world.trip({ departsInHours: 5 });
    const boarding = await world.trip({ departsInHours: 0.25, status: 'boarding' });
    await world.trip({ departsInHours: -1 });
    await world.trip({ departsInHours: 6, status: 'cancelled' });
    await world.trip({ departsInHours: -2, status: 'in_transit' });
    await world.trip({ departsInHours: -30, status: 'completed' });
    const found = await transport.getTrips({
      originId: world.stopIds[0],
      destinationId: world.stopIds[2],
    });
    expect(found.map((item) => item.trip.id)).toEqual([boarding, open]);
  });

  it.each([
    ['has departed', { departsInHours: -1 }],
    ['is cancelled', { status: 'cancelled' }],
    ['is on the road', { departsInHours: -1, status: 'in_transit' }],
    ['is completed', { departsInHours: -5, status: 'completed' }],
  ])('refuses to hold a seat on a trip that %s', async (_label, options) => {
    const tripId = await world.trip(options);
    await expect(seats.createHold({ tripId, seatNo: '3' }, world.userId)).rejects.toMatchObject({
      status: 409,
      code: 'TRIP_CLOSED',
    });
    expect(await seatStatus(tripId, '3')).toBe('available');
  });

  it('pays while the same passenger corrects the order in another tab', async () => {
    const tripId = await world.trip();
    const attempts = await Promise.all(
      ['1', '2', '3', '4', '5'].map(async (seatNo) => {
        const { holdId } = await seats.createHold({ tripId, seatNo }, world.userId);
        const order = await checkout.createOrder(orderInput(tripId, seatNo, holdId), world.userId);
        return { seatNo, holdId, orderId: order.id };
      }),
    );
    // Both touch the order and its seat; taken in opposite order they would lock each other out.
    const results = await Promise.allSettled(
      attempts.flatMap(({ seatNo, holdId, orderId }) => [
        checkout.processPayment(orderId, world.userId),
        checkout.createOrder(orderInput(tripId, seatNo, holdId), world.userId),
        checkout.createOrder(orderInput(tripId, seatNo, holdId), world.userId),
      ]),
    );
    const refused = results.flatMap((result) =>
      result.status === 'rejected' ? [(result.reason as { status?: number }).status] : [],
    );
    expect(refused.every((status) => status === 409)).toBe(true);
    for (const { seatNo } of attempts) expect(await seatStatus(tripId, seatNo)).toBe('purchased');
  });

  it('does not sell a ticket when the trip is cancelled between the hold and the payment', async () => {
    const tripId = await world.trip();
    const hold = await seats.createHold({ tripId, seatNo: '3' }, world.userId);
    const order = await checkout.createOrder(orderInput(tripId, '3', hold.holdId), world.userId);
    await client.db
      .update(schema.trips)
      .set({ status: 'cancelled' })
      .where(eq(schema.trips.id, tripId));
    await expect(checkout.processPayment(order.id, world.userId)).rejects.toMatchObject({
      status: 409,
      code: 'TRIP_CLOSED',
    });
    await expect(
      checkout.createOrder(orderInput(tripId, '3', hold.holdId), world.userId),
    ).rejects.toMatchObject({ status: 409, code: 'TRIP_CLOSED' });
    const tickets = await client.db.query.tickets.findMany({
      where: eq(schema.tickets.tripId, tripId),
    });
    expect(tickets).toEqual([]);
  });

  it('issues the ticket with the passenger details of the last attempt', async () => {
    const tripId = await world.trip();
    const hold = await seats.createHold({ tripId, seatNo: '3' }, world.userId);
    const first = await checkout.createOrder(
      orderInput(tripId, '3', hold.holdId, { passengerFirstName: 'Aşye' }),
      world.userId,
    );
    const corrected = await checkout.createOrder(
      orderInput(tripId, '3', hold.holdId, {
        passengerFirstName: 'Ayşe',
        passengerPhone: '0555 111 22 33',
      }),
      world.userId,
    );
    expect(corrected.id).toBe(first.id);
    expect(corrected.passengerFirstName).toBe('Ayşe');
    await checkout.processPayment(corrected.id, world.userId);
    const paid = await checkout.getOrder(corrected.id, world.userId);
    expect(paid.passengerFirstName).toBe('Ayşe');
    expect(paid.passengerPhone).toBe('0555 111 22 33');
  });

  it('files a ticket under past trips as soon as the driver finishes, not before', async () => {
    const [finished, delayed, missed] = [
      await world.trip({ departsInHours: 1, status: 'completed' }),
      await world.trip({ departsInHours: -30, status: 'in_transit' }),
      await world.trip({ departsInHours: -30 }),
    ];
    for (const tripId of [finished, delayed, missed]) await world.ticket(tripId, '1');
    const wallet = await createTicketService(() => client.db).getMyTickets(world.userId);
    expect(wallet.active.map((ticket) => ticket.tripId)).toEqual([delayed]);
    expect(wallet.past.map((ticket) => ticket.tripId)).toEqual([finished, missed]);
  });

  it('keeps the ticket of a late bus at hand and lists the next departure first', async () => {
    const later = await world.trip({ departsInHours: 48 });
    const late = await world.trip({ departsInHours: -0.5 });
    const next = await world.trip({ departsInHours: 5 });
    for (const tripId of [later, late, next]) await world.ticket(tripId, '1');
    const wallet = await createTicketService(() => client.db).getMyTickets(world.userId);
    expect(wallet.active.map((ticket) => ticket.tripId)).toEqual([late, next, later]);
    expect(wallet.past).toEqual([]);
  });

  it('opens tracking while the trip runs and says why it is closed otherwise', async () => {
    const tracking = createTrackingService(() => client.db);
    const notifications = createNotificationService(() => client.db);
    const position = async (options: Parameters<BookingWorld['trip']>[0]) => {
      const ticket = await world.ticket(await world.trip(options), '1');
      return { ticket, result: tracking.getPosition(ticket.id, world.userId) };
    };
    await expect((await position({ departsInHours: 3 })).result).rejects.toMatchObject({
      code: 'TRIP_NOT_STARTED',
    });
    await expect((await position({ status: 'completed' })).result).rejects.toMatchObject({
      code: 'TRIP_FINISHED',
    });
    expect(await notifications.hasTripUnderWay(world.userId)).toBe(false);

    const { ticket, result } = await position({ departsInHours: -1, status: 'in_transit' });
    await expect(result).resolves.toEqual({ status: 'in_transit', latestPosition: null });
    expect(await notifications.hasTripUnderWay(world.userId)).toBe(true);
    await expect(tracking.getPosition(ticket.id, world.otherUserId)).rejects.toMatchObject({
      status: 404,
    });

    await client.db
      .update(schema.tickets)
      .set({ status: 'cancelled' })
      .where(eq(schema.tickets.id, ticket.id));
    await expect(tracking.getPosition(ticket.id, world.userId)).rejects.toMatchObject({
      code: 'TICKET_INACTIVE',
    });
    expect(await notifications.hasTripUnderWay(world.userId)).toBe(false);
  });

  it('tells when the bus is due at the passenger’s own stop and how old its position is', async () => {
    const departure = new Date(Date.now() - 30 * 60_000);
    const tripId = await world.trip({ departure, status: 'in_transit' });
    const halfway = await world.ticket(tripId, '1', { to: 2 });
    const wholeWay = await world.ticket(tripId, '2');
    await client.db.execute(sql`
      UPDATE routes SET geometry = ST_GeomFromText('LINESTRING(41.94 37.93, 40.23 37.91)', 4326)
      WHERE id = (SELECT route_id FROM trips WHERE id = ${tripId})
    `);
    await client.db.execute(sql`
      INSERT INTO tracking_positions
        (trip_id, bus_id, position, speed_kph, heading_deg, recorded_at, sequence, source)
      SELECT id, bus_id, ST_SetSRID(ST_MakePoint(41.5, 37.92), 4326), 60, 270,
             ${new Date(Date.now() - 40_000)}, 1, 'MOBILE_APP'
      FROM trips WHERE id = ${tripId}
    `);
    const tracking = createTrackingService(() => client.db);
    const due = async (ticketId: string) =>
      (await tracking.getBootstrap(ticketId, world.userId)).alighting.plannedTime;
    const after = (minutes: number) =>
      new Date(departure.getTime() + minutes * 60_000).toISOString();
    expect(await due(halfway.id)).toBe(after(45));
    expect(await due(wholeWay.id)).toBe(after(90));

    const { latestPosition } = await tracking.getPosition(halfway.id, world.userId);
    expect(latestPosition).toMatchObject({ longitude: 41.5, speedKph: 60 });
    expect(latestPosition!.ageSeconds).toBeGreaterThanOrEqual(39);
    expect(latestPosition!.ageSeconds).toBeLessThan(60);
  });

  it('tells how long a hold still lasts, also when the seat is picked again', async () => {
    const tripId = await world.trip();
    const hold = await seats.createHold({ tripId, seatNo: '3' }, world.userId);
    expect(hold.ttlSeconds).toBe(300);
    await client.db
      .update(schema.seatHolds)
      .set({ expiresAt: new Date(Date.now() + 90_000) })
      .where(eq(schema.seatHolds.id, hold.holdId));
    const again = await seats.createHold({ tripId, seatNo: '3' }, world.userId);
    expect(again.holdId).toBe(hold.holdId);
    for (const ttl of [
      again.ttlSeconds,
      (await seats.getSeatMap(tripId, world.userId)).hold.ttlSeconds,
    ]) {
      expect(ttl).toBeGreaterThan(80);
      expect(ttl).toBeLessThanOrEqual(90);
    }
  });

  it('puts the seat back on sale when a payment arrives after the hold expired', async () => {
    const tripId = await world.trip();
    const hold = await seats.createHold({ tripId, seatNo: '3' }, world.userId);
    const order = await checkout.createOrder(orderInput(tripId, '3', hold.holdId), world.userId);
    await client.db
      .update(schema.seatHolds)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.seatHolds.id, hold.holdId));
    await expect(checkout.processPayment(order.id, world.userId)).rejects.toMatchObject({
      status: 409,
    });
    expect(await seatStatus(tripId, '3')).toBe('available');
    await expect(
      seats.createHold({ tripId, seatNo: '3' }, world.otherUserId),
    ).resolves.toMatchObject({ seatNo: '3' });
  });

  it('heals a held seat that no longer has a live hold', async () => {
    const tripId = await world.trip();
    await client.db
      .update(schema.tripSeats)
      .set({ status: 'held' })
      .where(and(eq(schema.tripSeats.tripId, tripId), eq(schema.tripSeats.seatNo, '4')));
    const map = await seats.getSeatMap(tripId);
    expect(map.seats.find((seat: { seatNo: string }) => seat.seatNo === '4').status).toBe(
      'available',
    );
  });

  it('keeps one passenger from blocking the whole bus with holds', async () => {
    const tripId = await world.trip();
    for (const seatNo of ['1', '2', '3', '4', '5']) {
      await seats.createHold({ tripId, seatNo }, world.userId);
    }
    await expect(seats.createHold({ tripId, seatNo: '6' }, world.userId)).rejects.toMatchObject({
      status: 409,
      code: 'HOLD_LIMIT',
    });
    expect(await seatStatus(tripId, '6')).toBe('available');
    await expect(
      seats.createHold({ tripId, seatNo: '6' }, world.otherUserId),
    ).resolves.toMatchObject({ seatNo: '6' });
  });
});
