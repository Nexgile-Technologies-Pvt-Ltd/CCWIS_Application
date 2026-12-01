import { randomUUID } from 'node:crypto';
import { ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { creditCheck, removalEpisode } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  SCHEDULED_JOBS,
  type ScheduledJobs,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { CASEWORK_EVENTS, SERVICE_CASE_RECORD } from '../casework.api.js';
import { loadCase } from './casework.store.js';

const WORKFLOW = 'casework.credit-check';
const PARAMETERS = 'casework.credit-check-parameters';
const REVIEW_TIMER = 'credit-report-review-due';
/** Increment 64 (Q51-1): the monthly eligibility run. */
export const ELIGIBILITY_JOB = 'casework.credit-check-eligibility';
const BUREAUS = ['equifax', 'experian', 'transunion'] as const;

type Row = typeof creditCheck.$inferSelect;
interface Result {
  readonly bureau: string;
  readonly outcome: 'no-record' | 'record' | 'failed';
  readonly receivedOn: string;
  readonly note: string | null;
}

const bad = (field: string, message: string) =>
  new ValidationError(message, [{ field, code: 'INVALID', message }]);

/** Whole years from the birth date to the day (`YYYY-MM-DD`). */
export function ageOn(birthDate: string, day: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/**
 * Youth credit checks (42 U.S.C. 675(5)(I); Minnesota RFP flow `mn-wf-youth-credit-report`;
 * increment 51). The state batch administrator finds the eligible youth: in care, at least the
 * start age, and no check within the interval (`casework.credit-check-parameters`). A youth with an
 * SSN on file is ready for the batch; without one the check is blocked until the family worker
 * records another verification (FR4.181). The batch is sent to the three bureaus
 * (`casework.CreditCheckBatch.Submitted`); the administrator records each bureau's result (FR4.197);
 * once all are in, the family worker has the review timeframe to go through them with the youth.
 */
@Injectable()
export class CreditChecks implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(SCHEDULED_JOBS) private readonly jobs: ScheduledJobs,
  ) {}

  /**
   * Q51-1 (increment 64): eligibility also runs by itself each month, on the agency's
   * `auto-identify-day` (0 turns it off); the administrator's button still works any time.
   */
  onModuleInit(): void {
    this.jobs.register({
      key: ELIGIBILITY_JOB,
      due: async (tx) => {
        const day = await this.parameter(tx, 'auto-identify-day');
        const today = await this.today(tx);
        return day > 0 && Number(today.slice(8, 10)) >= day ? today.slice(0, 7) : null;
      },
      run: async (tx) => ({ ...(await this.identifyIn(tx)) }),
    });
  }

  private async parameter(tx: Tx, setting: string): Promise<number> {
    return Number((await this.defs.decide(tx, PARAMETERS, { setting })).outputs[0]?.['value'] ?? 0);
  }

  private async today(tx: Tx): Promise<string> {
    return new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(tx.now);
  }

  /** Creates this period's checks for the eligible youth in care. */
  identify(actor: ActorContext) {
    return this.uow.run(actor, (tx) => this.identifyIn(tx));
  }

  private async identifyIn(tx: Tx): Promise<{ ready: number; blocked: number }> {
    const actor = tx.actor;
    const today = await this.today(tx);
    const startAge = await this.parameter(tx, 'start-age');
    // Q51-2 (increment 64): youth in extended foster care keep their checks until the end age.
    const endAge = (await this.parameter(tx, 'end-age')) || Number.POSITIVE_INFINITY;
    const since = new Date(tx.now);
    since.setUTCMonth(since.getUTCMonth() - (await this.parameter(tx, 'interval-months')));
    const removals = await tx.db
      .select()
      .from(removalEpisode)
      .where(inArray(removalEpisode.status, ['in-care', 'exit-requested']));
    const people = new Map(
      (await this.persons.summaries(tx, [...new Set(removals.map((r) => r.childPersonId))])).map((p) => [
        p.id,
        p,
      ]),
    );
    const recent = removals.length
      ? await tx.db
          .select({ personId: creditCheck.personId, createdAt: creditCheck.createdAt })
          .from(creditCheck)
          .where(inArray(creditCheck.personId, [...people.keys()]))
      : [];
    const checked = new Set(recent.filter((c) => c.createdAt >= since).map((c) => c.personId));
    const types = await this.persons.identifierTypes(tx, [...people.keys()]);
    const { version } = await this.defs.currentWorkflow(tx, WORKFLOW);
    let ready = 0;
    let blocked = 0;
    for (const r of removals) {
      const birth = people.get(r.childPersonId)?.birthDate;
      const age = birth ? ageOn(birth, today) : null;
      if (age === null || age < startAge || age >= endAge || checked.has(r.childPersonId)) continue;
      checked.add(r.childPersonId);
      const ssn = (types.get(r.childPersonId) ?? []).includes('ssn');
      await tx.db.insert(creditCheck).values({
        agencyId: actor.agencyId,
        caseId: r.caseId,
        personId: r.childPersonId,
        removalId: r.id,
        status: ssn ? 'validated' : 'blocked',
        workflowVersion: version,
        identityMethod: ssn ? 'ssn' : null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      if (ssn) ready += 1;
      else blocked += 1;
    }
    await tx.audit({
      action: 'casework.credit-checks-identified',
      entityType: SERVICE_CASE_RECORD,
      entityId: actor.agencyId,
      after: { ready, blocked },
    });
    return { ready, blocked };
  }

  /** Every check, newest first, for the state batch administrator. */
  list(actor: ActorContext) {
    return this.uow.run(actor, async (tx) =>
      this.decorate(
        tx,
        await tx.db.select().from(creditCheck).orderBy(desc(creditCheck.createdAt)).limit(500),
      ),
    );
  }

  /** The checks of a case's youth, for the family worker and supervisor (or the administrator). */
  forCase(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const c = await loadCase(tx, caseId);
      const involved = [c.familyWorkerId, c.supervisorId].includes(actor.userId);
      if (!involved && !caps.includes('casework.credit-check.batch'))
        throw new ForbiddenError('This case is not assigned to you.');
      const rows = await tx.db
        .select()
        .from(creditCheck)
        .where(eq(creditCheck.caseId, caseId))
        .orderBy(desc(creditCheck.createdAt));
      return {
        canWork: caps.includes('casework.credit-check.use') && c.familyWorkerId === actor.userId,
        checks: await this.decorate(tx, rows),
      };
    });
  }

  /** The family worker verifies the youth's identity: the SSN now on file, or another verification. */
  validate(
    actor: ActorContext,
    id: string,
    input: { method: 'ssn' | 'alternative'; note?: string | undefined },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.familyWorker(tx, actor, id);
      const next = await this.plan(tx, row, 'validate', actor, caps);
      if (
        input.method === 'ssn' &&
        !((await this.persons.identifierTypes(tx, [row.personId])).get(row.personId) ?? []).includes('ssn')
      )
        throw bad('method', "Record the youth's Social Security number on their person record first.");
      if (input.method === 'alternative' && (input.note ?? '').trim().length < 10)
        throw bad('note', 'Describe how the identity was verified.');
      await this.save(tx, row, {
        status: next,
        identityMethod: input.method,
        identityNote: input.note?.trim() || null,
      });
      await tx.audit({
        action: 'casework.credit-check-validated',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id, method: input.method },
      });
      return this.load(tx, id);
    });
  }

  /** Sends every validated check in one batch (FR4.207). */
  submitBatch(actor: ActorContext, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db.select().from(creditCheck).where(eq(creditCheck.status, 'validated'));
      if (rows.length === 0) throw new ValidationError('No check is ready for a batch.', []);
      const batchId = randomUUID();
      const today = await this.today(tx);
      for (const row of rows) {
        const next = await this.plan(tx, row, 'submit', actor, caps);
        const kept = ((row.results as Result[] | null) ?? []).filter((r) => r.outcome !== 'failed');
        await this.save(tx, row, { status: next, batchId, submittedOn: today, results: kept });
      }
      await tx.publish({
        name: CASEWORK_EVENTS.creditCheckBatchSubmitted,
        aggregateId: batchId,
        payload: { count: rows.length, bureaus: [...BUREAUS] },
      });
      await tx.audit({
        action: 'casework.credit-check-batch-submitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: batchId,
        after: { count: rows.length },
      });
      return { batchId, count: rows.length };
    });
  }

  /** One bureau's result; when every bureau has answered without failure, the review starts. */
  recordResult(
    actor: ActorContext,
    id: string,
    input: { bureau: string; outcome: Result['outcome']; note?: string | undefined },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (row.status !== 'submitted')
        throw bad('bureau', 'Results are recorded for a check sent to the bureaus.');
      await assertCodes(tx, this.codes, [{ field: 'bureau', table: 'credit-bureau', value: input.bureau }]);
      const today = await this.today(tx);
      const results: Result[] = [
        ...((row.results as Result[] | null) ?? []).filter((r) => r.bureau !== input.bureau),
        { bureau: input.bureau, outcome: input.outcome, receivedOn: today, note: input.note?.trim() || null },
      ];
      const complete = BUREAUS.every((b) => results.some((r) => r.bureau === b && r.outcome !== 'failed'));
      const status = complete ? await this.plan(tx, row, 'receive', actor, caps) : row.status;
      await this.save(tx, row, { results, status });
      if (complete) {
        const c = await loadCase(tx, row.caseId);
        await this.timers.start(tx, {
          recordType: SERVICE_CASE_RECORD,
          recordId: row.caseId,
          key: `${REVIEW_TIMER}:${row.id}`,
          label: 'Review the credit reports with the youth',
          dueAt: addHours(tx.now, (await this.parameter(tx, 'review-days')) * 24),
          ...(c.familyWorkerId ? { ownerUserId: c.familyWorkerId } : {}),
          ruleRef: `${PARAMETERS}#review-days`,
        });
      }
      await tx.audit({
        action: 'casework.credit-check-result',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id, ...input },
      });
      return this.load(tx, id);
    });
  }

  /** Sends a check whose bureau failed again in the next batch. */
  resubmit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (!((row.results as Result[] | null) ?? []).some((r) => r.outcome === 'failed'))
        throw bad('id', 'Only a check with a failed bureau is sent again.');
      await this.save(tx, row, { status: await this.plan(tx, row, 'resubmit', actor, caps) });
      await tx.audit({
        action: 'casework.credit-check-resubmitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id },
      });
      return this.load(tx, id);
    });
  }

  /** The family worker went through the reports with the youth; disputes are noted. */
  review(
    actor: ActorContext,
    id: string,
    input: {
      reviewedOn: string;
      note: string;
      disputeFiledOn?: string | undefined;
      disputeNote?: string | undefined;
    },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.familyWorker(tx, actor, id);
      const next = await this.plan(tx, row, 'review', actor, caps);
      const today = await this.today(tx);
      if (input.reviewedOn > today) throw bad('reviewedOn', 'The review date cannot be in the future.');
      if (input.disputeFiledOn && !(input.disputeNote ?? '').trim())
        throw bad('disputeNote', 'Describe what was disputed.');
      await this.save(tx, row, {
        status: next,
        reviewedOn: input.reviewedOn,
        reviewNote: input.note.trim(),
        disputeFiledOn: input.disputeFiledOn ?? null,
        disputeNote: input.disputeNote?.trim() || null,
      });
      await this.timers.satisfy(tx, row.caseId, `${REVIEW_TIMER}:${row.id}`);
      await tx.audit({
        action: 'casework.credit-check-reviewed',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { id, dispute: Boolean(input.disputeFiledOn) },
      });
      return this.load(tx, id);
    });
  }

  private async decorate(tx: Tx, rows: Row[]) {
    const people = new Map(
      (await this.persons.summaries(tx, [...new Set(rows.map((r) => r.personId))])).map((p) => [p.id, p]),
    );
    const numbers = new Map<string, string>();
    const out = [];
    for (const r of rows) {
      if (!numbers.has(r.caseId)) numbers.set(r.caseId, (await loadCase(tx, r.caseId)).caseNumber);
      const p = people.get(r.personId);
      out.push({
        ...r,
        youthName: p ? `${p.givenName} ${p.familyName}` : 'Unknown person',
        caseNumber: numbers.get(r.caseId) ?? '',
      });
    }
    return out;
  }

  private async familyWorker(tx: Tx, actor: ActorContext, id: string): Promise<Row> {
    const row = await this.load(tx, id);
    const c = await loadCase(tx, row.caseId);
    if (c.familyWorkerId !== actor.userId)
      throw new ForbiddenError("Only the youth's family worker works this check.");
    return row;
  }

  private async plan(tx: Tx, row: Row, action: string, actor: ActorContext, caps: readonly string[]) {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    return planTransition(definition, row.status, action, { userId: actor.userId, roles: caps }).to;
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(creditCheck).where(eq(creditCheck.id, id));
    if (!row) throw new NotFoundError('Credit check not found');
    return row;
  }

  private async save(tx: Tx, row: Row, changes: Partial<Row>) {
    await tx.db
      .update(creditCheck)
      .set({ ...changes, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(creditCheck.id, row.id));
  }
}
