# Siirt Kurtalan Ekspres

The platform of a regional bus company: passengers buy a seat and follow their bus, drivers run the
trip from their phone, and the operations centre plans trips, buses and drivers.

## Architecture

A Turborepo-managed monorepo. The three web apps run on Next.js (App Router) and talk to
PostgreSQL/PostGIS through their own Route Handlers; they share one server layer.

### Apps

| Path                      | What it is                                                                                                     | Local address           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `apps/passenger-web`      | Passenger app (PWA): search, seat plan, demo payment, QR ticket, live map, alighting alerts                    | `http://localhost:3000` |
| `apps/driver-web`         | Driver app (PWA): stops, seat plan, who gets on and off, GPS sharing; marks made without signal are sent later | `http://localhost:3003` |
| `apps/admin-web`          | Operations centre: trips, driver accounts and assignments, tickets, live fleet, reports, change history        | `http://localhost:3002` |
| `apps/tracking-simulator` | Command-line stand-in for the driver's phone, for showing live tracking without a bus                          | –                       |
| `apps/api`                | NestJS API, kept only as a fallback until issue #73 is done; none of the screens need it                       | `http://localhost:3001` |

### Packages

- **`packages/database`**: Drizzle schema and migrations, and in `src/server` every business rule
  (sign-in, booking, tickets, tracking, trip planning) that the web apps share.
- **`packages/contracts`**: Shared TypeScript definitions and enums of the legacy API.
- **`packages/ui`**: React components.
- **`packages/eslint-config`**, **`packages/typescript-config`**: Shared tool configuration.

Rules that hold everywhere: times are stored in UTC and shown as Turkish time, money is stored in
kuruş, and seats, payments and tickets are guarded by PostgreSQL transactions and constraints.

## Development

### Prerequisites

- Node.js >= 22.0.0
- pnpm >= 9.15.4 (`corepack enable pnpm`)
- Docker Desktop or Docker Engine
- Docker Compose

### Setup

1. Install dependencies: `pnpm install`
2. Copy `.env.example` to `.env` (local only). Every app and script reads this one file.
3. Start local infrastructure: `pnpm infra:up`
4. Create the deterministic demo: `pnpm demo:reset`
5. Verify the demo data: `pnpm demo:verify`
6. Run development servers: `pnpm dev`. It builds the shared packages first; restart it after a change in
   `packages/`.

### Presentation Demo

`pnpm demo:reset` is a guarded, local-only reset. It applies idempotent migrations and recreates stable accounts, locations, a PostGIS route, a 41-seat coach, trips for tomorrow and the day after, a trip that is under way, and an active ticket. It is safe to rerun against the documented local database and refuses remote or production-like database targets.

Demo accounts:

| Role      | Email                      | Password    |
| --------- | -------------------------- | ----------- |
| Passenger | `yolcu@siirtkurtalan.demo` | `Demo123!`  |
| Admin     | `admin@siirtkurtalan.demo` | `Admin123!` |

The driver account (`sofor@siirtkurtalan.demo`) is in `packages/database/src/demo-constants.ts`.
These accounts are public knowledge: use them for the demo only, never on a system with real passengers.

Start the three web apps:

```bash
pnpm dev --filter=passenger-web --filter=admin-web --filter=driver-web
```

Open `http://localhost:3000`, sign in as the demo passenger, search tomorrow's Siirt → Diyarbakır service, select a seat, complete the simulated payment, and open the issued ticket.

For live tracking, start the simulator in another terminal:

```bash
pnpm tracking:simulate
```

It drives the trip that is under way along its route, in fast motion, through the same server code as a driver's phone. Open the active ticket from **Biletlerim** and choose **Canlı izle**: the bus moves, the distance to the stop shrinks, and the 5 km and 1 km alerts appear about three minutes later. The live fleet in the operations centre shows the same bus. Without `ABLY_API_KEY` an open map asks for the position every 15 seconds; with it, positions arrive every two seconds. `SIMULATOR_START_PERCENT=94` starts just before the alerts. Alerts are sent once per ticket, so run `pnpm demo:reset` before the next presentation. The simulator refuses remote databases, because invented positions must never reach real passengers.

The operations centre is served at `http://localhost:3002`. Sign in with the local demo admin account to plan trips, manage drivers, and inspect tickets, reports and the live fleet.

The driver app is served at `http://localhost:3003` and is made for a phone-sized window. Tomorrow's 14:00 trip has passengers getting on and off at every stop.

### Critical E2E Gate

With PostgreSQL/PostGIS and Redis running, build once and run the deterministic Playwright gate:

```bash
pnpm test:e2e:install
pnpm build
pnpm test:e2e
```

The runner resets and verifies the local demo state, starts the production builds, and walks through the passenger, admin and driver journeys: buying a ticket, planning and cancelling a trip, the driver's day, GPS, alighting alerts and the simulated trip of the presentation. Every server journey runs with the legacy API unreachable, and the runner always stops the exact processes it started.
`pnpm test:e2e:full` performs the build and gate together; `pnpm test:e2e:headed` uses a visible browser for local diagnosis.

### Legacy API

`pnpm dev --filter=api` serves it at `http://localhost:3001/api/v1`, with Swagger at `http://localhost:3001/api/docs`. With it running, `pnpm demo:journey` verifies login → hold → order → payment → ticket → QR through its HTTP endpoints. It reads live positions from Redis; `pnpm tracking:reset` clears only those.

### Local Database

The local Postgres database runs on port `5432` mapped to `127.0.0.1`.

- **Start**: `pnpm infra:up`
- **Stop**: `pnpm infra:down`
- **Logs**: `pnpm infra:logs`
- **Reset**: `pnpm infra:reset` _(WARNING: Destructive. Removes local volume)_

#### Database Migrations

- `pnpm db:generate`: Generate migrations based on schema changes.
- `pnpm db:migrate`: Apply migrations to the database.
- `pnpm db:check`: Check migration consistency.
- `pnpm db:verify`: Validate Postgres and PostGIS connection.
- `pnpm db:test:integration`: Run the business rules against PostgreSQL. Tests write and delete rows, so use a local database.

### Troubleshooting

- **Docker not running**: Verify Docker Desktop is started.
- **Port already in use**: Ensure port 5432 is free.
- **Unhealthy container**: Check logs via `pnpm infra:logs`.
- **Missing DATABASE_URL**: Make sure `.env` is created from `.env.example`.
- **Authentication configuration**: Set a unique `JWT_SECRET` of at least 32 characters outside local development. Production startup rejects a missing secret.
- **Migration/PostGIS failure**: Reset via `pnpm infra:reset` and `infra:up` then retry `db:migrate`.
