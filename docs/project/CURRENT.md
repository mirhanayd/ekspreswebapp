# Current Project Status

## Verified Release Baseline

- Staging uses Vercel for the three web apps and Neon PostgreSQL/PostGIS for durable data.
- Every screen reads and writes through same-origin Route Handlers and the shared server layer in
  `packages/database/src/server`. No screen calls the NestJS API on Render any more; it stays available
  as a rollback until #73 removes it.
- The latest merged work is the staging field test (#112) and the driver map camera (#114).

## Current Phase

A quality pass over the whole product before the first test with a real operator. It lives on the branch
`claude/brave-knuth-m3dg39` and is not merged yet.

- **Time.** The database holds UTC on any machine; days, timetable hours and reports are Turkish.
- **Booking.** Seats are sold only until departure, at the price the passenger saw. Retries never pay
  twice, holds that ran out go back on sale, and one lock order (trip, order, seat, hold) rules out
  deadlocks.
- **Passenger app.** Search over 14 days, tickets that say when a trip is late, over or cancelled, a page
  that shows the ticket facts without a connection, live tracking without Ably or WebGL 2.
- **Driver app.** Marks made without signal are kept and sent later, "canlı" means that the server has the
  position, passengers nobody marked stay in sight, and a temporary password must be replaced first.
- **Operations centre.** Trips can be opened, changed, corrected and cancelled; a bus or driver is never
  planned twice at the same time; every change is on record with a name and a reason.
- **Sign-in.** Wrong passwords are limited per account and address (migration `0017`).
- **Presentation.** The simulator drives the bus through the same code as a driver's phone, so the map,
  the fleet and the 5 km / 1 km alerts work in a local demo.

Details and the deployment steps are in `docs/deployment/PRODUCTION.md`.

## Open Issues

- **#73** remaining: remove the `/api/passenger` compatibility proxy, NestJS, Redis and the Render
  resources, after the owner approves the removal.
- **#93** done in code: trip steps in order, live account and assignment checks on every request, contact
  data only while a trip is open, sign-in limit, tests for all of it. Remaining: a limit on GPS requests,
  a KVKK review, and removing the demo accounts from staging before real drivers join.
- **#94** done in code: refused clocks, late fixes that never move the bus back, retry without signal, last
  confirmed position on screen. Remaining: positions far off the route are not refused, Ably outages are
  only logged, and a locked phone stops sending (needs a native app or a GPS device in the bus).

## Next Gate

1. Run migration `0017` on Neon (**Staging Ops → migrate**, on this branch), then review and merge.
2. Confirm that `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `ABLY_API_KEY` are set on the
   passenger and driver Vercel projects.
3. Test on real phones with **Staging Ops → field-test-seed**: GPS in a moving vehicle, and a push at 5 km
   and 1 km with the app closed.
4. Decide on the campaigns: they are announced but not applied at checkout, and end on 31 December 2026.
5. Choose a payment provider before the first real sale; the payment is a demo.

## Known Limits

- Checkout sells whole trips only; a ticket keeps the full-route leg. Selling part of a route needs its own
  seat availability work.
- The driver's current stop is stored on the phone. After a reinstall or on another phone it is derived from
  the trip status and the last position.
- An administrator can cancel a trip with all its tickets, but not a single ticket.

## History

- #72 moved driver login, trips, passenger states and GPS ingestion from Render to Vercel and Neon.
- #76, #78, #80, #82, #84 and #86 did the same for passenger sign-in, search, seats, checkout, tickets and
  the admin panel; #88 replaced Socket.IO with ticket-scoped managed realtime.
- #96 added driver accounts and trip assignments to the admin panel.
- #106 rebuilt the passenger app and added alighting alerts: the driver's GPS ingest sends one Web Push each
  at 5 km and 1 km of road before the ticket's stop, with an in-app banner as fallback.
- #108 and #110 rebuilt the driver app around stops, the 41-seat plan and the road view, added the state
  `alighted`, and let a seat change hands at a stop.
