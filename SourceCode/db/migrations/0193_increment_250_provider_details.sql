ALTER TABLE "provider"."provider_ref" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "organization_name" text;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "primary_worker" text;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "program_name" text;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "preferred" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "provider"."provider_ref" ADD COLUMN "kinship_child_person_ids" uuid[];--> statement-breakpoint
-- Increment 250 (reviewed, hand-written below this line; spec part B, B6; gap part A row 250).
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- Numbered 0193: 0186 to 0192 are reserved by increments in flight. The journal `when` is later than
-- every existing entry, so the migrator applies it after them whatever order they merge in.
-- The provider read model gains the Search Provider result columns and the Add Provider PLACEMENT
-- DETAILS (phone, organization name, primary worker / licensing coordinator, program name, preferred,
-- provider category) and the list of children approved for a kinship home. The provider product
-- sends them through the provider interface (PUT /provider/providers/by-external-id/:externalId).
-- No new table: provider_ref keeps its tenant isolation policy (0015), forced RLS and grants (0003)
-- and row audit (0143), which cover the new columns. None is masked: they are directory data of a
-- provider, and the kinship list holds person ids only. Existing rows get preferred = false and
-- nulls (not sent yet). The phone check repeats the forms engine's phone rule, as for the staff
-- phone (0184), so a value written outside the API is refused too. The category is a code value the
-- API checks against the placement-provider-category table.
ALTER TABLE provider.provider_ref DROP CONSTRAINT IF EXISTS provider_ref_phone_format;--> statement-breakpoint
ALTER TABLE provider.provider_ref ADD CONSTRAINT provider_ref_phone_format
  CHECK (phone IS NULL OR phone ~ '^\+?[0-9 ().-]{7,20}$');