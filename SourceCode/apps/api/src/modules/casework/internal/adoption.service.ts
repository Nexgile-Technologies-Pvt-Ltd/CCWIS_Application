import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { adoption } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  agencyHolidays,
  assertCodes,
  CODE_TABLE_READER,
  type CodeTableReader,
} from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { adoptionMatchingTimerKey, SERVICE_CASE_RECORD } from '../casework.api.js';
import { addBusinessDays } from '../../../common/business-days.js';
import {
  type AdoptionRow,
  finaliseChecks,
  REQUIREMENTS_TABLE,
  matchChecks,
  placeChecks,
} from './adoption-checks.js';
import { IcpcLink } from './icpc-link.js';
import { hasAdoptionGoalFamily } from './adoption-planning.js';
import {
  assertSubmittable,
  disclosureMissing,
  draftMessage,
  PLANNING_APPROVED,
  PLANNING_DENIED,
  PLANNING_SUBMITTED,
} from './adoption-planning-steps.js';
import { adoptionStopLink, assertStopOpen } from './adoption-stops.js';
import { RemovalListeners } from './removal-listeners.js';
import { assertFamilyWorker, caseworkHours, caseworkWorkingDays, loadCase } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { RemovalService } from './removal.service.js';
import { activeRemovals } from './removal.store.js';
import { fieldError } from './removal.store.js';
import { validatedForm } from './validated-form.js';

const WORKFLOW = 'casework.adoption';
const DISCLOSURE = 'casework.adoption-disclosure';
const timerKey = adoptionMatchingTimerKey;
/** Increment 281: the disclosure checklist is a planning sub-step, open from planning on. */
const DISCLOSURE_STATES = ['planning', 'matched', 'placed'];

export interface MatchingInput {
  readonly diligentSearchOn?: string | null | undefined;
  readonly matchingReviewOn?: string | null | undefined;
  readonly recruitment?: readonly string[] | undefined;
  readonly adoptiveProviderId?: string | null | undefined;
  readonly homeStudyApprovedOn?: string | null | undefined;
  readonly selectedOn?: string | null | undefined;
}

/**
 * Adoption of a child in care up to finalisation (model2.json `rfs-adoption`; increment 21). Each
 * step's prerequisites are the workflow's guards, evaluated live by `adoption-checks`.
 */
@Injectable()
export class AdoptionService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly court: CourtLink,
    private readonly removals: RemovalService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly icpc: IcpcLink,
    private readonly listeners: RemovalListeners,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.adoption-disclosure'],
      decide: (tx, r, d, n, a) => this.decideDisclosure(tx, r, d, n, a),
      // Increment 280 (ADP3-16, ADP3-17): the item opens the adoption planning page at its stop.
      // Increment 281 (ADP3-17): straight to the Disclosure checklist sub-step.
      link: (caseId, _granted, subject) =>
        adoptionStopLink(caseId, subject?.subjectId, 'adoption-planning', 'disclosure'),
    });
  }

  start(actor: ActorContext, caseId: string, childPersonId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (!(await hasAdoptionGoalFamily(tx, this.defs, caseId, childPersonId)))
        throw new InvalidTransitionError(
          'The child needs an approved permanency plan with adoption as a goal.',
        );
      const open = (await this.list(tx, caseId)).some(
        (a) => a.childPersonId === childPersonId && !['finalised', 'withdrawn'].includes(a.status),
      );
      if (open) throw new InvalidTransitionError('This child already has an adoption in progress.');
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [created] = await tx.db
        .insert(adoption)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      // Increment 189 (ADP-6): a court order changing the plan to adoption may have started it.
      const started = (await this.timers.open(tx, caseId)).some((t) => t.key === timerKey(childPersonId));
      if (!started) {
        const due = await caseworkHours(tx, this.defs, 'adoption-matching-review');
        const days = await caseworkWorkingDays(tx, this.defs, 'adoption-matching-review');
        const zone = await this.calendar.timeZone(tx);
        await this.timers.start(tx, {
          recordType: SERVICE_CASE_RECORD,
          recordId: caseId,
          key: timerKey(childPersonId),
          label: `Adoption matching review · ${row.caseNumber}`,
          dueAt: days
            ? addBusinessDays(tx.now, days, zone, await agencyHolidays(tx, this.codes))
            : addHours(tx.now, due.hours),
          ownerUserId: actor.userId,
          ruleRef: due.ref,
        });
      }
      await this.audit(tx, caseId, 'casework.adoption-started', { adoptionId: created?.id });
      return created;
    });
  }

  saveMatching(
    actor: ActorContext,
    id: string,
    input: MatchingInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, ['planning'], async (tx, row) => {
      assertVersion(row.version, expected, 'adoption');
      await assertCodes(
        tx,
        this.codes,
        (input.recruitment ?? []).map((value) => ({
          field: 'recruitment',
          table: 'adoption-recruitment',
          value,
        })),
      );
      if (input.adoptiveProviderId) await this.providers.get(tx, input.adoptiveProviderId);
      const today = await this.calendar.today(tx);
      for (const [field, value] of Object.entries(input))
        if (field.endsWith('On') && typeof value === 'string' && value > today)
          throw fieldError(field, 'IN_FUTURE', 'A date cannot be in the future.');
      const updated = await this.save(tx, row, {
        diligentSearchOn: input.diligentSearchOn ?? null,
        matchingReviewOn: input.matchingReviewOn ?? null,
        recruitment: [...(input.recruitment ?? [])],
        adoptiveProviderId: input.adoptiveProviderId ?? null,
        homeStudyApprovedOn: input.homeStudyApprovedOn ?? null,
        selectedOn: input.selectedOn ?? null,
      });
      if (updated.matchingReviewOn) await this.timers.satisfy(tx, row.caseId, timerKey(row.childPersonId));
      await this.audit(tx, row.caseId, 'casework.adoption-matching-saved', { adoptionId: id });
      return updated;
    });
  }

  transition(
    actor: ActorContext,
    id: string,
    action: string,
    reason: string | undefined,
    caps: readonly string[],
  ) {
    return this.work(actor, id, caps, ['planning', 'matched', 'placed'], async (tx, row, caseNumber) => {
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const checks = await this.checksFor(tx, row, action);
      const next = planTransition(
        definition,
        row.status,
        action,
        { userId: actor.userId, roles: caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      if (action === 'withdraw' && !reason?.trim())
        throw fieldError('reason', 'REQUIRED', 'Say why the adoption plan is withdrawn.');
      const decree = action === 'finalise' ? checks.find((c) => c.key === 'decree-recorded')?.detail : null;
      const updated = await this.save(tx, row, {
        status: next.to,
        ...(decree ? { finalisedOn: decree } : {}),
        ...(action === 'withdraw' ? { withdrawnReason: reason?.trim() ?? null } : {}),
      });
      if (next.to === 'withdrawn' || next.to === 'finalised')
        await this.timers.satisfy(tx, row.caseId, timerKey(row.childPersonId));
      await this.audit(tx, row.caseId, `casework.adoption-${next.to}`, { adoptionId: id, reason });
      if (next.to === 'finalised') await this.exitIfConfigured(tx, row, caseNumber, caps);
      return updated;
    });
  }

  /**
   * The disclosure checklist (increment 281: the last sub-step of the adoption planning stop). It
   * opens once the TPR recommendation is saved (the planning stop's guard, also on the case's
   * Adoption tab). `draft` saves what is given (ADP3-13; D14: "Saved as a draft; N answers missing").
   */
  saveDisclosure(
    actor: ActorContext,
    id: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
    draft = false,
  ) {
    return this.work(actor, id, caps, DISCLOSURE_STATES, async (tx, row) => {
      assertVersion(row.version, expected, 'adoption');
      await assertStopOpen(tx, this.stopDeps, row, 'adoption-planning');
      if (row.disclosureStatus === 'submitted' || row.disclosureStatus === 'approved')
        throw new InvalidTransitionError('The disclosure is with the supervisor or already approved.');
      const { definition, version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        DISCLOSURE,
        answers,
        {},
        { draft },
      );
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: 'casework.adoption',
        subjectId: id,
        answers,
      });
      await this.audit(tx, row.caseId, 'casework.adoption-disclosure-saved', { adoptionId: id, draft });
      const saved = await this.save(tx, row, { disclosureResponseId: responseId });
      const missing = await disclosureMissing(tx, this.defs, answers);
      return { ...saved, missing, message: draftMessage(missing) };
    });
  }

  /**
   * Submits the adoption planning for approval (ADP3-5, ADP3-14): the disclosure checklist must be
   * fully answered and every required sub-step complete (`casework.adoption-planning-complete`),
   * else "Please complete the following sub-steps to proceed: …".
   */
  submitDisclosure(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, caps, DISCLOSURE_STATES, async (tx, row, caseNumber) => {
      await assertStopOpen(tx, this.stopDeps, row, 'adoption-planning');
      await assertSubmittable(tx, this.planningDeps, row);
      const { definition } = await this.defs.currentWorkflow(tx, DISCLOSURE);
      const next = planTransition(
        definition,
        row.disclosureStatus,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => (g === 'disclosure-recorded' ? Boolean(row.disclosureResponseId) : false),
      );
      const updated = await this.save(tx, row, { disclosureStatus: next.to });
      await this.approvals.submit(tx, {
        subjectType: 'casework.adoption',
        subjectId: id,
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
        kind: 'casework.adoption-disclosure',
        // Increment 281 (ADP3-16): the inbox event; approving it approves the adoption planning.
        title: `Adoption checklist review · ${caseNumber}`,
        summary: 'Adoption planning: the disclosure checklist and the planning sub-steps',
        dueAt: addHours(tx.now, 48),
      });
      await this.audit(tx, row.caseId, 'casework.adoption-disclosure-submitted', { adoptionId: id });
      return { ...updated, message: PLANNING_SUBMITTED };
    });
  }

  /** Adoptions of a case with the checks of each step, newest first. */
  async list(tx: Tx, caseId: string) {
    const rows = await tx.db
      .select()
      .from(adoption)
      .where(eq(adoption.caseId, caseId))
      .orderBy(desc(adoption.createdAt));
    const out = [];
    for (const r of rows)
      out.push({
        ...r,
        disclosure: r.disclosureResponseId
          ? (await this.responses.get(tx, r.disclosureResponseId)).answers
          : null,
        checks: {
          match: await matchChecks(tx, this.defs, r),
          place: await placeChecks(tx, this.defs, r, this.icpc),
          finalise: await finaliseChecks(tx, this.defs, this.court, r),
        },
      });
    return out;
  }

  /**
   * When the agency switches it on (`finalisation-ends-removal`, Q21-4), finalising sends the
   * child's exit from care (reason adoption) to the supervisor; otherwise the worker does it.
   */
  private async exitIfConfigured(tx: Tx, row: AdoptionRow, caseNumber: string, caps: readonly string[]) {
    const on = (await this.defs.decide(tx, REQUIREMENTS_TABLE, { requirement: 'finalisation-ends-removal' }))
      .outputs[0]?.['value'];
    if (Number(on ?? 0) !== 1) return;
    const removal = (await activeRemovals(tx, row.caseId)).find(
      (r) => r.childPersonId === row.childPersonId && r.status === 'in-care',
    );
    if (!removal) return;
    await this.removals.requestExitIn(
      tx,
      removal,
      caseNumber,
      { exitAt: tx.now.toISOString(), exitReason: 'adoption', note: 'Adoption finalised.' },
      caps,
    );
  }

  private async checksFor(tx: Tx, row: AdoptionRow, action: string) {
    if (action === 'match') return matchChecks(tx, this.defs, row);
    if (action === 'place') return placeChecks(tx, this.defs, row, this.icpc);
    if (action === 'finalise') return finaliseChecks(tx, this.defs, this.court, row);
    return [];
  }

  private async decideDisclosure(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.load(tx, request.subjectId);
    const { definition } = await this.defs.currentWorkflow(tx, DISCLOSURE);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.disclosureStatus, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    await this.save(tx, row, { disclosureStatus: next.to, disclosureNote: note ?? null });
    await this.audit(tx, row.caseId, `casework.adoption-disclosure-${next.to}`, { adoptionId: row.id, note });
    // Increment 281 (ADP3-18): the approval approves the whole adoption planning step.
    const message = action === 'approve' ? PLANNING_APPROVED : PLANNING_DENIED;
    return { message, toast: message };
  }

  private get stopDeps() {
    return { defs: this.defs, court: this.court, responses: this.responses };
  }

  private get planningDeps() {
    return {
      defs: this.defs,
      responses: this.responses,
      aca: (tx: Tx, caseId: string, child: string) => this.listeners.acaStatus(tx, caseId, child),
    };
  }

  private async load(tx: Tx, id: string): Promise<AdoptionRow> {
    const [row] = await tx.db.select().from(adoption).where(eq(adoption.id, id));
    if (!row) throw new NotFoundError('Adoption not found');
    return row;
  }

  private async save(tx: Tx, current: AdoptionRow, changes: Partial<AdoptionRow>) {
    const [row] = await tx.db
      .update(adoption)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(adoption.id, current.id), eq(adoption.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this adoption. Reload it.');
    return row;
  }

  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    states: readonly string[],
    fn: (tx: Tx, row: AdoptionRow, caseNumber: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const c = await loadCase(tx, row.caseId);
      assertFamilyWorker(c, actor.userId, caps);
      if (!states.includes(row.status))
        throw new InvalidTransitionError('This step is not open for this adoption.');
      return fn(tx, row, c.caseNumber);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
