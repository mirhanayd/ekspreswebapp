-- Screens open with a passenger's tickets, a trip's passengers, a day's trips or a route's stops.
-- Those columns had no index, so every one of these lists read the whole table.
CREATE INDEX IF NOT EXISTS "tickets_user_idx" ON "tickets" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_trip_idx" ON "tickets" ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_trip_idx" ON "orders" ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payments_paid_at_idx" ON "payments" ("paid_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trips_departure_idx" ON "trips" ("departure_time");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trips_bus_departure_idx" ON "trips" ("bus_id", "departure_time");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "route_stops_route_order_idx" ON "route_stops" ("route_id", "stop_order");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "seat_holds_user_active_idx" ON "seat_holds" ("user_id") WHERE "status" = 'active';
--> statement-breakpoint
-- Not unique: accounts registered before e-mails were stored in lower case may differ only in case.
CREATE INDEX IF NOT EXISTS "users_email_lower_idx" ON "users" (lower("email"));
--> statement-breakpoint
-- Counts sign-in attempts. Keys are keyed hashes, so no e-mail or IP address is stored readably.
CREATE TABLE IF NOT EXISTS "auth_throttle" (
  "key" text PRIMARY KEY NOT NULL,
  "attempts" integer DEFAULT 1 NOT NULL,
  "window_started_at" timestamp with time zone DEFAULT now() NOT NULL
);
