import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import * as schema from '../src/schema/index.js';
import { createAuditService } from '../src/server/audit-service.js';
import { createCheckoutService } from '../src/server/checkout-service.js';
import { createDriverAdminService } from '../src/server/driver-admin-service.js';
import { operationsDay, shiftOperationsDay } from '../src/server/operations-time.js';
import { createSeatService } from '../src/server/seat-service.js';
import { createTicketService } from '../src/server/ticket-service.js';
import { createTransportService } from '../src/server/transport-service.js';
import { createTripAdminService } from '../src/server/trip-admin-service.js';
import {
  createBookingWorld,
  createIsolatedClient,
  type BookingWorld,
  type TestClient,
} from './helpers/booking-fixture.js';

describe('trip administration against PostgreSQL', () => {
  let client: TestClient;
  let world: BookingWorld;
  let admin: ReturnType<typeof createTripAdminService>;
  let seats: ReturnType<typeof createSeatService>;
  let checkout: ReturnType<typeof createCheckoutService>;
  const tomorrow = shiftOperationsDay(operationsDay(), 1);
  const passenger = { passengerFirstName: 'Ayşe', passengerLastName: 'Yılmaz' };

  beforeAll(() => {
    client = createIsolatedClient();
    admin = createTripAdminService(() => client.db);
    seats = createSeatService(() => client.db);
    checkout = createCheckoutService(() => client.db);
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

  const input = (change: Record<string, unknown> = {}) => ({
    routeId: world.routeId,
    busId: world.busId,
    day: tomorrow,
    time: '14:30',
    price: 450,
    ...change,
  });
  const create = async (change?: Record<string, unknown>) => {
    const { id } = await admin.createTrip(world.adminId, input(change));
    world.track(id);
    return id;
  };
  const tripRow = (id: string) =>
    client.db.query.trips.findFirst({ where: eq(schema.trips.id, id), with: { seats: true } });
  const lastAudit = async (id: string) =>
    (
      await client.db
        .select()
        .from(schema.adminAuditLog)
        .where(and(eq(schema.adminAuditLog.entity, 'trip'), eq(schema.adminAuditLog.entityId, id)))
        .orderBy(desc(schema.adminAuditLog.createdAt))
    )[0];
  const order = async (tripId: string, seatNo: string, change: Record<string, unknown> = {}) => {
    const hold = await seats.createHold({ tripId, seatNo }, world.userId);
    return checkout.createOrder(
      { tripId, seatNo, holdId: hold.holdId, ...passenger, ...change },
      world.userId,
    );
  };

  it('opens a trip on the Turkish clock, with a seat for every place on the bus', async () => {
    const id = await create();
    const trip = await tripRow(id);
    expect(trip?.departureTime.toISOString()).toBe(`${tomorrow}T11:30:00.000Z`);
    // The last stop of the test route is 90 minutes from the first.
    expect(trip?.arrivalTime.toISOString()).toBe(`${tomorrow}T13:00:00.000Z`);
    expect(trip).toMatchObject({ status: 'scheduled', basePrice: 450 });
    expect(trip?.seats.map((seat) => seat.seatNo).sort()).toEqual([...'1234567']);
    expect(trip?.seats.every((seat) => seat.priceMinor === 45000)).toBe(true);
    expect(await lastAudit(id)).toMatchObject({ actorId: world.adminId, action: 'create' });

    const listed = await createTransportService(() => client.db).getTrips({
      date: tomorrow,
      originId: world.stopIds[0],
      destinationId: world.stopIds[2],
    });
    expect(listed.map((item) => [item.trip.id, item.availableSeats])).toEqual([[id, 7]]);
  });

  it.each([
    [{ day: '2020-01-01' }, 422],
    [{ day: '2999-01-01' }, 422],
    [{ day: '2031-02-30' }, 422],
    [{ time: '25:00' }, 422],
    [{ price: 0 }, 422],
    [{ price: '450' }, 422],
    [{ price: 12.345 }, 422],
    [{ routeId: 'x' }, 422],
    [{ routeId: randomUUID() }, 404],
    [{ busId: randomUUID() }, 404],
  ])('refuses a trip that cannot run: %j', async (change, status) => {
    await expect(admin.createTrip(world.adminId, input(change))).rejects.toMatchObject({ status });
  });

  it('never puts one bus on two trips at a time, even for simultaneous requests', async () => {
    const attempts = await Promise.allSettled([
      admin.createTrip(world.adminId, input()),
      admin.createTrip(world.adminId, input({ time: '15:00' })),
    ]);
    const opened = attempts.filter((item) => item.status === 'fulfilled');
    for (const item of opened) world.track(item.value.id);
    expect(opened).toHaveLength(1);
    const refused = attempts.find((item) => item.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ status: 409, code: 'TRIP_OVERLAP' });
    await expect(create({ time: '16:00' })).resolves.toBeDefined();
  });

  it('changes the price of unsold seats and never charges a passenger more than they saw', async () => {
    const id = await create();
    await checkout.processPayment((await order(id, '1')).id, world.userId);
    const pending = await order(id, '2', { expectedTotalMinor: 45000 });

    await admin.updateTrip(world.adminId, id, { price: 525.5 });
    const trip = await tripRow(id);
    expect(trip?.basePrice).toBe(525.5);
    const price = (seatNo: string) =>
      trip?.seats.find((seat) => seat.seatNo === seatNo)?.priceMinor;
    expect([price('1'), price('2'), price('3')]).toEqual([45000, 52550, 52550]);
    expect(await lastAudit(id)).toMatchObject({
      action: 'update',
      before: { price: '450' },
      after: { price: '525.5' },
    });

    // An order the passenger confirmed keeps its price; a new one at the old price is refused.
    expect((await checkout.processPayment(pending.id, world.userId)).payment.amountMinor).toBe(
      45000,
    );
    await expect(order(id, '3', { expectedTotalMinor: 45000 })).rejects.toMatchObject({
      status: 409,
      code: 'PRICE_CHANGED',
    });
    expect((await order(id, '3', { expectedTotalMinor: 52550 })).totalMinor).toBe(52550);
  });

  it('moves a trip only while nobody has a ticket for it', async () => {
    const id = await create();
    await admin.updateTrip(world.adminId, id, { day: tomorrow, time: '18:15' });
    expect((await tripRow(id))?.departureTime.toISOString()).toBe(`${tomorrow}T15:15:00.000Z`);
    expect((await tripRow(id))?.arrivalTime.toISOString()).toBe(`${tomorrow}T16:45:00.000Z`);

    const other = await create({ time: '10:00' });
    await expect(
      admin.updateTrip(world.adminId, other, { day: tomorrow, time: '18:30' }),
    ).rejects.toMatchObject({ status: 409, code: 'TRIP_OVERLAP' });

    await world.ticket(id, '1');
    await expect(
      admin.updateTrip(world.adminId, id, { day: tomorrow, time: '19:00' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(admin.updateTrip(world.adminId, id, { price: 300 })).resolves.toBeDefined();
    await expect(admin.updateTrip(world.adminId, id, {})).rejects.toMatchObject({ status: 422 });
  });

  it('does not move a trip onto another one of the same driver', async () => {
    const drivers = createDriverAdminService(() => client.db);
    const morning = await create({ time: '10:00' });
    const evening = await create({ time: '18:15', busId: await world.bus() });
    for (const id of [morning, evening]) await drivers.assign(world.adminId, id, world.driverId);

    await expect(
      admin.updateTrip(world.adminId, morning, { day: tomorrow, time: '18:30' }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'TRIP_OVERLAP',
      details: { conflictTripId: evening, kind: 'driver' },
    });
    expect((await tripRow(morning))?.departureTime.toISOString()).toBe(`${tomorrow}T07:00:00.000Z`);
    await expect(
      admin.updateTrip(world.adminId, morning, { day: tomorrow, time: '12:00' }),
    ).resolves.toMatchObject({ unchanged: false });
  });

  it('puts another bus on a trip that already has passengers, if every seat exists on it', async () => {
    const id = await create();
    await world.ticket(id, '3');
    const spare = await world.bus();
    await admin.updateTrip(world.adminId, id, { busId: spare });
    expect((await tripRow(id))?.busId).toBe(spare);
    expect(await lastAudit(id)).toMatchObject({ action: 'update' });

    const smaller = await world.bus(['1', '2']);
    await expect(admin.updateTrip(world.adminId, id, { busId: smaller })).rejects.toMatchObject({
      status: 409,
    });
    // The first bus is free again, the spare is not.
    await expect(create({ time: '14:45' })).resolves.toBeDefined();
    await expect(create({ time: '14:45', busId: spare })).rejects.toMatchObject({
      code: 'TRIP_OVERLAP',
    });
  });

  it('cancels a trip with its tickets, orders and holds, and says what to refund', async () => {
    const id = await create();
    const paid = await order(id, '1');
    const { ticket } = await checkout.processPayment(paid.id, world.userId);
    const unpaid = await order(id, '2');
    await seats.createHold({ tripId: id, seatNo: '3' }, world.otherUserId);

    await expect(admin.cancelTrip(world.adminId, id, { reason: ' ' })).rejects.toMatchObject({
      status: 422,
    });
    await expect(admin.cancelTrip(world.adminId, id, { reason: 'Araç arızası' })).resolves.toEqual({
      cancelledTickets: 1,
      refundMinor: 45000,
      unchanged: false,
    });

    const trip = await tripRow(id);
    expect(trip?.status).toBe('cancelled');
    expect(trip?.seats.every((seat) => seat.status === 'available')).toBe(true);
    const wallet = await createTicketService(() => client.db).getMyTickets(world.userId);
    expect(wallet.cancelled.map((item) => item.id)).toEqual([ticket.id]);
    expect(wallet.active).toEqual([]);
    await expect(checkout.processPayment(unpaid.id, world.userId)).rejects.toMatchObject({
      status: 409,
    });
    await expect(order(id, '4')).rejects.toMatchObject({ status: 409, code: 'TRIP_CLOSED' });
    expect(await lastAudit(id)).toMatchObject({
      action: 'cancel',
      reason: 'Araç arızası',
      after: { status: 'cancelled', tickets: '1', refundMinor: '45000' },
    });
    // A second click changes nothing and refunds nobody twice.
    await expect(admin.cancelTrip(world.adminId, id, { reason: 'Araç arızası' })).resolves.toEqual({
      cancelledTickets: 0,
      refundMinor: 0,
      unchanged: true,
    });
  });

  it('never leaves a paid ticket on a cancelled trip when both happen at once', async () => {
    const id = await create();
    const orders = await Promise.all(['1', '2', '3', '4'].map((seatNo) => order(id, seatNo)));
    await Promise.allSettled([
      ...orders.slice(0, 2).map((item) => checkout.processPayment(item.id, world.userId)),
      admin.cancelTrip(world.adminId, id, { reason: 'Hava koşulları' }),
      ...orders.slice(2).map((item) => checkout.processPayment(item.id, world.userId)),
    ]);
    expect((await tripRow(id))?.status).toBe('cancelled');
    const live = await client.db.query.tickets.findMany({
      where: and(eq(schema.tickets.tripId, id), eq(schema.tickets.status, 'active')),
    });
    expect(live).toEqual([]);
  });

  it('cancels and reprices trips while passengers look at seats whose hold ran out', async () => {
    const plan = Array.from({ length: 41 }, (_, index) => String(index + 1));
    const busId = await world.bus(plan);
    const results = await Promise.allSettled(
      ['06:00', '09:00', '12:00', '15:00'].map(async (time, index) => {
        const id = await create({ time, busId });
        // Left behind by holds that ran out; whoever opens the plan next puts the seats on sale.
        await client.db
          .update(schema.tripSeats)
          .set({ status: 'held' })
          .where(eq(schema.tripSeats.tripId, id));
        await Promise.all([
          index % 2
            ? admin.cancelTrip(world.adminId, id, { reason: 'Hava koşulları' })
            : admin.updateTrip(world.adminId, id, { price: 300 }),
          ...plan.slice(0, 4).map(() => seats.getSeatMap(id)),
        ]);
      }),
    );
    expect(results.map((result) => result.status)).toEqual(Array(4).fill('fulfilled'));
  });

  it('refuses to cancel a trip that is under way or over', async () => {
    for (const status of ['in_transit', 'completed']) {
      const id = await world.trip({ status, departsInHours: -1 });
      await expect(admin.cancelTrip(world.adminId, id, { reason: 'Deneme' })).rejects.toMatchObject(
        { status: 409 },
      );
    }
  });

  it('corrects a wrong driver step, with a reason on record', async () => {
    const id = await world.trip({ status: 'completed', departsInHours: -1 });
    await expect(
      admin.setTripStatus(world.adminId, id, { status: 'in_transit' }),
    ).rejects.toMatchObject({ status: 422 });
    await admin.setTripStatus(world.adminId, id, {
      status: 'in_transit',
      reason: 'Şoför yanlışlıkla bitirdi',
    });
    expect((await tripRow(id))?.status).toBe('in_transit');
    expect(await lastAudit(id)).toMatchObject({
      action: 'override_status',
      before: { status: 'completed' },
      after: { status: 'in_transit' },
      reason: 'Şoför yanlışlıkla bitirdi',
    });
    const cancelled = await world.trip({ status: 'cancelled' });
    await expect(
      admin.setTripStatus(world.adminId, cancelled, { status: 'scheduled', reason: 'Geri al' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      admin.setTripStatus(world.adminId, id, { status: 'cancelled', reason: 'Kestirme' }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('keeps a history that reads without looking up ids', async () => {
    const drivers = createDriverAdminService(() => client.db);
    const audit = createAuditService(() => client.db);
    const id = await create();
    await admin.updateTrip(world.adminId, id, { price: 500 });
    await drivers.assign(world.adminId, id, world.driverId);
    await drivers.unassign(world.adminId, id);
    await create({ time: '18:00' });

    const history = await audit.list({ tripId: id });
    expect(history.map((entry) => `${entry.entity} ${entry.action}`)).toEqual([
      'trip_driver unassign',
      'trip_driver assign',
      'trip update',
      'trip create',
    ]);
    expect(history[0]).toMatchObject({
      actor: 'Test Kullanıcı',
      subject: expect.stringMatching(/^Test /),
      departureTime: `${tomorrow}T11:30:00.000Z`,
      before: { driver: 'Test Kullanıcı' },
      after: { driver: null },
    });

    await drivers.setDriverActive(world.adminId, world.driverId, false);
    const latest = (await audit.list()).find((entry) => entry.entityId === world.driverId);
    expect(latest).toMatchObject({
      entity: 'driver',
      action: 'deactivate',
      subject: 'Test Kullanıcı',
      departureTime: null,
    });
    await expect(audit.list({ tripId: 'x' })).rejects.toMatchObject({ status: 400 });
  });
});
