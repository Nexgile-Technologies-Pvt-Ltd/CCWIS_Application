import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { subsidyAgreement, subsidyChange, subsidyRatePeriod } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  GAP_STEP_GUARD,
  type GapStepGuard,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalOutcome,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import {
  EXTENSION_REDETERMINATION,
  extensionEffectiveOn,
  extensionViolations,
  rateToEndOnSwitch,
  type SubsidyChangeKind,
  switchProviders,
  switchViolations,
} from './subsidy-change-facts.js';
import { readSubsidyParameters, SUBSIDY_WORKFLOW_KEYS } from './subsidy-parameters.js';
import { type AgreementRow, refuse, SubsidyRateChecks } from './subsidy-rate-checks.js';
import { effectiveAgreementEnd, type SubsidyProgram } from './subsidy-rates.js';

export type ChangeRow = typeof subsidyChange.$inferSelect;
const FLOW = SUBSIDY_WORKFLOW_KEYS.change;
/** The approval kind and subject of a change (inbox group "Guardianship and adoption", v6). */
export const CHANGE_KIND = 'finance.subsidy-change';
/** The guardianship planning step that hosts the agreement changes (`casework.gap-step-order`). */
export const CHANGE_STEP = 'agreement';
const SWITCH_REASONS = 'subsidy-switch-reason';
const PROGRAM_WORD: Record<SubsidyProgram, string> = { guardianship: 'Guardianship', adoption: 'Adoption' };
const PERSON_WORD: Record<SubsidyProgram, string> = {
  guardianship: 'guardian',
  adoption: 'adoptive parent',
};

/** What the worker enters to switch the primary guardian or adoptive parent. */
export interface SwitchInput {
  readonly effectiveOn: string;
  /** Code value of `subsidy-switch-reason` (death, divorce or separation…). */
  readonly reason: string;
  readonly notes?: string | null | undefined;
  /** The new primary as the form showed it (must be the current secondary). */
  readonly toProviderRefId?: string | null | undefined;
}

/** What the worker enters to extend the agreement past 18. */
export interface ExtensionInput {
  readonly extendTo: string;
  readonly reason?: string | null | undefined;
  readonly notes?: string | null | undefined;
}

/**
 * Increment 279 (GAP1-43; the client documents' "switch provider" rule; workflow
 * `finance.subsidy-change`, guard `change-valid`): changes to an approved guardianship or adoption
 * subsidy agreement, both sent to the case supervisor at once.
 *
 * - Switch the guardian / adoptive parent (death, divorce…): only when both persons have their own
 *   provider ID. On approval the approved rate period paying on the effective date ends on that date
 *   (its approved end too, so the payment run of 273 stops paying the old primary), the agreement's
 *   primary and secondary providers change places, and the worker adds a new rate period for the new
 *   primary from the day after.
 * - Extension past 18: the agreement's end moves (`extended_to`) to at most the day before the 21st
 *   birthday (`max-extended-age`); the payment run reads the end in force.
 *
 * Finance and approvals: second human review required.
 */
@Injectable()
export class SubsidyChanges implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(GAP_STEP_GUARD) private readonly steps: GapStepGuard,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    readonly checks: SubsidyRateChecks,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [CHANGE_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // The inbox opens the agreement changes of the guardianship (Agreement step) or adoption case.
      link: (recordId, _granted, subject) =>
        subject?.subjectId
          ? `/app/casework/cases/${recordId}/subsidy-changes/${subject.subjectId}`
          : undefined,
    });
  }

  /** Switch the primary guardian or adoptive parent, sent for approval at once. */
  requestSwitch(actor: ActorContext, agreementId: string, input: SwitchInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const a = await this.agreement(tx, agreementId);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      await assertCodes(tx, this.codes, [{ field: 'reason', table: SWITCH_REASONS, value: input.reason }]);
      const { from, to } = await this.providersOf(tx, a);
      if (input.toProviderRefId && input.toProviderRefId !== to)
        refuse(
          [
            {
              code: 'switch-provider-changed',
              message: 'The guardians or adoptive parents changed. Reload the agreement.',
            },
          ],
          'toProviderRefId',
        );
      const violations = switchViolations({
        program: a.program as SubsidyProgram,
        fromProviderRefId: from,
        toProviderRefId: to,
        effectiveOn: input.effectiveOn,
        agreementStartOn: a.startOn,
        agreementEndOn: effectiveAgreementEnd(a),
        periods: await this.checks.periods(tx, a.id),
        changes: await this.rows(tx, a.id),
      });
      if (violations.length)
        refuse(violations, violations[0]!.code === 'switch-provider-ids' ? 'toProviderRefId' : 'effectiveOn');
      const row = await this.insert(tx, a, actor, caps, {
        kind: 'switch-payee',
        effectiveOn: input.effectiveOn,
        fromProviderRefId: from,
        toProviderRefId: to,
        reason: input.reason,
        notes: input.notes?.trim() || null,
      });
      const word = PERSON_WORD[a.program as SubsidyProgram];
      await this.send(tx, a, ctx, row, `Switch the primary ${word} from ${input.effectiveOn}`);
      await this.audit(tx, a, 'finance.subsidy-change-submitted', {
        changeId: row.id,
        kind: row.kind,
        effectiveOn: row.effectiveOn,
        fromProviderRefId: from,
        toProviderRefId: to,
      });
      return row;
    });
  }

  /** Extend the agreement past 18 (before the 21st birthday), sent for approval at once. */
  requestExtension(actor: ActorContext, agreementId: string, input: ExtensionInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const a = await this.agreement(tx, agreementId);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      const currentEndOn = effectiveAgreementEnd(a);
      await this.assertExtension(tx, a, input.extendTo, await this.rows(tx, a.id));
      const row = await this.insert(tx, a, actor, caps, {
        kind: 'extension',
        effectiveOn: extensionEffectiveOn(currentEndOn!),
        extendTo: input.extendTo,
        reason: input.reason?.trim() || null,
        notes: input.notes?.trim() || null,
      });
      await this.send(tx, a, ctx, row, `Extend the agreement to ${input.extendTo}`);
      await this.audit(tx, a, 'finance.subsidy-change-submitted', {
        changeId: row.id,
        kind: row.kind,
        currentEndOn,
        extendTo: input.extendTo,
      });
      return row;
    });
  }

  /**
   * The supervisor's decision: Approved applies the change (switch: the rate period ends, the
   * providers change places; extension: the end moves); Denied needs a reason and changes nothing.
   */
  private async decide(
    tx: Tx,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<ApprovalOutcome> {
    const { a, row } = await this.load(tx, r.subjectId);
    const definition = await this.defs.workflowAt(tx, FLOW, row.workflowVersion);
    const action = d === 'approve' ? 'approve' : 'deny';
    const next = planTransition(definition, row.status, action, actor);
    const decided = { decidedBy: actor.userId, decidedAt: tx.now, decisionNote: note?.trim() || null };
    if (action === 'deny') {
      if (!decided.decisionNote)
        throw new ValidationError('Give the reason for the denial.', [
          { field: 'note', code: 'REQUIRED', message: 'Enter the reason' },
        ]);
      await this.save(tx, row, { ...decided, status: next.to });
      await this.audit(tx, a, 'finance.subsidy-change-denied', {
        changeId: row.id,
        kind: row.kind,
        note: decided.decisionNote,
      });
      return { toast: 'Change denied and returned to the worker.' };
    }
    assertCanApprove(definition, 'approve', r.submittedBy, actor);
    const others = (await this.rows(tx, a.id)).filter((c) => c.id !== row.id);
    if (row.kind === 'extension') {
      await this.assertExtension(tx, a, row.extendTo!, others);
      await this.saveAgreement(tx, a, { extendedTo: row.extendTo });
      await this.save(tx, row, { ...decided, status: next.to });
      await this.audit(tx, a, 'finance.subsidy-change-approved', {
        changeId: row.id,
        kind: row.kind,
        endOn: a.endOn,
        extendedTo: row.extendTo,
      });
      return { toast: 'Extension approved: the agreement end date moved.' };
    }
    return this.approveSwitch(tx, a, row, others, { ...decided, status: next.to });
  }

  /** A switch on approval (checked again: the rate periods may have changed since it was sent). */
  private async approveSwitch(
    tx: Tx,
    a: AgreementRow,
    row: ChangeRow,
    others: readonly ChangeRow[],
    decided: Partial<ChangeRow>,
  ): Promise<ApprovalOutcome> {
    const { from, to } = await this.providersOf(tx, a);
    if (from !== row.fromProviderRefId || to !== row.toProviderRefId)
      throw new InvalidTransitionError(
        'The guardians or adoptive parents changed after this switch was sent. Deny it and send a new one.',
      );
    const periods = await this.checks.periods(tx, a.id);
    const violations = switchViolations({
      program: a.program as SubsidyProgram,
      fromProviderRefId: from,
      toProviderRefId: to,
      effectiveOn: row.effectiveOn,
      agreementStartOn: a.startOn,
      agreementEndOn: effectiveAgreementEnd(a),
      periods,
      changes: others,
    });
    if (violations.length) refuse(violations, 'effectiveOn');
    const ending = rateToEndOnSwitch(row.effectiveOn, periods);
    if (ending) {
      const p = periods.find((x) => x.id === ending.period.id)!;
      // The ended period keeps paying the old primary up to the effective date (273 reads its payee,
      // else the agreement's first provider, which now is the new primary).
      const [saved] = await tx.db
        .update(subsidyRatePeriod)
        .set({
          endOn: ending.endOn,
          approvedEndOn: ending.endOn,
          providerRefId: p.providerRefId ?? from,
          version: p.version + 1,
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(subsidyRatePeriod.id, p.id), eq(subsidyRatePeriod.version, p.version)))
        .returning();
      if (!saved) throw new ConcurrencyConflictError('Someone else changed the rate period. Reload it.');
      await this.audit(tx, a, 'finance.subsidy-rate-ended-by-switch', {
        ratePeriodId: p.id,
        changeId: row.id,
        endOn: ending.endOn,
        previousEndOn: p.approvedEndOn ?? p.endOn,
      });
    }
    await this.saveAgreement(tx, a, { provider1RefId: to, provider2RefId: from });
    await this.save(tx, row, { ...decided, ratePeriodId: ending?.period.id ?? null });
    await this.audit(tx, a, 'finance.subsidy-change-approved', {
      changeId: row.id,
      kind: row.kind,
      effectiveOn: row.effectiveOn,
      fromProviderRefId: from,
      toProviderRefId: to,
      ratePeriodId: ending?.period.id ?? null,
    });
    const word = PERSON_WORD[a.program as SubsidyProgram];
    return {
      toast: ending
        ? `Switch approved. The rate period ended on the effective date; the worker adds a new rate period for the new primary ${word}.`
        : `Switch approved. The worker adds a new rate period for the new primary ${word}.`,
    };
  }

  /** Guard `change-valid` for an extension. */
  private async assertExtension(tx: Tx, a: AgreementRow, extendTo: string, changes: readonly ChangeRow[]) {
    const [child] = await this.persons.summaries(tx, [a.childPersonId]);
    const violations = extensionViolations(
      {
        extendTo,
        currentEndOn: effectiveAgreementEnd(a),
        birthDate: child?.birthDate ?? null,
        changes,
      },
      await readSubsidyParameters(this.defs, tx),
    );
    if (violations.length) refuse(violations, 'extendTo');
  }

  /** The persons switched: the agreement's providers, or the guardianship's guardians. */
  async providersOf(tx: Tx, a: AgreementRow): Promise<{ from: string | null; to: string | null }> {
    if ((a.provider1RefId && a.provider2RefId) || a.program !== 'guardianship') return switchProviders(a);
    const g = (await this.cases.assistanceFacts(tx, a.caseId, a.childPersonId)).guardianship;
    return switchProviders(a, {
      primary: g?.guardianProviderId ?? null,
      secondary: g?.secondaryProviderId ?? null,
    });
  }

  private async insert(
    tx: Tx,
    a: AgreementRow,
    actor: ActorContext,
    caps: readonly string[],
    values: {
      kind: SubsidyChangeKind;
      effectiveOn: string;
      fromProviderRefId?: string | null;
      toProviderRefId?: string | null;
      extendTo?: string | null;
      reason: string | null;
      notes: string | null;
    },
  ): Promise<ChangeRow> {
    const { definition, version } = await this.defs.currentWorkflow(tx, FLOW);
    const next = planTransition(definition, definition.initial, 'submit', {
      userId: actor.userId,
      roles: caps,
    });
    const [row] = await tx.db
      .insert(subsidyChange)
      .values({
        ...values,
        agencyId: actor.agencyId,
        agreementId: a.id,
        status: next.to,
        workflowVersion: version,
        submittedBy: actor.userId,
        submittedAt: tx.now,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning();
    return row!;
  }

  /** The family worker of the case, with `finance.agreement.use`, on an open case and an approved agreement. */
  private async assertCanWork(
    tx: Tx,
    a: AgreementRow,
    actor: ActorContext,
    caps: readonly string[],
  ): Promise<ServiceCaseContext> {
    const ctx = await this.cases.context(tx, a.caseId);
    if (!caps.includes('finance.agreement.use')) throw new ForbiddenError('You cannot change agreements.');
    if (ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the family worker of this case requests changes to its agreements.');
    assertNotSealedCase(ctx);
    if (ctx.status !== 'open') throw new InvalidTransitionError('The case is closed.');
    if (a.status !== 'approved')
      throw new InvalidTransitionError('Changes can be requested once the agreement is approved.');
    // casework.gap-step-order: the guardianship's agreement changes live on its Agreement step.
    if (a.program === 'guardianship')
      await this.steps.assertStepOpen(tx, a.caseId, a.childPersonId, CHANGE_STEP);
    return ctx;
  }

  /** Inbox: "{Guardianship|Adoption} {switch|extension} review · {case}". */
  private async send(tx: Tx, a: AgreementRow, ctx: ServiceCaseContext, row: ChangeRow, summary: string) {
    const what = row.kind === 'extension' ? 'extension' : 'switch';
    await this.approvals.submit(tx, {
      subjectType: CHANGE_KIND,
      subjectId: row.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: a.caseId,
      kind: CHANGE_KIND,
      title: `${PROGRAM_WORD[a.program as SubsidyProgram]} ${what} review · ${ctx.caseNumber}`,
      summary: row.kind === 'extension' ? `${summary}. ${EXTENSION_REDETERMINATION}` : summary,
      dueAt: addHours(tx.now, 48),
    });
  }

  rows(tx: Tx, agreementId: string): Promise<ChangeRow[]> {
    return tx.db
      .select()
      .from(subsidyChange)
      .where(eq(subsidyChange.agreementId, agreementId))
      .orderBy(asc(subsidyChange.createdAt));
  }

  private async agreement(tx: Tx, id: string): Promise<AgreementRow> {
    const [a] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, id));
    if (!a) throw new NotFoundError('Subsidy agreement not found');
    return a;
  }

  async load(tx: Tx, id: string): Promise<{ a: AgreementRow; row: ChangeRow }> {
    const [row] = await tx.db.select().from(subsidyChange).where(eq(subsidyChange.id, id));
    if (!row) throw new NotFoundError('Agreement change not found');
    return { a: await this.agreement(tx, row.agreementId), row };
  }

  private async save(tx: Tx, current: ChangeRow, changes: Partial<ChangeRow>) {
    const [row] = await tx.db
      .update(subsidyChange)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(subsidyChange.id, current.id), eq(subsidyChange.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this request. Reload it.');
    return row;
  }

  private async saveAgreement(tx: Tx, a: AgreementRow, changes: Partial<AgreementRow>) {
    const [row] = await tx.db
      .update(subsidyAgreement)
      .set({ ...changes, version: a.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(subsidyAgreement.id, a.id), eq(subsidyAgreement.version, a.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed the agreement. Reload it.');
    return row;
  }

  private audit(tx: Tx, a: AgreementRow, action: string, after: Record<string, unknown>) {
    return tx.audit({
      action,
      entityType: SERVICE_CASE_RECORD,
      entityId: a.caseId,
      after: { agreementId: a.id, program: a.program, ...after },
    });
  }
}
