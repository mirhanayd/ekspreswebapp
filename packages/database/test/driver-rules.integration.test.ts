import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import * as schema from '../src/schema/index.js';
import * as driver from '../src/server/driver-backend.js';
import {
  createBookingWorld,
  createIsolatedClient,
  type BookingWorld,
  type TestClient,
} from './helpers/booking-fixture.js';

describe('driver rules against PostgreSQL', () => {
  let client: TestClient;
  let world: BookingWorld;

  beforeAll(() => {
    client = createIsolatedClient();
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

  const tripStatus = async (tripId: string) =>
    (await client.db.query.trips.findFirst({ where: eq(schema.trips.id, tripId) }))?.status;
  const fix = { longitude: 41.9, latitude: 37.9, speedKph: 60, headingDeg: 90 };
  const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

  it('moves a trip forward only, and repeats of the same step are harmless', async () => {
    const tripId = await world.trip();
    await world.assignDriver(tripId);
    const set = (status: 'scheduled' | 'boarding' | 'in_transit' | 'completed') =>
      driver.updateDriverTripStatus(world.driverId, tripId, status);

    await expect(set('completed')).rejects.toMatchObject({ status: 409 });
    expect(await tripStatus(tripId)).toBe('scheduled');
    await set('boarding');
    await expect(set('scheduled')).rejects.toMatchObject({ status: 409 });
    await set('in_transit');
    expect((await set('in_transit')).status).toBe('in_transit');
    await expect(set('boarding')).rejects.toMatchObject({ status: 409 });
    await set('completed');
    await expect(set('in_transit')).rejects.toMatchObject({ status: 409 });
    expect(await tripStatus(tripId)).toBe('completed');
  });

  it('keeps the first boarding time when the driver taps again or undoes an alighting', async () => {
    const tripId = await world.trip({ status: 'boarding' });
    await world.assignDriver(tripId);
    const ticket = await world.ticket(tripId, '3');
    const mark = (status: 'pending' | 'boarded' | 'alighted' | 'no_show') =>
      driver.updateDriverPassengerStatus(world.driverId, tripId, ticket.id, status);

    const first = (await mark('boarded')).boardedAt;
    expect(first).toBeInstanceOf(Date);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await mark('boarded')).boardedAt).toEqual(first);
    expect((await mark('alighted')).boardedAt).toEqual(first);
    expect((await mark('boarded')).boardedAt).toEqual(first);
    expect((await mark('no_show')).boardedAt).toBeNull();
  });

  it.each(['completed', 'cancelled'])('locks the passenger list of a %s trip', async (status) => {
    const tripId = await world.trip({ status });
    await world.assignDriver(tripId);
    const ticket = await world.ticket(tripId, '3');
    await expect(
      driver.updateDriverPassengerStatus(world.driverId, tripId, ticket.id, 'boarded'),
    ).rejects.toMatchObject({ status: 409 });
    const detail = await driver.getDriverTrip(world.driverId, tripId);
    expect(detail.manifest[0]?.phone).toBeNull();
  });

  it('shows a driver only the contact details needed on an open trip', async () => {
    const tripId = await world.trip();
    await world.assignDriver(tripId);
    await world.ticket(tripId, '3');
    const detail = await driver.getDriverTrip(world.driverId, tripId);
    expect(detail.manifest[0]?.phone).toBe('0555 000 00 00');
    expect(JSON.stringify(detail)).not.toContain('yolcu@example.test');
  });

  it('lists open and recent trips with their passenger counts, soonest first', async () => {
    const later = await world.trip({ departsInHours: 30 });
    const live = await world.trip({ departsInHours: -1, status: 'in_transit' });
    const yesterday = await world.trip({ departsInHours: -20, status: 'completed' });
    const lastWeek = await world.trip({ departsInHours: -170, status: 'completed' });
    const foreign = await world.trip({ departsInHours: 3 });
    for (const tripId of [later, live, yesterday, lastWeek]) await world.assignDriver(tripId);
    await world.assignDriver(foreign, world.otherDriverId);
    const tickets = [];
    for (const seatNo of ['1', '2', '3', '4']) tickets.push(await world.ticket(live, seatNo));
    for (const [index, status] of (['boarded', 'alighted', 'no_show'] as const).entries()) {
      await driver.updateDriverPassengerStatus(world.driverId, live, tickets[index]!.id, status);
    }

    const trips = await driver.listDriverTrips(world.driverId);
    expect(trips.map((trip) => trip.id)).toEqual([yesterday, live, later]);
    expect(trips[1]?.passengerSummary).toEqual({ total: 4, boarded: 2, noShow: 1 });
    expect(trips[2]?.passengerSummary).toEqual({ total: 0, boarded: 0, noShow: 0 });
    expect(trips[1]?.route.stops.map((stop) => stop.stopOrder)).toEqual([1, 2, 3]);
  });

  it('answers malformed ids as a client mistake', async () => {
    const tripId = await world.trip();
    await world.assignDriver(tripId);
    await expect(driver.getDriverTrip(world.driverId, 'not-a-uuid')).rejects.toMatchObject({
      status: 400,
    });
    await expect(driver.getDriverStop(world.driverId, tripId, 'durak')).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      driver.updateDriverPassengerStatus(world.driverId, tripId, 'bilet', 'boarded'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      driver.updateDriverPassengerStatus(world.driverId, tripId, randomUUID(), 'boarded'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it.each([
    ['from the future', 10],
    ['from yesterday', -60 * 25],
  ])('refuses a GPS fix %s', async (_label, minutes) => {
    const tripId = await world.trip({ status: 'in_transit', departsInHours: -1 });
    await world.assignDriver(tripId);
    await expect(
      driver.recordDriverLocation(world.driverId, tripId, {
        ...fix,
        recordedAt: minutesFromNow(minutes),
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await client.db.query.trackingPositions.findMany({
        where: eq(schema.trackingPositions.tripId, tripId),
      }),
    ).toEqual([]);
  });

  it('never lets a late GPS fix move the bus backwards', async () => {
    const tripId = await world.trip({ status: 'in_transit', departsInHours: -1 });
    await world.assignDriver(tripId);
    const send = (longitude: number, minutes: number) =>
      driver.recordDriverLocation(world.driverId, tripId, {
        ...fix,
        longitude,
        recordedAt: minutesFromNow(minutes),
      });
    expect((await send(41.5, -1)).live).toBe(true);
    expect((await send(41.9, -5)).live).toBe(false);
    const detail = await driver.getDriverTrip(world.driverId, tripId);
    expect(detail.latestPosition?.longitude).toBe(41.5);
  });
});
