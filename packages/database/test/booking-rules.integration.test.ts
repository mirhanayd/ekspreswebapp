import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import * as schema from '../src/schema/index.js';
import { createCheckoutService } from '../src/server/checkout-service.js';
import { createSeatService } from '../src/server/seat-service.js';
import { createTicketService } from '../src/server/ticket-service.js';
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
    expect(wallet.past.map((ticket) => ticket.tripId).sort()).toEqual([finished, missed].sort());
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
