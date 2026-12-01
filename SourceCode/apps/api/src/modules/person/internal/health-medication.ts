import { healthSubsection, type MedicationRefill, NotFoundError, ValidationError } from '@ccwis/contracts';
import { healthRecord, person } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_DIRECTORY, type DocumentDirectory } from '../../documents/documents.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { prepareHealth } from './health-details.js';
import { MedicationRefillBody } from './health-subsections.js';
import { assertSectionAccess, SECTIONS, SENSITIVE_READ } from './profile-sections.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const RefillBody = MedicationRefillBody;
/** A medication change: the current one stops on `changedOn`, and the new one starts that day. */
export const ChangeBody = z
  .object({
    changedOn: isoDate,
    stopReason: z.string().trim().min(1).max(64),
    medication: SECTIONS.health.body,
  })
  .strict();

type Row = typeof healthRecord.$inferSelect;
type Med = Record<string, unknown>;
const medOf = (r: Row): Med => ({ ...(((r.details ?? {}) as Record<string, Med>)['medication'] ?? {}) });
/** Bookkeeping columns, not what the worker changed. */
const HIDDEN = new Set(['id', 'agency_id', 'person_id', 'version', 'created_at', 'created_by', 'updated_at']);
const COLUMN_LABELS: Record<string, string> = {
  from_on: 'Started',
  to_on: 'Discontinued',
  provider: 'Prescribed by',
  description: 'Description',
  psychotropic: 'Psychotropic medication',
  type: 'Type',
  deleted_at: 'Removed',
};
const text = (v: unknown): string =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/**
 * Health › Medication Including Psychotropic (spec C-2.5; increment 217, built for the video 10
 * validation): the row actions beside edit and delete. Refill adds a dated refill to the record;
 * Medication change stops the current medication (discontinued that day, the reason kept) and adds
 * the new one, the two linked both ways; Audit log lists the record's captured changes
 * (audit.row_change, increment 136). Health is sensitive: every action needs
 * `person.sensitive.read`, writes go through the unit of work and are audited without content.
 */
@Injectable()
export class HealthMedicationService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  refill(
    actor: ActorContext,
    personId: string,
    itemId: string,
    version: number,
    body: MedicationRefill,
    caps: readonly string[],
  ) {
    assertSectionAccess('health', caps);
    return this.uow.run(actor, async (tx) => {
      const row = await this.medication(tx, personId, itemId, true);
      assertVersion(row.version, version, 'medication');
      if (body.refilledOn > (await this.calendar.today(tx)))
        throw new ValidationError('The refill date cannot be in the future.', [
          { field: 'refilledOn', code: 'IN_FUTURE', message: 'In the future' },
        ]);
      if (row.toOn && body.refilledOn > row.toOn)
        throw new ValidationError('The medication was discontinued before this refill.', [
          { field: 'refilledOn', code: 'AFTER_DISCONTINUED', message: 'After the medication stopped' },
        ]);
      const med = medOf(row);
      const refills = [...((med['refills'] as MedicationRefill[] | undefined) ?? []), body];
      await this.write(tx, row, { details: { medication: { ...med, refills } } });
      await tx.audit({
        action: 'person.health-medication-refilled',
        entityType: 'person',
        entityId: personId,
        after: { itemId, refilledOn: body.refilledOn },
      });
      return { id: itemId, refills: refills.length };
    });
  }

  change(
    actor: ActorContext,
    personId: string,
    itemId: string,
    version: number,
    body: z.infer<typeof ChangeBody>,
    caps: readonly string[],
  ) {
    assertSectionAccess('health', caps);
    return this.uow.run(actor, async (tx) => {
      const row = await this.medication(tx, personId, itemId, true);
      assertVersion(row.version, version, 'medication');
      if (row.toOn)
        throw new ValidationError('This medication is already discontinued.', [
          { field: 'changedOn', code: 'DISCONTINUED', message: 'Already discontinued' },
        ]);
      if (row.fromOn && body.changedOn < row.fromOn)
        throw new ValidationError('The change cannot be before the medication started.', [
          { field: 'changedOn', code: 'BEFORE_START', message: 'Before the start' },
        ]);
      await assertCodes(tx, this.codes, [
        { field: 'stopReason', table: 'medication-stop-reason', value: body.stopReason },
      ]);
      const today = await this.calendar.today(tx);
      const next = body.medication as Record<string, unknown>;
      const prepared = await prepareHealth(
        tx,
        this.codes,
        { ...next, type: 'medication', fromOn: next['fromOn'] ?? body.changedOn },
        today,
        undefined,
        { personId, documents: (t, id) => this.documents.facts(t, id) },
      );
      const details = prepared['details'] as Record<string, Med>;
      const [created] = await tx.db
        .insert(healthRecord)
        .values({
          agencyId: actor.agencyId,
          personId,
          type: 'medication',
          description: String(prepared['description']),
          psychotropic: prepared['psychotropic'] === true,
          provider: (prepared['provider'] as string | undefined) ?? null,
          fromOn: (prepared['fromOn'] as string | undefined) ?? body.changedOn,
          toOn: (prepared['toOn'] as string | undefined) ?? null,
          details: { medication: { ...(details['medication'] ?? {}), changedFromId: itemId } },
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: healthRecord.id });
      if (!created) throw new Error('Insert returned nothing');
      const med = medOf(row);
      await this.write(tx, row, {
        toOn: body.changedOn,
        details: {
          medication: { ...med, stopReason: body.stopReason, changedToId: created.id },
        },
      });
      await tx.audit({
        action: 'person.health-medication-changed',
        entityType: 'person',
        entityId: personId,
        after: { itemId, newItemId: created.id, changedOn: body.changedOn, stopReason: body.stopReason },
      });
      return { id: created.id, previousId: itemId };
    });
  }

  /** The medication record's captured changes, newest first, with field labels and the user's name. */
  auditLog(actor: ActorContext, personId: string, itemId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      if (!caps.includes(SENSITIVE_READ)) throw new NotFoundError('Medication not found');
      await this.medication(tx, personId, itemId, false);
      const labels = Object.fromEntries(
        (healthSubsection('medication')?.fields ?? []).map((f) => [f.key, f.label]),
      );
      const entries = (await this.history.changes(tx, 'person.health_record', [itemId])).map((c) => {
        const changes: { field: string; from: string; to: string }[] = [];
        for (const column of Object.keys(c.after ?? c.before ?? {}).filter((k) => !HIDDEN.has(k))) {
          if (column === 'details') {
            const b = (((c.before?.['details'] ?? {}) as Record<string, Med>)['medication'] ?? {}) as Med;
            const a = (((c.after?.['details'] ?? {}) as Record<string, Med>)['medication'] ?? {}) as Med;
            for (const k of new Set([...Object.keys(b), ...Object.keys(a)]))
              if (text(b[k]) !== text(a[k]))
                changes.push({ field: labels[k] ?? k, from: text(b[k]), to: text(a[k]) });
            continue;
          }
          const from = text(c.before?.[column]);
          const to = text(c.after?.[column]);
          if (from !== to) changes.push({ field: COLUMN_LABELS[column] ?? column, from, to });
        }
        return {
          at: c.occurredAt,
          actorId: c.actorId,
          action: c.action,
          changes: c.action === 'insert' ? [] : changes,
        };
      });
      const names = await this.users.names(tx, [
        ...new Set(entries.flatMap((e) => (e.actorId ? [e.actorId] : []))),
      ]);
      await tx.audit({
        action: 'person.sensitive-viewed',
        entityType: 'person',
        entityId: personId,
        after: { sections: ['health'], purpose: 'medication-audit-log', itemId },
      });
      return entries
        .sort((a, b) => b.at.localeCompare(a.at))
        .map(({ actorId, ...e }) => ({ ...e, by: actorId ? (names[actorId] ?? 'Unknown user') : 'System' }));
    });
  }

  private async medication(tx: Tx, personId: string, itemId: string, forWrite: boolean): Promise<Row> {
    if (forWrite) {
      const [p] = await tx.db
        .select({ merged: person.mergedIntoId, sealed: person.sealedAt })
        .from(person)
        .where(and(eq(person.id, personId), isNull(person.deletedAt)));
      if (!p) throw new NotFoundError('Person not found');
      if (p.merged || p.sealed)
        throw new ValidationError('This record cannot be changed.', [
          { field: 'personId', code: 'READ_ONLY', message: 'Merged or sealed' },
        ]);
    }
    const [row] = await tx.db
      .select()
      .from(healthRecord)
      .where(
        and(eq(healthRecord.id, itemId), eq(healthRecord.personId, personId), isNull(healthRecord.deletedAt)),
      );
    if (!row || row.type !== 'medication') throw new NotFoundError('Medication not found');
    return row;
  }

  private async write(tx: Tx, row: Row, set: Partial<Row>): Promise<void> {
    const [updated] = await tx.db
      .update(healthRecord)
      .set({ ...set, version: row.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(healthRecord.id, row.id), eq(healthRecord.version, row.version)))
      .returning({ id: healthRecord.id });
    if (!updated) assertVersion(row.version, -1, 'medication');
  }
}
