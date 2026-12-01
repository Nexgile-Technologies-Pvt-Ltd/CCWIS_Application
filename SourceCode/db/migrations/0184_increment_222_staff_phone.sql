ALTER TABLE "authz"."app_user" ADD COLUMN IF NOT EXISTS "phone" text;--> statement-breakpoint
ALTER TABLE "authz"."app_user" ADD COLUMN IF NOT EXISTS "phone_extension" text;--> statement-breakpoint
-- Increment 222 (reviewed, hand-written below this line; product owner Q12 2026-11-04): the optional
-- staff work phone and extension, used to pre-fill worker.phone and supervisor.phone on assessments.
-- IF NOT EXISTS above: the shared dev database received these columns before the migration record
-- (parallel increments), so the migration stays idempotent. The table keeps its tenant isolation
-- policy (0002), forced RLS and grants (0003) and row audit (0143); the new columns are covered by
-- them and are not masked (a work phone is directory data, not personal data). The checks repeat the
-- forms engine's phone rule, so a value written outside the API is refused too.
ALTER TABLE authz.app_user DROP CONSTRAINT IF EXISTS app_user_phone_format;--> statement-breakpoint
ALTER TABLE authz.app_user ADD CONSTRAINT app_user_phone_format
  CHECK (phone IS NULL OR phone ~ '^\+?[0-9 ().-]{7,20}$');--> statement-breakpoint
ALTER TABLE authz.app_user DROP CONSTRAINT IF EXISTS app_user_phone_extension_format;--> statement-breakpoint
ALTER TABLE authz.app_user ADD CONSTRAINT app_user_phone_extension_format
  CHECK (phone_extension IS NULL OR (phone IS NOT NULL AND phone_extension ~ '^[0-9]{1,8}$'));
