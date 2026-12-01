import { document, documentCategory } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull, lt } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  SCHEDULED_JOBS,
  type ScheduledJobs,
} from '../../workflow/workflow.api.js';
import { DOCUMENT_EVENTS } from '../documents.api.js';
import { LegalHoldService } from './legal-holds.js';

export const RETENTION_TABLE = 'documents.retention';
const BATCH = 500;

/**
 * Increment 161: document retention purge (model2.json `docs-document-detail` "Retention schedule",
 * "Disposition action"; `admin-batch-jobs` "retention and expungement"). The daily job
 * `documents.retention-purge` reads the years to keep each category's retention class from the
 * decision table `documents.retention` (product default: no purge, years null) and purges documents
 * uploaded longer ago than that: soft delete with `purged_at`, audited, the stored file kept (its
 * removal is the object store's lifecycle, an open question). A document under legal hold is
 * skipped, every run, until the hold is released.
 */
@Injectable()
export class DocumentRetention implements OnModuleInit {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(SCHEDULED_JOBS) private readonly jobs: ScheduledJobs,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly holds: LegalHoldService,
  ) {}

  onModuleInit(): void {
    this.jobs.register({
      key: 'documents.retention-purge',
      due: (tx) => this.calendar.today(tx),
      run: (tx) => this.purge(tx),
    });
  }

  /** Years to keep a retention class; null keeps it for ever. */
  async years(tx: Tx, retentionClass: string): Promise<number | null> {
    const r = await this.defs.decide(tx, RETENTION_TABLE, { retentionClass }).catch(() => null);
    const v = r?.outputs[0]?.['years'];
    return typeof v === 'number' && v >= 0 ? v : null;
  }

  async purge(tx: Tx): Promise<Record<string, number>> {
    const today = await this.calendar.today(tx);
    const classes = await tx.db
      .selectDistinct({ retentionClass: documentCategory.retentionClass })
      .from(documentCategory)
      .where(isNull(documentCategory.deletedAt));
    let purged = 0;
    let held = 0;
    for (const { retentionClass } of classes) {
      const years = await this.years(tx, retentionClass);
      if (years === null) continue;
      const before = new Date(`${today}T00:00:00Z`);
      before.setUTCFullYear(before.getUTCFullYear() - years);
      const due = await tx.db
        .select({ doc: document })
        .from(document)
        .innerJoin(documentCategory, eq(documentCategory.id, document.categoryId))
        .where(
          and(
            isNull(document.deletedAt),
            eq(documentCategory.retentionClass, retentionClass),
            lt(document.createdAt, before),
          ),
        )
        .limit(BATCH);
      const holds = await this.holds.holdsFor(
        tx,
        due.map((d) => d.doc),
      );
      for (const { doc } of due) {
        if (holds.get(doc.id)?.length) {
          held++;
          continue;
        }
        await tx.db
          .update(document)
          .set({
            deletedAt: tx.now,
            purgedAt: tx.now,
            deleteReason: 'retention',
            version: doc.version + 1,
            updatedBy: tx.actor.userId,
            updatedAt: tx.now,
          })
          .where(and(eq(document.id, doc.id), eq(document.version, doc.version)));
        await tx.audit({
          action: 'document.purged',
          entityType: 'documents.document',
          entityId: doc.id,
          after: { retentionClass, years, uploadedAt: doc.createdAt.toISOString() },
        });
        await tx.publish({
          name: DOCUMENT_EVENTS.deleted,
          aggregateId: doc.id,
          payload: { reason: 'retention' },
        });
        purged++;
      }
    }
    return { purged, held };
  }
}
