import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { icwaNotice, icwaNoticeRecipient, tribalAffiliation } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  CASEWORK_ICWA_BINDING,
  type CaseworkIcwaBinding,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { IcwaAccess } from './icwa-access.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { ICWA_GATED_HEARINGS_TABLE, type IcwaReader } from '../icwa.api.js';
import { fieldError, reasonToKnow } from './icwa.store.js';

const DAY = 86_400_000;

/** ICWA notices to tribes, the BIA and parents, and the court gate they open (25 CFR 23.111). */
@Injectable()
export class IcwaNotices implements IcwaReader, OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CASEWORK_ICWA_BINDING) private readonly casework: CaseworkIcwaBinding,
  ) {}

  /** Casework shows the ICWA badge from the same "reason to know" the court gate uses. */
  onModuleInit(): void {
    this.casework.bindIcwa({ reasonToKnow: (tx, childId) => reasonToKnow(tx, childId) });
  }

  /** One notice for a hearing, to every affiliated tribe, the BIA and the case's parents. */
  notice(
    actor: ActorContext,
    childId: string,
    input: { caseId: string; hearingId?: string | undefined; hearingOn: string },
  ) {
    return this.uow.run(actor, async (tx) => {
      await this.child(tx, childId);
      const ctx = await this.cases.context(tx, input.caseId);
      assertNotSealedCase(ctx); // Increment 139
      const tribes = await tx.db
        .select()
        .from(tribalAffiliation)
        .where(and(eq(tribalAffiliation.childPersonId, childId), isNull(tribalAffiliation.endedOn)));
      const parents = ctx.members.filter((m) => m.roles.includes('parent')).map((m) => m.personId);
      const names = await this.persons.summaries(tx, parents);
      const [row] = await tx.db
        .insert(icwaNotice)
        .values({
          ...this.owned(actor, childId),
          caseId: input.caseId,
          hearingId: input.hearingId ?? null,
          hearingOn: input.hearingOn,
          status: 'draft',
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      const recipients = [
        ...tribes.map((t) => ({ kind: 'tribe', name: t.tribe })),
        { kind: 'bia', name: 'Bureau of Indian Affairs regional office' },
        ...names.map((p) => ({ kind: 'parent', name: `${p.givenName} ${p.familyName}` })),
      ];
      for (const r of recipients)
        await tx.db.insert(icwaNoticeRecipient).values({
          agencyId: actor.agencyId,
          noticeId: row.id,
          ...r,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await this.audit(tx, childId, 'icwa.notice-prepared', {
        noticeId: row.id,
        recipients: recipients.length,
      });
      return row;
    });
  }

  send(actor: ActorContext, noticeId: string, input: { sentOn: string; method: string }) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(icwaNotice).where(eq(icwaNotice.id, noticeId));
      if (!row) throw new NotFoundError('Notice not found');
      if (row.status !== 'draft') throw new InvalidTransitionError('This notice was already sent.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      await assertCodes(tx, this.codes, [{ field: 'method', table: 'notice-method', value: input.method }]);
      await this.notFuture(tx, 'sentOn', input.sentOn);
      await tx.db
        .update(icwaNotice)
        .set({
          status: 'sent',
          sentOn: input.sentOn,
          method: input.method,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(icwaNotice.id, noticeId));
      await this.audit(tx, row.childPersonId, 'icwa.notice-sent', {
        noticeId,
        sentOn: input.sentOn,
        method: input.method,
      });
      return { id: noticeId };
    });
  }

  /** Return receipt and the tribe's response, per recipient (FR5.55: each tribe auditable). */
  recipient(
    actor: ActorContext,
    id: string,
    input: {
      receivedOn?: string | undefined;
      response?: string | undefined;
      respondedOn?: string | undefined;
    },
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(icwaNoticeRecipient).where(eq(icwaNoticeRecipient.id, id));
      if (!row) throw new NotFoundError('Recipient not found');
      assertVersion(row.version, expected, 'recipient'); // Increment 132 (F4 phase 1)
      const [notice] = await tx.db.select().from(icwaNotice).where(eq(icwaNotice.id, row.noticeId));
      if (notice) await this.access.assertWritable(tx, notice.childPersonId, notice.caseId);
      await assertCodes(tx, this.codes, [
        { field: 'response', table: 'tribal-response', value: input.response ?? null },
      ]);
      const saved = await tx.db
        .update(icwaNoticeRecipient)
        .set({
          receivedOn: input.receivedOn ?? row.receivedOn,
          response: input.response ?? row.response,
          respondedOn: input.respondedOn ?? row.respondedOn,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(icwaNoticeRecipient.id, id), eq(icwaNoticeRecipient.version, row.version)))
        .returning({ id: icwaNoticeRecipient.id });
      if (!saved.length)
        throw new ConcurrencyConflictError('Someone else changed this recipient. Reload it.');
      await this.audit(tx, notice?.childPersonId ?? id, 'icwa.recipient-updated', {
        recipient: row.name,
        ...input,
      });
      return { id };
    });
  }

  /** The court gate (FR4.78, FR5.66; 25 CFR 23.111). */
  async hearingGate(tx: Tx, childId: string, hearing: { id: string; type: string; on: string }) {
    const rule =
      (await this.defs.decide(tx, ICWA_GATED_HEARINGS_TABLE, { hearingType: hearing.type })).outputs[0] ?? {};
    if (rule['gated'] !== true) return { allowed: true, reason: 'Not a gated hearing' };
    if (!(await reasonToKnow(tx, childId))) return { allowed: true, reason: 'No reason to know' };
    const days = Number(rule['noticeDays'] ?? 10);
    const notices = await tx.db
      .select()
      .from(icwaNotice)
      .where(and(eq(icwaNotice.childPersonId, childId), eq(icwaNotice.status, 'sent')));
    const latest = new Date(Date.parse(`${hearing.on}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);
    const forHearing = notices.filter((n) => n.hearingId === hearing.id || n.hearingOn === hearing.on);
    let ok = forHearing.some((n) => (n.sentOn ?? '9999') <= latest);
    // Counted from the tribes' receipt instead (Q16-1): every tribe on a notice received it in time.
    if (rule['countFrom'] === 'received') {
      ok = false;
      for (const n of forHearing) {
        const tribes = (
          await tx.db.select().from(icwaNoticeRecipient).where(eq(icwaNoticeRecipient.noticeId, n.id))
        ).filter((r) => r.kind === 'tribe');
        if (tribes.length && tribes.every((r) => (r.receivedOn ?? '9999') <= latest)) ok = true;
      }
    }
    return ok
      ? { allowed: true, reason: 'ICWA notice sent in time' }
      : {
          allowed: false,
          reason: `ICWA notice must be ${rule['countFrom'] === 'received' ? 'received by every tribe' : 'sent'} at least ${days} days before this hearing (25 CFR 23.111).`,
        };
  }

  private async child(tx: Tx, childId: string) {
    const [p] = await this.persons.summaries(tx, [childId]);
    if (!p) throw new NotFoundError('Person not found');
    return p;
  }

  private async notFuture(tx: Tx, field: string, on: string) {
    if (on > (await this.calendar.today(tx)))
      throw fieldError(field, 'IN_FUTURE', 'The date cannot be in the future.');
  }

  private owned(actor: ActorContext, childId: string) {
    return {
      agencyId: actor.agencyId,
      childPersonId: childId,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    };
  }

  private audit(tx: Tx, childId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: 'person', entityId: childId, after });
  }
}
