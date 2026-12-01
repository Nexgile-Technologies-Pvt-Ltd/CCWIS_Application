ALTER TABLE "platform"."agency" ADD COLUMN "logo_data_url" text;--> statement-breakpoint
ALTER TABLE "platform"."agency" ADD COLUMN "logo_alt" text;--> statement-breakpoint
-- Increment 262 (reviewed, hand-written below this line): the tenant branding setting.
-- Needs a second human review (engineering-standard §10.1: migrations).
--
-- The agency's logo (a small image as a data URL) and its alt text, shown at the top left after
-- sign-in; without a logo the header shows the agency name, as before. Both columns are nullable and
-- every existing agency keeps null, so nothing changes for an agency that sets no logo.
-- No new table: platform.agency keeps its tenant isolation policy and grants (the agency row is the
-- tenant itself, so it has no agency_id and no row-audit trigger); the API audits each change with
-- tx.audit ('platform.branding-changed'). The checks repeat the API's rules, so a value written
-- outside the API (a seed, psql) is refused too: an image type the browser shows in an <img> (an SVG
-- in an <img> runs no script), base64, and at most 64 KB of image (about 87,400 base64 characters; the API's JSON body limit is 100 KB).
ALTER TABLE platform.agency DROP CONSTRAINT IF EXISTS agency_logo_data_url_format;--> statement-breakpoint
ALTER TABLE platform.agency ADD CONSTRAINT agency_logo_data_url_format
  CHECK (
    logo_data_url IS NULL
    OR (logo_data_url ~ '^data:image/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$'
        AND length(logo_data_url) <= 87450)
  );--> statement-breakpoint
ALTER TABLE platform.agency DROP CONSTRAINT IF EXISTS agency_logo_alt_length;--> statement-breakpoint
ALTER TABLE platform.agency ADD CONSTRAINT agency_logo_alt_length
  CHECK (logo_alt IS NULL OR length(logo_alt) BETWEEN 1 AND 120);
--> statement-breakpoint
-- Increment 262, part 2: an organisation unit's official code (a county's Census FIPS code, such as
-- 29001), so a tenant pack can load its counties with their codes. Nullable: existing units and most
-- teams have none. org_unit keeps its tenant isolation policy, grants and row audit (0143), which
-- cover the new column. A code is unique per agency and level among units not deleted.
ALTER TABLE "platform"."org_unit" ADD COLUMN "code" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_unit_code_uq" ON "platform"."org_unit" USING btree ("agency_id","level","code")
  WHERE "platform"."org_unit"."code" IS NOT NULL AND "platform"."org_unit"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE platform.org_unit DROP CONSTRAINT IF EXISTS org_unit_code_format;--> statement-breakpoint
ALTER TABLE platform.org_unit ADD CONSTRAINT org_unit_code_format
  CHECK (code IS NULL OR code ~ '^[A-Za-z0-9-]{1,20}$');
