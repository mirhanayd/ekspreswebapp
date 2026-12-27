import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import * as schema from '../src/schema/index.js';
import { createAdminService } from '../src/server/admin-service.js';
import { shiftOperationsDay } from '../src/server/operations-time.js';
import { createTripAdminService } from '../src/server/trip-admin-service.js';
import {
  createBookingWorld,
  createIsolatedClient,
  type BookingWorld,
  type TestClient,
} from './helpers/booking-fixture.js';

describe('admin reads against PostgreSQL', () => {
  let client: TestClient;
  let world: BookingWorld;
  let admin: ReturnType<typeof createAdminService>;

  beforeAll(() => {
    client = createIsolatedClient();
    admin = createAdminService(() => client.db);
  });
  beforeEach(async () => {
    world = await createBookingWorld(client);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await world.cleanup();
  });
  afterAll(async () => {
    await client.close();
  });

  /** A paid ticket whose sale is recorded at a chosen instant. */
  async function sell(tripId: string, seatNo: string, soldAt: Date, amountMinor = 45000) {
    const ticket = await world.ticket(tripId, seatNo);
    await client.db
      .update(schema.tickets)
      .set({ issuedAt: soldAt })
      .where(eq(schema.tickets.id, ticket.id));
    await client.db
      .update(schema.payments)
      .set({ amountMinor, paidAt: soldAt })
      .where(eq(schema.payments.orderId, ticket.orderId));
    return ticket;
  }
  const sales = async (day: string) =>
    (await admin.getReports()).dailySales.find((item) => item.date === day);

  it('counts a sale just after Turkish midnight on the new day', async () => {
    // 2031-05-11 01:30 in Türkiye is still 10 May in UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2031-05-10T22:30:00.000Z') });
    const tripId = await world.trip();
    await sell(tripId, '1', new Date('2031-05-10T20:30:00.000Z')); // 10 May 23:30
    await sell(tripId, '2', new Date('2031-05-10T21:15:00.000Z')); // 11 May 00:15

    expect((await admin.getOverview()).ticketsToday).toBe(1);
    expect(await sales('2031-05-10')).toMatchObject({ tickets: 1, revenueMinor: 45000 });
    expect(await sales('2031-05-11')).toMatchObject({ tickets: 1, revenueMinor: 45000 });
  });

  it('reports every one of the last 14 days, days without a sale included', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2031-05-10T09:00:00.000Z') });
    const tripId = await world.trip();
    await sell(tripId, '1', new Date('2031-04-27T09:00:00.000Z'));
    await sell(tripId, '2', new Date('2031-04-26T09:00:00.000Z'));
    const { dailySales } = await admin.getReports();
    expect(dailySales.map((day) => day.date)).toEqual(
      Array.from({ length: 14 }, (_, index) => shiftOperationsDay('2031-05-10', -index)),
    );
    expect(dailySales.at(-1)).toEqual({ date: '2031-04-27', tickets: 1, revenueMinor: 45000 });
    expect(dailySales[0]).toEqual({ date: '2031-05-10', tickets: 0, revenueMinor: 0 });
  });

  it('leaves a cancelled trip out of revenue, sales and occupancy', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2031-05-10T09:00:00.000Z') });
    const tripId = await world.trip({ departure: new Date('2031-05-12T09:00:00.000Z') });
    await sell(tripId, '1', new Date('2031-05-10T08:00:00.000Z'));
    // One snapshot for both readings, because other test files sell tickets in the same database.
    await client.db.transaction(
      async (tx) => {
        const inSnapshot = createAdminService(() => tx as unknown as TestClient['db']);
        const read = async () => ({
          overview: await inSnapshot.getOverview(),
          reports: await inSnapshot.getReports(),
        });
        const before = await read();
        await createTripAdminService(() => tx as unknown as TestClient['db']).cancelTrip(
          world.adminId,
          tripId,
          { reason: 'Araç arızası' },
        );
        const after = await read();
        expect(after.overview.revenueMinor).toBe(before.overview.revenueMinor - 45000);
        expect(after.overview.ticketsToday).toBe(before.overview.ticketsToday - 1);
        expect(before.reports.dailySales[0]).toMatchObject({ tickets: 1, revenueMinor: 45000 });
        expect(after.reports.dailySales[0]).toMatchObject({ tickets: 0, revenueMinor: 0 });
        expect(after.reports.occupancy.seats).toBe(before.reports.occupancy.seats - 7);
      },
      { isolationLevel: 'repeatable read' },
    );
  });

  it('adds up more revenue than a 32-bit number holds', async () => {
    const day = '2031-06-10';
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T09:00:00.000Z`) });
    const tripId = await world.trip();
    for (const seatNo of ['1', '2']) {
      await sell(tripId, seatNo, new Date(`${day}T08:00:00.000Z`), 2_000_000_000);
    }
    expect(await sales(day)).toMatchObject({ tickets: 2, revenueMinor: 4_000_000_000 });
  });

  it('finds a ticket by number, passenger, e-mail, order or plate, and filters by status', async () => {
    const tripId = await world.trip();
    const [first, second] = [await world.ticket(tripId, '1'), await world.ticket(tripId, '2')];
    await client.db
      .update(schema.tickets)
      .set({ status: 'cancelled' })
      .where(eq(schema.tickets.id, second.id));
    const [{ email }] = await client.db
      .select({ email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.id, world.userId));
    const ids = async (filter: Parameters<typeof admin.getTickets>[0]) =>
      (await admin.getTickets(filter)).map((item: { id: string }) => item.id).sort();

    expect(await ids({ query: first.ticketNo.toLowerCase() })).toEqual([first.id]);
    expect(await ids({ query: `  ${email.toUpperCase()} ` })).toEqual([first.id, second.id].sort());
    expect(await ids({ query: email, status: 'cancelled' })).toEqual([second.id]);
    expect(await ids({ tripId, status: 'active' })).toEqual([first.id]);
    // Characters with a meaning in LIKE are searched for as they are.
    expect(await ids({ tripId, query: '%' })).toEqual([]);
    await expect(admin.getTickets({ status: 'x' })).rejects.toMatchObject({ status: 400 });
    await expect(admin.getTickets({ tripId: 'x' })).rejects.toMatchObject({ status: 400 });
  });

  it('counts occupied seats, not tickets, when a seat is sold for two legs', async () => {
    const tripId = await world.trip();
    await world.ticket(tripId, '1', { from: 1, to: 2 });
    await world.ticket(tripId, '1', { from: 2, to: 3 });
    const { trips, routes } = await admin.getTransport();
    expect(trips.find((trip: { id: string }) => trip.id === tripId)).toMatchObject({
      soldSeats: 1,
      totalSeats: 7,
    });
    expect(routes.find((route: { id: string }) => route.id === world.routeId)).toMatchObject({
      durationMinutes: 90,
    });
  });

  it('says which buses are on the road', async () => {
    const spare = await world.bus();
    await world.trip({ status: 'in_transit', departsInHours: -1 });
    const { buses } = await admin.getTransport();
    const activeTrips = (id: string) =>
      buses.find((bus: { id: string }) => bus.id === id)?.activeTrips;
    expect([activeTrips(world.busId), activeTrips(spare)]).toEqual([1, 0]);
  });

  it('lists upcoming trips and the last month, not the whole past', async () => {
    const [old, recent, upcoming] = [
      await world.trip({ departsInHours: -24 * 40, status: 'completed' }),
      await world.trip({ departsInHours: -24 * 20, status: 'completed' }),
      await world.trip({ departsInHours: 24 * 90 }),
    ];
    const { trips } = await admin.getTransport();
    const listed = new Set(trips.map((trip: { id: string }) => trip.id));
    expect([listed.has(old), listed.has(recent), listed.has(upcoming)]).toEqual([
      false,
      true,
      true,
    ]);
  });
});
