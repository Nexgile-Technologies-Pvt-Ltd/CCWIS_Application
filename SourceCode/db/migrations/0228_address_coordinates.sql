ALTER TABLE "person"."person_address" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "geocoded_address" text;--> statement-breakpoint
ALTER TABLE "person"."person_address" ADD COLUMN "geocoded_at" timestamp with time zone;
-- CCWIS Field mobile app, address coordinates (C19, MOB-GEO-02, MOB-GEO-03; reviewed): filled from
-- the platform address provider only when ADDRESS_GEOCODING is on; confidential addresses are never
-- sent. person.person_address keeps its grants, forced RLS and row audit. drizzle-kit was run on a
-- temporary copy of the migrations holding only the latest snapshot (0227).
