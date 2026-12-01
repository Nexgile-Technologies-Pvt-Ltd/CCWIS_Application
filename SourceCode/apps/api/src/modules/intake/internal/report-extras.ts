import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { allegation, intakeContact, quickPerson, report, reportParticipant } from '@ccwis/db';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  PERSON_DIRECTORY,
  type PersonDirectory,
  QUICK_PERSON_LOG,
  type QuickPersonActivity,
  type QuickPersonLog,
} from '../../person/person.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { ReportDecisionService } from './report-decision.service.js';
import { assertReportEditable } from './report-editable.js';
import { loadReport, participantsOf, saveReport } from './report.store.js';

const RECORD_TYPE = 'intake.report';

/** The report's quick persons and intake contacts, for the report view. */
export async function reportExtrasOf(tx: Tx, reportId: string) {
  const quick = await tx.db
    .select()
    .from(quickPerson)
    .where(and(eq(quickPerson.reportId, reportId), isNull(quickPerson.deletedAt)))
    .orderBy(asc(quickPerson.createdAt));
  const contacts = await tx.db
    .select()
    .from(intakeContact)
    .where(and(eq(intakeContact.reportId, reportId), isNull(intakeContact.deletedAt)))
    .orderBy(desc(intakeContact.occurredAt));
  return {
    quickPersons: quick.map((q) => ({
      id: q.id,
      givenName: q.givenName,
      familyName: q.familyName,
      birthDate: q.birthDate,
      age: q.age,
      sex: q.sex,
      roles: q.roles,
      resolvedPersonId: q.resolvedPersonId,
    })),
    intakeContacts: contacts.map((c) => ({
      id: c.id,
      occurredAt: c.occurredAt.toISOString(),
      type: c.type,
      method: c.method,
      contactName: c.contactName,
      participantIds: c.participantIds,
      summary: c.summary,
    })),
  };
}

/**
 * CJAMS intake extras (increment 98): Quick Person Details noted while taking the call and resolved
 * later to a person record (which adds them to the report with the card's roles); the Contact tab
 * (contacts made while screening); and the CPS history clearance — each person's earlier reports,
 * with the investigation's disposition and the findings that name them.
 */
@Injectable()
export class ReportExtrasService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    private readonly decisions: ReportDecisionService,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(QUICK_PERSON_LOG) private readonly quickLog: QuickPersonLog,
  ) {}

  addQuick(actor: ActorContext, reportId: string, input: QuickInput) {
    return this.work(actor, reportId, true, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'roles', table: 'participant-role', value: input.roles },
        { field: 'sex', table: 'sex', value: input.sex ?? null },
      ]);
      const [row] = await tx.db
        .insert(quickPerson)
        .values({
          agencyId: actor.agencyId,
          reportId,
          givenName: input.givenName,
          familyName: input.familyName,
          birthDate: input.birthDate ?? null,
          age: input.age ?? null,
          sex: input.sex ?? null,
          roles: input.roles,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: quickPerson.id });
      await this.logQuick(tx, reportId, { id: row!.id, ...input, resolvedPersonId: null }, 'added');
      await this.audit(tx, reportId, 'report.quick-person-added', {
        quickPersonId: row!.id,
        roles: input.roles,
      });
      return row!.id;
    });
  }

  /** The card is searched and resolved to a person, who joins the report with the card's roles. */
  resolveQuick(actor: ActorContext, reportId: string, quickId: string, personId: string) {
    return this.work(actor, reportId, true, async (tx, row) => {
      const card = await this.card(tx, reportId, quickId);
      if (card.resolvedPersonId) throw new InvalidTransitionError('This card has already been added.');
      if (!(await this.persons.summaries(tx, [personId])).length) throw new NotFoundError('Person not found');
      const existing = (await participantsOf(tx, reportId)).find((p) => p.personId === personId);
      if (existing) {
        const roles = [...new Set([...existing.roles, ...card.roles])];
        await tx.db
          .update(reportParticipant)
          .set({ roles, updatedBy: actor.userId, updatedAt: tx.now })
          .where(eq(reportParticipant.id, existing.id));
      } else
        await tx.db.insert(reportParticipant).values({
          agencyId: actor.agencyId,
          reportId,
          personId,
          roles: card.roles,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await tx.db
        .update(quickPerson)
        .set({
          resolvedPersonId: personId,
          version: card.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(quickPerson.id, quickId));
      await saveReport(tx, row, {});
      await this.logQuick(tx, reportId, { ...card, resolvedPersonId: personId }, 'resolved');
      await this.audit(tx, reportId, 'report.quick-person-resolved', { quickPersonId: quickId, personId });
      return quickId;
    });
  }

  removeQuick(actor: ActorContext, reportId: string, quickId: string) {
    return this.work(actor, reportId, true, async (tx) => {
      const card = await this.card(tx, reportId, quickId);
      await tx.db
        .update(quickPerson)
        .set({ deletedAt: tx.now, version: card.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(quickPerson.id, quickId));
      await this.logQuick(tx, reportId, card, 'removed-at-intake');
      await this.audit(tx, reportId, 'report.quick-person-removed', { quickPersonId: quickId });
      return quickId;
    });
  }

  /** Contacts are recorded while the report is open or with the supervisor, not after the decision. */
  addContact(actor: ActorContext, reportId: string, input: ContactInput) {
    return this.work(actor, reportId, false, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'type', table: 'intake-contact-type', value: input.type },
        { field: 'method', table: 'intake-contact-method', value: input.method },
      ]);
      if (new Date(input.occurredAt) > tx.now) fail('occurredAt', 'The contact cannot be in the future.');
      const onReport = new Set((await participantsOf(tx, reportId)).map((p) => p.id));
      if ((input.participantIds ?? []).some((id) => !onReport.has(id)))
        fail('participantIds', 'Choose people on the report.');
      const [row] = await tx.db
        .insert(intakeContact)
        .values({
          agencyId: actor.agencyId,
          reportId,
          occurredAt: new Date(input.occurredAt),
          type: input.type,
          method: input.method,
          contactName: input.contactName,
          participantIds: input.participantIds ?? [],
          summary: input.summary,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: intakeContact.id });
      await this.audit(tx, reportId, 'report.contact-added', { contactId: row!.id, type: input.type });
      return row!.id;
    });
  }

  /** CPS history clearance: each person's other reports, newest first, with dispositions and findings. */
  historyClearance(actor: ActorContext, reportId: string) {
    return this.uow.run(actor, async (tx) => {
      await loadReport(tx, reportId);
      const people = await participantsOf(tx, reportId);
      const personIds = people.map((p) => p.personId);
      if (!personIds.length) return { persons: [] };
      const others = await tx.db
        .select({
          participantId: reportParticipant.id,
          personId: reportParticipant.personId,
          roles: reportParticipant.roles,
          reportId: report.id,
          reportNumber: report.reportNumber,
          receivedAt: report.receivedAt,
          purpose: report.purpose,
          decision: report.decision,
          pathway: report.pathway,
          investigationId: report.investigationId,
        })
        .from(reportParticipant)
        .innerJoin(report, eq(report.id, reportParticipant.reportId))
        .where(
          and(
            inArray(reportParticipant.personId, personIds),
            ne(reportParticipant.reportId, reportId),
            isNull(reportParticipant.deletedAt),
            isNull(report.deletedAt),
          ),
        )
        .orderBy(desc(report.receivedAt));
      const outcomes = await this.decisions.investigationHistory(tx, [
        ...new Set(others.map((o) => o.investigationId).filter((x): x is string => !!x)),
      ]);
      const allegations = others.length
        ? await tx.db
            .select()
            .from(allegation)
            .where(
              and(
                inArray(allegation.reportId, [...new Set(others.map((o) => o.reportId))]),
                isNull(allegation.deletedAt),
              ),
            )
        : [];
      const summaries = new Map((await this.persons.summaries(tx, personIds)).map((p) => [p.id, p]));
      return {
        persons: people.map((p) => {
          const s = summaries.get(p.personId);
          return {
            personId: p.personId,
            name: s ? `${s.givenName} ${s.familyName}` : 'Unknown person',
            reports: others
              .filter((o) => o.personId === p.personId)
              .map((o) => {
                const outcome = o.investigationId ? outcomes.get(o.investigationId) : undefined;
                const mine = allegations.filter(
                  (a) =>
                    a.victimParticipantId === o.participantId ||
                    a.maltreatorParticipantId === o.participantId,
                );
                return {
                  reportNumber: o.reportNumber,
                  receivedAt: o.receivedAt.toISOString(),
                  purpose: o.purpose,
                  roles: o.roles,
                  decision: o.decision,
                  pathway: o.pathway,
                  caseNumber: outcome?.caseNumber ?? null,
                  disposition: outcome?.disposition ?? null,
                  findings: mine.map((a) => ({
                    type: a.type,
                    as: a.victimParticipantId === o.participantId ? 'victim' : 'maltreator',
                    finding: outcome?.findings.get(a.id) ?? null,
                  })),
                };
              }),
          };
        }),
      };
    });
  }

  private async card(tx: Tx, reportId: string, quickId: string) {
    const [card] = await tx.db
      .select()
      .from(quickPerson)
      .where(
        and(eq(quickPerson.id, quickId), eq(quickPerson.reportId, reportId), isNull(quickPerson.deletedAt)),
      );
    if (!card) throw new NotFoundError('Quick person not found');
    return card;
  }

  private work<T>(
    actor: ActorContext,
    reportId: string,
    draftOnly: boolean,
    fn: (tx: Tx, row: Awaited<ReturnType<typeof loadReport>>) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, reportId);
      // Increment 125: report changes follow assertReportEditable (the reviewing supervisor too);
      // contacts are recorded by intake staff until the decision.
      if (draftOnly) await assertReportEditable(tx, row, this.approvals, this.users);
      else if (!['draft', 'returned', 'pending-approval'].includes(row.status))
        throw new InvalidTransitionError('This report has been decided and can no longer be changed.');
      return { id: await fn(tx, row) };
    });
  }

  private audit(tx: Tx, reportId: string, action: string, after: unknown) {
    return tx.audit({ action, entityType: RECORD_TYPE, entityId: reportId, after });
  }

  /** Increment 213 (C-1.2): an entry of the quick person history. */
  private logQuick(
    tx: Tx,
    reportId: string,
    card: { id: string; givenName: string; familyName: string; resolvedPersonId: string | null },
    activity: QuickPersonActivity,
  ) {
    const { id: cardId, givenName, familyName, resolvedPersonId: personId } = card;
    return this.quickLog.record(tx, {
      recordType: RECORD_TYPE,
      recordId: reportId,
      ...{ cardId, givenName, familyName, personId, activity },
    });
  }
}

function fail(field: string, message: string): never {
  throw new ValidationError(message, [{ field, code: 'INVALID', message }]);
}

const code = z.string().trim().min(1).max(64);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const QuickBody = z
  .object({
    givenName: z.string().trim().min(1).max(100),
    familyName: z.string().trim().min(1).max(100),
    birthDate: date.optional(),
    age: z.number().int().min(0).max(120).optional(),
    sex: code.optional(),
    roles: z.array(code).min(1).max(10),
  })
  .strict();
type QuickInput = z.infer<typeof QuickBody>;
const ResolveBody = z.object({ personId: z.string().uuid() });
const ContactBody = z
  .object({
    occurredAt: z.string().datetime({ offset: true }),
    type: code,
    method: code,
    contactName: z.string().trim().min(2).max(200),
    participantIds: z.array(z.string().uuid()).max(30).optional(),
    summary: z.string().trim().min(5).max(8000),
  })
  .strict();
type ContactInput = z.infer<typeof ContactBody>;

/** Quick persons, intake contacts and the CPS history clearance (increment 98). */
@Controller('intake/reports')
export class ReportExtrasController {
  constructor(private readonly extras: ReportExtrasService) {}

  @Post(':id/quick-persons')
  @RequirePermission('intake.report.use', 'use')
  addQuick(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.extras.addQuick(a, id, parseBody(QuickBody, b));
  }

  @Post(':id/quick-persons/:quickId/resolve')
  @RequirePermission('intake.report.use', 'use')
  resolveQuick(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('quickId', ParseUUIDPipe) quickId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.extras.resolveQuick(a, id, quickId, parseBody(ResolveBody, b).personId);
  }

  @Post(':id/quick-persons/:quickId/remove')
  @RequirePermission('intake.report.use', 'use')
  removeQuick(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('quickId', ParseUUIDPipe) quickId: string,
    @CurrentActor() a: ActorContext,
  ) {
    return this.extras.removeQuick(a, id, quickId);
  }

  @Post(':id/contacts')
  @RequirePermission('intake.report.use', 'use')
  addContact(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.extras.addContact(a, id, parseBody(ContactBody, b));
  }

  @Get(':id/history-clearance')
  @RequirePermission('intake.report.read', 'read')
  history(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.extras.historyClearance(a, id);
  }
}
