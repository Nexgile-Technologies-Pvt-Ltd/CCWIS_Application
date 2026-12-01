-- Increment 285 (ADR-014; product-owner decision Q1: the synthetic data is discarded, not converted):
-- drop the retired assistance agreement tables (increments 30, 39-42). The guardianship and adoption
-- subsidy model (finance.subsidy_*) replaces them; nothing reads them since increment 272. Generated
-- by drizzle-kit, then reviewed: dependants first, no CASCADE, so an unexpected dependency fails the
-- migration instead of being dropped silently. Dropping a table drops its RLS policy, grants and
-- row-audit trigger. Earlier audit events of these rows stay in audit.audit_event.
DROP TABLE "finance"."assistance_payment";--> statement-breakpoint
DROP TABLE "finance"."assistance_suspension";--> statement-breakpoint
DROP TABLE "finance"."agreement_change";--> statement-breakpoint
DROP TABLE "finance"."assistance_agreement";
