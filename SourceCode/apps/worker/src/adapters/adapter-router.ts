import type { Clock } from '@ccwis/contracts';
import { type AdapterDefinition, idempotencyKey, nextWindow } from '@ccwis/engine-interfaces';
import type pg from 'pg';
import { agencyIds, inAgency, SYSTEM_USER_ID } from './agency-tx.js';

/** Events committed this long after they occurred are still routed (long transactions). */
export const ROUTER_OVERLAP_MS = 10 * 60_000;
const BATCH = 500;

interface ActiveConfig {
  agency_id: string;
  adapter_id: string;
  enabled_at: Date;
  trigger: string;
  every_minutes: number | null;
  mapping_version: number;
  transport: string;
  last_seen_at: Date | null;
}

interface EventRow {
  id: string;
  event_name: string;
  aggregate_id: string;
  occurred_at: Date;
}

/**
 * Routes outbox events to the exchange log (increment 166; engineering-standard §6.5): for every
 * enabled outbound configuration, the agency's events the adapter consumes, since it was enabled,
 * become one message each, keyed `<adapter>:<event id>` (an event is never routed twice, however
 * often it is seen). Reads the outbox independently of the stream publisher, so delivery does not
 * depend on Kafka. A scheduled configuration holds its messages until the next window.
 */
export class AdapterRouter {
  constructor(
    private readonly pool: pg.Pool,
    private readonly catalogue: readonly AdapterDefinition[],
    private readonly clock: Clock,
  ) {}

  /** Routes one batch per configuration; returns the number of new messages. */
  async route(): Promise<number> {
    // Increment 167: the agencies first (ids only), then each agency's configurations in its own
    // transaction, so no query reads two agencies' rows.
    const agencies = await agencyIds(
      this.pool,
      'adapter-router',
      'SELECT DISTINCT agency_id FROM interfaces.adapter_config WHERE enabled AND enabled_at IS NOT NULL',
    );
    const configs: ActiveConfig[] = [];
    for (const agencyId of agencies)
      configs.push(
        ...(await inAgency(
          this.pool,
          agencyId,
          'adapter-router',
          async (c) =>
            (
              await c.query<ActiveConfig>(
                `SELECT c.agency_id, c.adapter_id, c.enabled_at, c.trigger, c.every_minutes, c.mapping_version,
                      c.transport, k.last_seen_at
                 FROM interfaces.adapter_config c
                 LEFT JOIN interfaces.adapter_cursor k ON k.agency_id = c.agency_id AND k.adapter_id = c.adapter_id
                WHERE c.enabled AND c.enabled_at IS NOT NULL`,
              )
            ).rows,
        )),
      );
    let routed = 0;
    for (const config of configs) {
      const adapter = this.catalogue.find((a) => a.id === config.adapter_id);
      if (!adapter || adapter.direction === 'inbound' || adapter.consumes.length === 0) continue;
      routed += await inAgency(this.pool, config.agency_id, 'adapter-router', (c) =>
        this.routeOne(c, adapter, config),
      );
    }
    return routed;
  }

  private async routeOne(c: pg.PoolClient, adapter: AdapterDefinition, config: ActiveConfig) {
    const since = new Date(
      Math.max(config.enabled_at.getTime(), (config.last_seen_at?.getTime() ?? 0) - ROUTER_OVERLAP_MS),
    );
    const { rows } = await c.query<EventRow>(
      `SELECT o.id, o.event_name, o.aggregate_id, o.occurred_at FROM audit.outbox_event o
        WHERE o.agency_id = $1 AND o.event_name = ANY($2::text[]) AND o.occurred_at >= $3
          AND NOT EXISTS (SELECT 1 FROM interfaces.exchange_message m
                           WHERE m.agency_id = o.agency_id AND m.adapter_id = $4 AND m.source_event_id = o.id)
        ORDER BY o.occurred_at, o.seq LIMIT ${BATCH}`,
      [config.agency_id, adapter.consumes, since, adapter.id],
    );
    const now = this.clock.now();
    const due =
      config.trigger === 'schedule' && config.every_minutes ? nextWindow(now, config.every_minutes) : now;
    let inserted = 0;
    for (const e of rows) {
      const result = await c.query(
        `INSERT INTO interfaces.exchange_message (id, agency_id, adapter_id, direction, idempotency_key,
           source_event_id, event_name, aggregate_id, status, next_attempt_at, mapping_version, transport,
           created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, 'outbound', $3, $4, $5, $6, 'pending', $7, $8, $9, $10, $10)
         ON CONFLICT (agency_id, adapter_id, idempotency_key) DO NOTHING`,
        [
          config.agency_id,
          adapter.id,
          idempotencyKey(adapter.id, e.id),
          e.id,
          e.event_name,
          e.aggregate_id,
          due,
          config.mapping_version,
          config.transport,
          SYSTEM_USER_ID,
        ],
      );
      inserted += result.rowCount ?? 0;
    }
    const seen = rows.at(-1)?.occurred_at;
    if (seen && (!config.last_seen_at || seen > config.last_seen_at)) await this.advance(c, config, seen);
    return inserted;
  }

  private async advance(c: pg.PoolClient, config: ActiveConfig, seen: Date) {
    await c.query(
      `INSERT INTO interfaces.adapter_cursor (id, agency_id, adapter_id, last_seen_at, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $4)
       ON CONFLICT (agency_id, adapter_id)
       DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at, version = adapter_cursor.version + 1, updated_at = now()`,
      [config.agency_id, config.adapter_id, seen, SYSTEM_USER_ID],
    );
  }
}
