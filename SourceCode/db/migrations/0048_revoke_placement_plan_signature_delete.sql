-- Reviewed custom migration: the application role never hard-deletes (catalogue guard); replaced
-- placement plan signatures are soft-deleted instead (corrects 0046).
REVOKE DELETE ON casework.placement_plan_signature FROM ccwis_app;
