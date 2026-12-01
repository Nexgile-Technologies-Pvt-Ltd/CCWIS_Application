CREATE SCHEMA "audit";
--> statement-breakpoint
CREATE SCHEMA "authz";
--> statement-breakpoint
CREATE SCHEMA "config";
--> statement-breakpoint
CREATE SCHEMA "documents";
--> statement-breakpoint
CREATE TYPE "authz"."access_level" AS ENUM('none', 'read', 'use', 'full');--> statement-breakpoint
CREATE TYPE "authz"."data_scope" AS ENUM('own', 'unit', 'county', 'agency');--> statement-breakpoint
CREATE TYPE "authz"."user_status" AS ENUM('active', 'suspended', 'retired');--> statement-breakpoint
CREATE TYPE "config"."config_object_type" AS ENUM('workflow', 'form', 'rule', 'code-table', 'notification', 'letter', 'interface', 'role', 'case-type', 'numbering');--> statement-breakpoint
CREATE TYPE "config"."owner_scope" AS ENUM('product', 'agency', 'org-unit');--> statement-breakpoint
CREATE TYPE "config"."package_status" AS ENUM('draft', 'submitted', 'approved', 'returned', 'promoted', 'rolled-back');--> statement-breakpoint
CREATE TYPE "config"."version_status" AS ENUM('draft', 'approved', 'effective', 'retired');--> statement-breakpoint
CREATE TYPE "documents"."document_source" AS ENUM('uploaded', 'generated', 'signed');--> statement-breakpoint
CREATE TYPE "documents"."scan_status" AS ENUM('pending', 'clean', 'infected', 'failed');--> statement-breakpoint
CREATE TABLE "audit"."audit_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"agency_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid NOT NULL,
	"correlation_id" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"config_version" text
);
--> statement-breakpoint
ALTER TABLE "audit"."audit_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "audit"."outbox_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"agency_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"event_name" text NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"correlation_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "audit"."outbox_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "authz"."app_user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"subject" text NOT NULL,
	"display_name" text NOT NULL,
	"email" text NOT NULL,
	"status" "authz"."user_status" DEFAULT 'active' NOT NULL,
	"home_org_unit_id" uuid
);
--> statement-breakpoint
ALTER TABLE "authz"."app_user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "authz"."role" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"portal" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "authz"."role" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "authz"."role_permission" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"permission_key" text NOT NULL,
	"level" "authz"."access_level" NOT NULL,
	"scope" "authz"."data_scope" DEFAULT 'agency' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "authz"."role_permission" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "authz"."user_role" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"org_unit_id" uuid,
	"effective_from" date NOT NULL,
	"effective_to" date
);
--> statement-breakpoint
ALTER TABLE "authz"."user_role" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "config"."change_package" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" "config"."package_status" DEFAULT 'draft' NOT NULL,
	"workflow_version" integer NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"approval_note" text,
	"promoted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "config"."change_package" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "config"."code_value" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"table_key" text NOT NULL,
	"value_key" text NOT NULL,
	"label" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"federal_mapping" jsonb,
	"source_version_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "config"."code_value" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "config"."configuration_object" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"type" "config"."config_object_type" NOT NULL,
	"key" text NOT NULL,
	"owner_scope" "config"."owner_scope" DEFAULT 'agency' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "config"."configuration_object" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "config"."configuration_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"agency_id" uuid NOT NULL,
	"object_id" uuid NOT NULL,
	"change_package_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" "config"."version_status" DEFAULT 'draft' NOT NULL,
	"effective_from" date,
	"effective_to" date,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "config"."configuration_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "documents"."document" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"title" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" bigint,
	"object_key" text NOT NULL,
	"sha256" text,
	"source" "documents"."document_source" NOT NULL,
	"scan_status" "documents"."scan_status" DEFAULT 'pending' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents"."document" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "documents"."document_category" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"agency_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"retention_class" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents"."document_category" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "authz"."app_user" ADD CONSTRAINT "app_user_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."app_user" ADD CONSTRAINT "app_user_home_org_unit_id_org_unit_id_fk" FOREIGN KEY ("home_org_unit_id") REFERENCES "platform"."org_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."role" ADD CONSTRAINT "role_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."role_permission" ADD CONSTRAINT "role_permission_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."role_permission" ADD CONSTRAINT "role_permission_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "authz"."role"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."user_role" ADD CONSTRAINT "user_role_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."user_role" ADD CONSTRAINT "user_role_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "authz"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."user_role" ADD CONSTRAINT "user_role_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "authz"."role"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authz"."user_role" ADD CONSTRAINT "user_role_org_unit_id_org_unit_id_fk" FOREIGN KEY ("org_unit_id") REFERENCES "platform"."org_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."change_package" ADD CONSTRAINT "change_package_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."code_value" ADD CONSTRAINT "code_value_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."code_value" ADD CONSTRAINT "code_value_source_version_id_configuration_version_id_fk" FOREIGN KEY ("source_version_id") REFERENCES "config"."configuration_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."configuration_object" ADD CONSTRAINT "configuration_object_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."configuration_version" ADD CONSTRAINT "configuration_version_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."configuration_version" ADD CONSTRAINT "configuration_version_object_id_configuration_object_id_fk" FOREIGN KEY ("object_id") REFERENCES "config"."configuration_object"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config"."configuration_version" ADD CONSTRAINT "configuration_version_change_package_id_change_package_id_fk" FOREIGN KEY ("change_package_id") REFERENCES "config"."change_package"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD CONSTRAINT "document_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."document" ADD CONSTRAINT "document_category_id_document_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "documents"."document_category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents"."document_category" ADD CONSTRAINT "document_category_agency_id_agency_id_fk" FOREIGN KEY ("agency_id") REFERENCES "platform"."agency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_event_entity_idx" ON "audit"."audit_event" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "outbox_event_unpublished_idx" ON "audit"."outbox_event" USING btree ("seq") WHERE published_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "app_user_subject_uq" ON "authz"."app_user" USING btree ("agency_id","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "role_key_uq" ON "authz"."role" USING btree ("agency_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "role_permission_uq" ON "authz"."role_permission" USING btree ("role_id","permission_key");--> statement-breakpoint
CREATE UNIQUE INDEX "code_value_uq" ON "config"."code_value" USING btree ("agency_id","table_key","value_key","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "configuration_object_uq" ON "config"."configuration_object" USING btree ("agency_id","type","key");--> statement-breakpoint
CREATE UNIQUE INDEX "configuration_version_uq" ON "config"."configuration_version" USING btree ("object_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "document_object_key_uq" ON "documents"."document" USING btree ("object_key");--> statement-breakpoint
CREATE UNIQUE INDEX "document_category_uq" ON "documents"."document_category" USING btree ("agency_id","key");--> statement-breakpoint
CREATE POLICY "audit_event_tenant_isolation" ON "audit"."audit_event" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "outbox_event_tenant_isolation" ON "audit"."outbox_event" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "app_user_tenant_isolation" ON "authz"."app_user" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "role_tenant_isolation" ON "authz"."role" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "role_permission_tenant_isolation" ON "authz"."role_permission" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "user_role_tenant_isolation" ON "authz"."user_role" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "change_package_tenant_isolation" ON "config"."change_package" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "code_value_tenant_isolation" ON "config"."code_value" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "configuration_object_tenant_isolation" ON "config"."configuration_object" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "configuration_version_tenant_isolation" ON "config"."configuration_version" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "document_tenant_isolation" ON "documents"."document" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "document_category_tenant_isolation" ON "documents"."document_category" AS PERMISSIVE FOR ALL TO public USING (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (agency_id = nullif(current_setting('app.tenant_id', true), '')::uuid);