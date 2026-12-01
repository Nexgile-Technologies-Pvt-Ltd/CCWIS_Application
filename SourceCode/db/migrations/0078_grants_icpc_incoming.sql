-- Reviewed custom migration (engineering-standard §6.3; ADR-0007; DM8): incoming ICPC requests.
GRANT SELECT, INSERT, UPDATE ON icpc.icpc_incoming TO ccwis_app;--> statement-breakpoint
ALTER TABLE icpc.icpc_incoming FORCE ROW LEVEL SECURITY;
