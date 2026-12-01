-- Reviewed custom migration (engineering-standard §6.3, §6.5; DM3; ADR-0007): increment 136 (F3).
-- 1. audit.capture_row_change: every insert, update and delete on a business table becomes a row in
--    audit.row_change with the changed columns before and after, the actor, tenant and correlation
--    id (set per transaction by the API's UnitOfWork). SECURITY DEFINER: the application role cannot
--    write row_change itself, so it cannot forge or skip a record. Masked columns are recorded as
--    changed, never with their values.
CREATE OR REPLACE FUNCTION audit.capture_row_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  old_j jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE NULL END;
  new_j jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE NULL END;
  before_j jsonb := '{}'::jsonb;
  after_j jsonb := '{}'::jsonb;
  k text;
  masked text[] := TG_ARGV;
  row_j jsonb := coalesce(new_j, old_j);
BEGIN
  FOR k IN SELECT jsonb_object_keys(row_j) LOOP
    CONTINUE WHEN k IN ('updated_at', 'updated_by');
    IF TG_OP = 'UPDATE' AND (old_j -> k) IS NOT DISTINCT FROM (new_j -> k) THEN
      CONTINUE;
    END IF;
    IF old_j IS NOT NULL THEN
      before_j := before_j || jsonb_build_object(k,
        CASE WHEN k = ANY (masked) AND (old_j -> k) <> 'null'::jsonb THEN to_jsonb('***'::text) ELSE old_j -> k END);
    END IF;
    IF new_j IS NOT NULL THEN
      after_j := after_j || jsonb_build_object(k,
        CASE WHEN k = ANY (masked) AND (new_j -> k) <> 'null'::jsonb THEN to_jsonb('***'::text) ELSE new_j -> k END);
    END IF;
  END LOOP;
  -- An update that only touched updated_at / updated_by is not a change.
  IF TG_OP = 'UPDATE' AND after_j = '{}'::jsonb THEN
    RETURN NULL;
  END IF;
  INSERT INTO audit.row_change (id, agency_id, actor_id, correlation_id, table_name, row_id, action, before, after)
  VALUES (
    gen_random_uuid(),
    (row_j ->> 'agency_id')::uuid,
    nullif(current_setting('app.user_id', true), '')::uuid,
    nullif(current_setting('app.correlation_id', true), ''),
    TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME,
    (row_j ->> 'id')::uuid,
    lower(TG_OP),
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE before_j END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE after_j END
  );
  RETURN NULL;
END
$$;--> statement-breakpoint

-- 2. Turning capture on for a table; later migrations call it for every new table (CLAUDE.md).
CREATE OR REPLACE FUNCTION audit.enable_row_audit(tbl regclass, masked text[] DEFAULT '{}') RETURNS void
  LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS zz_row_audit ON %s', tbl);
  EXECUTE format(
    'CREATE TRIGGER zz_row_audit AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change(%s)',
    tbl,
    coalesce((SELECT string_agg(quote_literal(m), ', ') FROM unnest(masked) m), '')
  );
END
$$;--> statement-breakpoint

-- 3. Every business table: has agency_id and a uuid id, outside the audit schema.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.table_schema, c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables tb
        ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
     WHERE c.column_name = 'agency_id'
       AND c.table_schema NOT IN ('audit', 'pg_catalog', 'information_schema', 'drizzle')
       AND EXISTS (SELECT 1 FROM information_schema.columns i
                    WHERE i.table_schema = c.table_schema AND i.table_name = c.table_name
                      AND i.column_name = 'id' AND i.data_type = 'uuid')
  LOOP
    PERFORM audit.enable_row_audit(
      format('%I.%I', t.table_schema, t.table_name)::regclass,
      CASE
        WHEN t.table_schema = 'person' AND t.table_name = 'person_identifier' THEN ARRAY['value']
        WHEN t.table_schema = 'finance' AND t.table_name = 'vendor' THEN ARRAY['tin_encrypted', 'tin_hash']
        ELSE '{}'::text[]
      END
    );
  END LOOP;
END
$$;--> statement-breakpoint

-- 4. Append-only, for the owner too: no delete; an update may only seal an unsealed row (set
--    prev_hash and hash once) and change nothing else.
CREATE OR REPLACE FUNCTION audit.guard_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'audit records are append-only (%)', TG_TABLE_NAME;
  END IF;
  IF OLD.hash IS NOT NULL
     OR (to_jsonb(NEW) - 'prev_hash' - 'hash') IS DISTINCT FROM (to_jsonb(OLD) - 'prev_hash' - 'hash') THEN
    RAISE EXCEPTION 'audit records are append-only (%): only sealing is allowed', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER guard_append_only BEFORE UPDATE OR DELETE ON audit.row_change
  FOR EACH ROW EXECUTE FUNCTION audit.guard_append_only();--> statement-breakpoint
CREATE TRIGGER guard_append_only BEFORE UPDATE OR DELETE ON audit.audit_event
  FOR EACH ROW EXECUTE FUNCTION audit.guard_append_only();--> statement-breakpoint

-- 5. Grants: the application reads row_change and seals both tables (prev_hash, hash only).
REVOKE ALL ON audit.row_change FROM ccwis_app;--> statement-breakpoint
GRANT SELECT ON audit.row_change TO ccwis_app;--> statement-breakpoint
GRANT UPDATE (prev_hash, hash) ON audit.row_change, audit.audit_event TO ccwis_app;--> statement-breakpoint
ALTER TABLE audit.row_change FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- The capture function inserts as the owner; its policy check passes because the row's agency_id
-- is the tenant set for the transaction.
REVOKE ALL ON FUNCTION audit.capture_row_change() FROM PUBLIC;
