import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import * as dotenv from 'dotenv';
import { join } from 'path';
import { Pool, type PoolClient } from './pg-pool.js';
import { DEMO_CREDENTIALS, DEMO_IDS, demoUuid } from './demo-constants.js';
import { COACH_SEAT_COUNT, createCoachSeatLayout } from './seat-layout.js';
import { operationsDay, operationsInstant, shiftOperationsDay } from './server/operations-time.js';

dotenv.config({ path: join(process.cwd(), '../../.env') });

const locations = [
  { id: DEMO_IDS.siirt, name: 'Siirt Terminali', longitude: 41.9419, latitude: 37.9274 },
  { id: DEMO_IDS.kurtalan, name: 'Kurtalan Otogarı', longitude: 41.7058, latitude: 37.9261 },
  { id: DEMO_IDS.batman, name: 'Batman Otogarı', longitude: 41.1322, latitude: 37.8812 },
  {
    id: DEMO_IDS.diyarbakir,
    name: 'Diyarbakır Şehirlerarası Terminali',
    longitude: 40.2189,
    latitude: 37.9144,
  },
];

const routeStops = [
  { locationId: DEMO_IDS.siirt, order: 1, minutes: 0 },
  { locationId: DEMO_IDS.kurtalan, order: 2, minutes: 30 },
  { locationId: DEMO_IDS.batman, order: 3, minutes: 90 },
  { locationId: DEMO_IDS.diyarbakir, order: 4, minutes: 180 },
];

function assertLocalDemoDatabase(connectionString: string) {
  const url = new URL(connectionString);
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  const databaseName = url.pathname.replace(/^\//, '').toLowerCase();
  if (!localHosts.has(url.hostname) || databaseName.includes('prod')) {
    throw new Error(
      'SAFETY GUARD: demo reset is allowed only for a local non-production database.',
    );
  }
}

/** A Turkish timetable hour `dayOffset` days from today, whatever zone the seed runs in. */
function dateAt(dayOffset: number, time: string) {
  return operationsInstant(shiftOperationsDay(operationsDay(), dayOffset), time) as Date;
}

async function insertUsers(client: PoolClient) {
  const passengerHash = await bcrypt.hash(DEMO_CREDENTIALS.passenger.password, 10);
  const adminHash = await bcrypt.hash(DEMO_CREDENTIALS.admin.password, 10);
  const driverHash = await bcrypt.hash(DEMO_CREDENTIALS.driver.password, 10);
  await client.query(
    `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
     VALUES ($1, $2, $3, 'Demo', 'Yolcu', 'passenger'),
            ($4, $5, $6, 'Demo', 'Yönetici', 'admin'),
            ($7, $8, $9, 'Mehmet', 'Kaya', 'driver')`,
    [
      DEMO_IDS.passenger,
      DEMO_CREDENTIALS.passenger.email,
      passengerHash,
      DEMO_IDS.admin,
      DEMO_CREDENTIALS.admin.email,
      adminHash,
      DEMO_IDS.driver,
      DEMO_CREDENTIALS.driver.email,
      driverHash,
    ],
  );
}

async function insertTransport(client: PoolClient) {
  for (const location of locations) {
    await client.query(
      `INSERT INTO locations (id, name, type, coordinates)
       VALUES ($1, $2, 'terminal', ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
      [location.id, location.name, location.longitude, location.latitude],
    );
  }

  const lineString = `LINESTRING(${locations
    .map((location) => `${location.longitude} ${location.latitude}`)
    .join(', ')})`;
  await client.query(
    `INSERT INTO routes (id, name, origin_id, destination_id, geometry)
     VALUES ($1, 'Siirt - Diyarbakır Ekspres', $2, $3, ST_GeomFromText($4, 4326))`,
    [DEMO_IDS.route, DEMO_IDS.siirt, DEMO_IDS.diyarbakir, lineString],
  );
  for (const stop of routeStops) {
    await client.query(
      `INSERT INTO route_stops (id, route_id, location_id, stop_order, estimated_minutes_from_start)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        demoUuid(`route-stop:${stop.order}`),
        DEMO_IDS.route,
        stop.locationId,
        stop.order,
        stop.minutes,
      ],
    );
  }

  const seatLayout = createCoachSeatLayout();
  await client.query(
    `INSERT INTO buses (id, plate_number, model, seat_layout, total_seats)
     VALUES ($1, '56 SKE 01', 'Mercedes-Benz Travego 15 SHD', $2::jsonb, 41)`,
    [DEMO_IDS.bus, JSON.stringify(seatLayout)],
  );

  const now = new Date();
  const trips = [
    {
      id: DEMO_IDS.morningTrip,
      departure: dateAt(1, '09:00'),
      arrival: dateAt(1, '12:00'),
      status: 'scheduled',
    },
    {
      id: DEMO_IDS.afternoonTrip,
      departure: dateAt(1, '14:00'),
      arrival: dateAt(1, '17:00'),
      status: 'scheduled',
    },
    {
      id: DEMO_IDS.followingTrip,
      departure: dateAt(2, '09:00'),
      arrival: dateAt(2, '12:00'),
      status: 'scheduled',
    },
    {
      id: DEMO_IDS.liveTrip,
      departure: new Date(now.getTime() - 30 * 60 * 1000),
      arrival: new Date(now.getTime() + 150 * 60 * 1000),
      status: 'in_transit',
    },
  ];
  for (const trip of trips) {
    await client.query(
      `INSERT INTO trips (id, route_id, bus_id, departure_time, arrival_time, status, base_price)
       VALUES ($1, $2, $3, $4, $5, $6, 450)`,
      [trip.id, DEMO_IDS.route, DEMO_IDS.bus, trip.departure, trip.arrival, trip.status],
    );
    await client.query(`INSERT INTO trip_drivers (id, trip_id, driver_id) VALUES ($1, $2, $3)`, [
      demoUuid(`trip-driver:${trip.id}`),
      trip.id,
      DEMO_IDS.driver,
    ]);

    for (let seatNo = 1; seatNo <= COACH_SEAT_COUNT; seatNo++) {
      const purchased = trip.id === DEMO_IDS.liveTrip && seatNo === 1;
      await client.query(
        `INSERT INTO trip_seats (id, trip_id, seat_no, seat_type, price_minor, status, version)
         VALUES ($1, $2, $3, 'standard', 45000, $4, 1)`,
        [
          demoUuid(`trip-seat:${trip.id}:${seatNo}`),
          trip.id,
          String(seatNo),
          purchased ? 'purchased' : 'available',
        ],
      );
    }
  }
}

async function insertActiveTicketScenario(client: PoolClient) {
  const tripSeatId = demoUuid(`trip-seat:${DEMO_IDS.liveTrip}:1`);
  const consumedHoldId = demoUuid('hold:active-ticket');
  await client.query(
    `INSERT INTO seat_holds (id, trip_seat_id, user_id, status, expires_at, released_at)
     VALUES ($1, $2, $3, 'consumed', now() - interval '5 minutes', now() - interval '5 minutes')`,
    [consumedHoldId, tripSeatId, DEMO_IDS.passenger],
  );
  await client.query(
    `INSERT INTO orders
       (id, order_no, user_id, trip_id, trip_seat_id, boarding_location_id, alighting_location_id,
        status, total_minor, currency, idempotency_key, passenger_first_name, passenger_last_name,
        passenger_phone, passenger_email, expires_at)
     VALUES ($1, 'SKE-DEMO-AKTIF', $2, $3, $4, $5, $6, 'paid', 45000, 'TRY', $7,
             'Demo', 'Yolcu', '0555 000 56 56', $8, now() + interval '1 day')`,
    [
      DEMO_IDS.activeOrder,
      DEMO_IDS.passenger,
      DEMO_IDS.liveTrip,
      tripSeatId,
      DEMO_IDS.siirt,
      DEMO_IDS.diyarbakir,
      demoUuid('idempotency:active-ticket'),
      DEMO_CREDENTIALS.passenger.email,
    ],
  );
  await client.query(
    `INSERT INTO payments
       (id, order_id, provider, provider_payment_id, status, amount_minor, currency, paid_at)
     VALUES ($1, $2, 'demo', 'demo_seed_active_ticket', 'success', 45000, 'TRY', now())`,
    [DEMO_IDS.activePayment, DEMO_IDS.activeOrder],
  );
  await client.query(
    `INSERT INTO tickets
       (id, ticket_no, user_id, trip_id, trip_seat_id, order_id, status, qr_token_hash)
     VALUES ($1, 'TKT-DEMO-AKTIF', $2, $3, $4, $5, 'active', $6)`,
    [
      DEMO_IDS.activeTicket,
      DEMO_IDS.passenger,
      DEMO_IDS.liveTrip,
      tripSeatId,
      DEMO_IDS.activeOrder,
      DEMO_IDS.activeQrTokenHash,
    ],
  );
  await client.query(
    `INSERT INTO passenger_boarding (id, ticket_id, status)
     VALUES ($1, $2, 'pending')`,
    [demoUuid('boarding:active-ticket'), DEMO_IDS.activeTicket],
  );
}

/**
 * Passengers on the 14:00 Siirt → Diyarbakır run who get on and off at Kurtalan and Batman. Seats
 * 17, 25, 32 and 34 change hands. Legs are route stop orders; a separate account owns these
 * tickets so the demo passenger's wallet stays as it was.
 */
const STOP_ORDERS = [
  { first: 'Emre', last: 'Güler', seat: 17, from: 1, to: 2 },
  { first: 'Nurettin', last: 'Şahin', seat: 17, from: 2, to: 4 },
  { first: 'Fatma', last: 'Güneş', seat: 32, from: 1, to: 2 },
  { first: 'Abdullah', last: 'Tekin', seat: 32, from: 2, to: 4 },
  { first: 'Rojda', last: 'Aslan', seat: 25, from: 1, to: 3 },
  { first: 'Baran', last: 'Yıldırım', seat: 25, from: 3, to: 4 },
  { first: 'Ayşe', last: 'Kılıç', seat: 34, from: 1, to: 3 },
  { first: 'Dilan', last: 'Kaya', seat: 34, from: 3, to: 4 },
  { first: 'Mehmet', last: 'Demir', seat: 6, from: 1, to: 3 },
  { first: 'Serkan', last: 'Öztürk', seat: 29, from: 2, to: 3 },
  { first: 'Berivan', last: 'Acar', seat: 37, from: 2, to: 4 },
  { first: 'Halil', last: 'Çelik', seat: 9, from: 3, to: 4 },
  { first: 'Mustafa', last: 'Arslan', seat: 1, from: 1, to: 4 },
  { first: 'Elif', last: 'Doğan', seat: 3, from: 1, to: 4 },
];

async function insertStopScenario(client: PoolClient) {
  const locationAt = (order: number) =>
    routeStops.find((stop) => stop.order === order)?.locationId as string;
  // '!' is not a bcrypt hash, so nobody can sign in to this account.
  await client.query(
    `INSERT INTO users (id, email, password_hash, first_name, last_name, role)
     VALUES ($1, 'durak-yolculari@siirtkurtalan.demo', '!', 'Durak', 'Yolcuları', 'passenger')`,
    [DEMO_IDS.stopPassengers],
  );

  for (const [index, passenger] of STOP_ORDERS.entries()) {
    const key = `stop-scenario:${index}`;
    const orderId = demoUuid(`order:${key}`);
    const ticketId = demoUuid(`ticket:${key}`);
    const tripSeatId = demoUuid(`trip-seat:${DEMO_IDS.afternoonTrip}:${passenger.seat}`);
    const suffix = String(index + 1).padStart(2, '0');
    await client.query(`UPDATE trip_seats SET status = 'purchased' WHERE id = $1`, [tripSeatId]);
    await client.query(
      `INSERT INTO orders
         (id, order_no, user_id, trip_id, trip_seat_id, boarding_location_id, alighting_location_id,
          status, total_minor, currency, idempotency_key, passenger_first_name, passenger_last_name,
          passenger_phone, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'paid', 45000, 'TRY', $8, $9, $10, $11,
               now() + interval '1 day')`,
      [
        orderId,
        `SKE-DEMO-DURAK-${suffix}`,
        DEMO_IDS.stopPassengers,
        DEMO_IDS.afternoonTrip,
        tripSeatId,
        locationAt(passenger.from),
        locationAt(passenger.to),
        demoUuid(`idempotency:${key}`),
        passenger.first,
        passenger.last,
        `0555 000 70 ${suffix}`,
      ],
    );
    await client.query(
      `INSERT INTO payments
         (id, order_id, provider, provider_payment_id, status, amount_minor, currency, paid_at)
       VALUES ($1, $2, 'demo', $3, 'success', 45000, 'TRY', now())`,
      [demoUuid(`payment:${key}`), orderId, `demo_seed_stop_${suffix}`],
    );
    await client.query(
      `INSERT INTO tickets
         (id, ticket_no, user_id, trip_id, trip_seat_id, order_id, leg_from, leg_to, status,
          qr_token_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9)`,
      [
        ticketId,
        `TKT-DEMO-DURAK-${suffix}`,
        DEMO_IDS.stopPassengers,
        DEMO_IDS.afternoonTrip,
        tripSeatId,
        orderId,
        passenger.from,
        passenger.to,
        createHash('sha256').update(key).digest('hex'),
      ],
    );
    await client.query(
      `INSERT INTO passenger_boarding (id, ticket_id, status) VALUES ($1, $2, 'pending')`,
      [demoUuid(`boarding:${key}`), ticketId],
    );
  }
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  assertLocalDemoDatabase(connectionString);

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      TRUNCATE TABLE
        passenger_boarding, trip_drivers, tickets, payments, orders, seat_holds, trip_seats, trips,
        buses, route_stops, routes, locations, users
      RESTART IDENTITY CASCADE
    `);
    await insertUsers(client);
    await insertTransport(client);
    await insertActiveTicketScenario(client);
    await insertStopScenario(client);
    await client.query('COMMIT');
    console.log(
      'Demo reset complete: passenger, admin, driver, trips, seats, ticket and assignments ready.',
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
