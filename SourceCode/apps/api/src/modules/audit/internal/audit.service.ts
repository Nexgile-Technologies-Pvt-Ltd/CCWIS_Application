import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { auditEvent, rowChange } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  SCHEDULED_JOBS,
  type ScheduledJobs,
} from '../../workflow/workflow.api.js';
import type { RecordViews, RowChangeView, RowHistory } from '../audit.api.js';
import { CHAIN_TABLES, seal, verify } from './audit-chain.js';

const SETTINGS = 'audit.settings';
const DEFAULTS: Record<string, string | number> = {
  'retention-years': 7,
  'object-lock-mode': 'GOVERNANCE',
  'record-views': 'single',
};

/**
 * Increment 136 (F3): the audit module's jobs and checks.
 * - `audit.seal` (daily): seals the tenant's new audit rows into the hash chain.
 * - `audit.export` (daily, for the previous day): writes the day's sealed audit rows as JSON lines to
 *   the audit bucket with S3 Object Lock (mode and retention from `audit.settings`). It does nothing
 *   until AUDIT_EXPORT_BUCKET is configured.
 * - `GET /audit/integrity`: recomputes the chains (`audit.integrity.read`).
 */
@Injectable()
export class AuditService implements OnModuleInit, RecordViews, RowHistory {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(SCHEDULED_JOBS) private readonly jobs: ScheduledJobs,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.jobs.register({
      key: 'audit.seal',
      due: (tx) => this.calendar.today(tx),
      run: async (tx) => {
        const out: Record<string, number> = {};
        for (const t of CHAIN_TABLES) out[t] = await seal(tx, t);
        return out;
      },
    });
    this.jobs.register({
      key: 'audit.export',
      due: async (tx) => (this.config.AUDIT_EXPORT_BUCKET ? yesterday(await this.calendar.today(tx)) : null),
      run: (tx) => this.exportDay(tx),
    });
  }

  async setting(tx: Tx, setting: string): Promise<string | number> {
    const r = await this.defs.decide(tx, SETTINGS, { setting }).catch(() => null);
    const v = r?.outputs[0]?.['value'];
    return typeof v === 'string' || typeof v === 'number' ? v : DEFAULTS[setting]!;
  }

  /** A single record opened (record-views = 'single'): one business event, sealed like the rest. */
  async viewed(tx: Tx, entityType: string, entityId: string): Promise<void> {
    if ((await this.setting(tx, 'record-views')) !== 'single') return;
    await tx.audit({ action: `${entityType}.viewed`, entityType, entityId });
  }

  /** Increment 150: a record's captured row changes, oldest first (the caller checked access). */
  async changes(tx: Tx, tableName: string, rowIds: readonly string[]): Promise<RowChangeView[]> {
    if (!rowIds.length) return [];
    const rows = await tx.db
      .select()
      .from(rowChange)
      .where(and(eq(rowChange.tableName, tableName), inArray(rowChange.rowId, [...rowIds])))
      .orderBy(asc(rowChange.seq));
    return rows.map((r) => ({
      rowId: r.rowId,
      action: r.action,
      actorId: r.actorId,
      occurredAt: r.occurredAt.toISOString(),
      before: (r.before as Record<string, unknown> | null) ?? null,
      after: (r.after as Record<string, unknown> | null) ?? null,
    }));
  }

  integrity(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => Promise.all(CHAIN_TABLES.map((t) => verify(tx, t))));
  }

  /** The previous day's sealed rows (the agency's day, in UTC bounds) to the locked audit bucket. */
  private async exportDay(tx: Tx): Promise<Record<string, unknown>> {
    const day = yesterday(await this.calendar.today(tx));
    const from = new Date(`${day}T00:00:00Z`);
    const to = new Date(from.getTime() + 86_400_000);
    const years = Number(await this.setting(tx, 'retention-years'));
    const mode =
      String(await this.setting(tx, 'object-lock-mode')) === 'COMPLIANCE' ? 'COMPLIANCE' : 'GOVERNANCE';
    const until = new Date(tx.now.getTime());
    until.setUTCFullYear(until.getUTCFullYear() + years);
    const client = new S3Client({ region: this.config.S3_REGION });
    const out: Record<string, unknown> = { day, mode, retainUntil: until.toISOString() };
    for (const [name, table] of [
      ['audit_event', auditEvent],
      ['row_change', rowChange],
    ] as const) {
      const rows = await tx.db
        .select()
        .from(table)
        .where(and(isNotNull(table.hash), gte(table.occurredAt, from), lt(table.occurredAt, to)))
        .orderBy(asc(table.seq));
      if (!rows.length) continue;
      await client.send(
        new PutObjectCommand({
          Bucket: this.config.AUDIT_EXPORT_BUCKET,
          Key: `${tx.actor.agencyId}/${day}/${name}.jsonl`,
          Body: rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
          ContentType: 'application/x-ndjson',
          ServerSideEncryption: 'aws:kms',
          ObjectLockMode: mode,
          ObjectLockRetainUntilDate: until,
        }),
      );
      out[name] = rows.length;
    }
    return out;
  }
}

const yesterday = (today: string): string =>
  new Date(new Date(`${today}T12:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** Whether the tenant's audit chains are intact (auditors, security officers). */
  @Get('integrity')
  @RequirePermission('audit.integrity.read', 'read')
  integrity(@CurrentActor() a: ActorContext) {
    return this.audit.integrity(a);
  }
}
