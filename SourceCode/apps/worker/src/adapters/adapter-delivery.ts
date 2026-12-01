import type { Clock } from '@ccwis/contracts';
import {
  type AdapterDefinition,
  afterFailure,
  applyMapping,
  CircuitBreaker,
  errorText,
  mappingVersion,
  type OutboundEnvelope,
  PermanentDeliveryError,
  secretRefsOf,
  SEND_LEASE_MS,
} from '@ccwis/engine-interfaces';
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { agencyIds, inAgency, SYSTEM_USER_ID } from './agency-tx.js';
import { type EndpointDirectory, resolveEndpoint, type SecretResolver } from './endpoints.js';
import type { TransportRegistry } from './transports.js';

const CLAIM = 20;

interface Claimed {
  id: string;
  agency_id: string;
  adapter_id: string;
  idempotency_key: string;
  attempts: number;
  replay_base: number;
  mapping_version: number;
  transport: string;
  endpoint_name: string;
  settings: Record<string, unknown>;
  payload: unknown;
}

/** A claimed message ready to send, or the reason it cannot be built (dead-lettered at once). */
type Prepared = { envelope: OutboundEnvelope } | { problem: string };

/**
 * Delivers due outbound messages (increment 166; engineering-standard §6.5, §6.7, §6.9): claims a
 * batch with a lease (SKIP LOCKED, so several workers share the work), builds each message from
 * the pinned mapping version and its payload source, sends it OUTSIDE any transaction, then logs the
 * attempt (time, outcome, error text, never the payload) and the message's status: delivered,
 * retrying with back-off, or dead-lettered with the reason. A crash leaves the lease to expire and
 * the message is sent again under the same idempotency key.
 */
export class AdapterDelivery {
  constructor(
    private readonly pool: pg.Pool,
    private readonly catalogue: readonly AdapterDefinition[],
    private readonly transports: TransportRegistry,
    private readonly endpoints: EndpointDirectory,
    private readonly secrets: SecretResolver,
    private readonly clock: Clock,
  ) {}

  /** Delivers one batch per agency with due messages; returns the number of attempts made. */
  async deliver(): Promise<number> {
    const now = this.clock.now();
    const agencies = await agencyIds(
      this.pool,
      'adapter-delivery',
      `SELECT DISTINCT agency_id FROM interfaces.exchange_message
        WHERE direction = 'outbound' AND status IN ('pending', 'retrying', 'sending') AND next_attempt_at <= $1`,
      [now],
    );
    const breaker = new CircuitBreaker();
    let attempts = 0;
    for (const agencyId of agencies) {
      const { claimed, prepared } = await inAgency(this.pool, agencyId, 'adapter-delivery', (c) =>
        this.claim(c, agencyId, now),
      );
      for (const [i, m] of claimed.entries()) {
        const key = `${m.agency_id}:${m.adapter_id}`;
        if (breaker.open(key)) {
          await inAgency(this.pool, agencyId, 'adapter-delivery', (c) => this.release(c, m));
          continue;
        }
        const ok = await this.send(m, prepared[i]!, now);
        breaker.record(key, ok);
        attempts += 1;
      }
    }
    return attempts;
  }

  private async claim(c: pg.PoolClient, agencyId: string, now: Date) {
    const { rows } = await c.query<Claimed>(
      `SELECT m.id, m.agency_id, m.adapter_id, m.idempotency_key, m.attempts, m.replay_base, m.mapping_version,
              m.transport, k.endpoint_name, k.settings, o.payload
         FROM interfaces.exchange_message m
         JOIN interfaces.adapter_config k ON k.agency_id = m.agency_id AND k.adapter_id = m.adapter_id
         LEFT JOIN audit.outbox_event o ON o.id = m.source_event_id
        WHERE m.agency_id = $1 AND m.direction = 'outbound' AND k.enabled
          AND m.status IN ('pending', 'retrying', 'sending') AND m.next_attempt_at <= $2
        ORDER BY m.created_at LIMIT ${CLAIM} FOR UPDATE OF m SKIP LOCKED`,
      [agencyId, now],
    );
    const claimed = rows.map((r) => ({ ...r, attempts: r.attempts + 1 }));
    for (const m of claimed)
      await c.query(
        `UPDATE interfaces.exchange_message SET status = 'sending', attempts = $2, next_attempt_at = $3,
                version = version + 1, updated_at = $4, updated_by = $5 WHERE id = $1`,
        [m.id, m.attempts, new Date(now.getTime() + SEND_LEASE_MS), now, SYSTEM_USER_ID],
      );
    const prepared: Prepared[] = [];
    for (const m of claimed) prepared.push(await this.prepare(c, m));
    return { claimed, prepared };
  }

  /** Builds the envelope from the pinned mapping and the payload source (in the claim transaction). */
  private async prepare(c: pg.PoolClient, m: Claimed): Promise<Prepared> {
    const adapter = this.catalogue.find((a) => a.id === m.adapter_id);
    const mapping = adapter && mappingVersion(adapter, m.mapping_version);
    if (!adapter || !mapping)
      return { problem: `Adapter ${m.adapter_id} mapping v${m.mapping_version} is not in this release.` };
    const mapped = applyMapping(mapping, m.payload ?? {});
    if (!mapped.ok)
      return { problem: `Mapping v${mapping.version}: ${mapped.issues.map((i) => i.message).join(' ')}` };
    let body = JSON.stringify(mapped.fields);
    let fileName = mapped.fileName ?? `${adapter.id}-${m.id}.json`;
    let contentType = 'application/json';
    if (adapter.payload === 'outbound-file') {
      const { rows } = await c.query<{ file_name: string; content_type: string; content: string }>(
        'SELECT file_name, content_type, content FROM interfaces.outbound_file WHERE id = $1 AND agency_id = $2',
        [mapped.fields['fileId'], m.agency_id],
      );
      const file = rows[0];
      if (!file) return { problem: 'The frozen file is missing.' };
      body = file.content;
      fileName = mapped.fileName ?? file.file_name;
      contentType = file.content_type;
    }
    const sha256 = createHash('sha256').update(body, 'utf8').digest('hex');
    const envelope: OutboundEnvelope = {
      messageId: m.id,
      idempotencyKey: m.idempotency_key,
      adapterId: adapter.id,
      agencyId: m.agency_id,
      fileName,
      contentType,
      body,
      sha256,
      settings: m.settings,
    };
    return { envelope };
  }

  private async send(m: Claimed, prepared: Prepared, now: Date): Promise<boolean> {
    const startedAt = this.clock.now();
    const adapter = this.catalogue.find((a) => a.id === m.adapter_id);
    try {
      if ('problem' in prepared) throw new PermanentDeliveryError(prepared.problem);
      const refs = secretRefsOf(adapter?.settings ?? [], m.settings);
      const endpoint = await resolveEndpoint(
        this.endpoints,
        this.secrets,
        m.transport,
        m.endpoint_name,
        refs,
      );
      const receipt = await this.transports.get(m.transport).deliver(endpoint, prepared.envelope);
      await this.record(m, startedAt, {
        ok: true,
        reference: receipt.reference,
        envelope: prepared.envelope,
      });
      return true;
    } catch (err) {
      const policy = adapter?.retry ?? { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 };
      const outcome = afterFailure(
        m.attempts - m.replay_base,
        err instanceof PermanentDeliveryError,
        errorText(err),
        policy,
        now,
      );
      await this.record(m, startedAt, { ok: false, error: errorText(err), outcome, prepared });
      return false;
    }
  }

  private async record(
    m: Claimed,
    startedAt: Date,
    r:
      | { ok: true; reference: string; envelope: OutboundEnvelope }
      | { ok: false; error: string; outcome: ReturnType<typeof afterFailure>; prepared: Prepared },
  ) {
    const finishedAt = this.clock.now();
    const envelope = r.ok ? r.envelope : 'envelope' in r.prepared ? r.prepared.envelope : null;
    await inAgency(this.pool, m.agency_id, 'adapter-delivery', async (c) => {
      await c.query(
        `INSERT INTO interfaces.exchange_attempt (id, agency_id, message_id, attempt_no, started_at, finished_at,
           outcome, error, receipt_ref, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
        [
          m.agency_id,
          m.id,
          m.attempts,
          startedAt,
          finishedAt,
          r.ok ? 'delivered' : 'failed',
          r.ok ? null : r.error,
          r.ok ? r.reference : null,
          SYSTEM_USER_ID,
        ],
      );
      const failed = r.ok ? null : r.outcome;
      await c.query(
        `UPDATE interfaces.exchange_message SET
            status = $2, next_attempt_at = $3, last_error = $4, dead_letter_reason = $5, dead_lettered_at = $6,
            delivered_at = $7, destination_ref = $8, payload_sha256 = $9, payload_bytes = $10,
            version = version + 1, updated_at = $11, updated_by = $12
          WHERE id = $1`,
        [
          m.id,
          r.ok ? 'delivered' : failed!.status,
          failed?.status === 'retrying' ? failed.nextAttemptAt : null,
          r.ok ? null : r.error,
          failed?.status === 'dead-lettered' ? failed.reason.slice(0, 500) : null,
          failed?.status === 'dead-lettered' ? finishedAt : null,
          r.ok ? finishedAt : null,
          r.ok ? r.reference : null,
          envelope?.sha256 ?? null,
          envelope ? Buffer.byteLength(envelope.body, 'utf8') : null,
          finishedAt,
          SYSTEM_USER_ID,
        ],
      );
    });
  }

  /** The circuit is open: give the claim back, without counting an attempt. */
  private async release(c: pg.PoolClient, m: Claimed) {
    const adapter = this.catalogue.find((a) => a.id === m.adapter_id);
    const wait = adapter?.retry.baseDelayMs ?? 60_000;
    await c.query(
      `UPDATE interfaces.exchange_message SET status = 'retrying', attempts = attempts - 1, next_attempt_at = $2,
              version = version + 1, updated_at = $3, updated_by = $4 WHERE id = $1`,
      [m.id, new Date(this.clock.now().getTime() + wait), this.clock.now(), SYSTEM_USER_ID],
    );
  }
}
