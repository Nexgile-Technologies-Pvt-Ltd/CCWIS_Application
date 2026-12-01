-- Reviewed custom migration (engineering-standard §6.3, §6.5): the outbox publisher records failed
-- attempts and dead-letters an event after the last one (increment 129). It still cannot change an
-- event's content.
GRANT UPDATE (attempts, next_attempt_at, last_error, dead_lettered_at) ON audit.outbox_event TO ccwis_outbox_publisher;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS outbox_event_dead_letter_idx ON audit.outbox_event (dead_lettered_at) WHERE dead_lettered_at IS NOT NULL;
