import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { adoption } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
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
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import type { AdoptionRow } from './adoption-checks.js';
import { endPlansAtAdoption } from './adopted-plan-guard.js';
import { adoptionStopLink, assertStopOpen } from './adoption-stops.js';
import { AdoptionCaseCreation, type CreateCaseInput } from './break-link-case.js';
import { BreakLinkView } from './break-link-view.js';
import { assertCanRead, assertFamilyWorker, loadCase, SEALED_READ } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { RemovalListeners } from './removal-listeners.js';
import { fieldError } from './removal.store.js';

const WORKFLOW = 'casework.break-the-link';
/** Workflow v2's guard (increment 29); v3 (283) dropped it. */
const RETIRED_GUARD = 'identity-recorded';
/** ADP4-24, ADP4-27 (the video's toasts, generic words). */
export const BREAK_LINK_SAVED = 'Adoption break the link saved successfully.';
export const BREAK_LINK_APPROVED = 'Break the link is approved successfully.';

export interface BreakLinkInput {
  /** ADP4-23: the Associated Court Order Date, entered by the worker. */
  readonly courtOrderOn: string;
  /** Increment 29: kept for callers that still send it; the name is chosen at case creation (283). */
  readonly adoptiveGivenName?: string | undefined;
  readonly adoptiveFamilyName?: string | undefined;
  /** Increment 189 (ADP-29): only when the adoption subsidy agreement gives no signature date. */
  readonly agreementSignedOn?: string | null | undefined;
}

/**
 * Break the link (FD 07 §17–18; decisions Q21-1 and Q29-1..4; increment 29). Once the adoption is
 * final and the child has exited care, the family worker records the court order date and sends the
 * request to the supervisor (ADP4-23, ADP4-24).
 *
 * Increment 283 (decisions Q2 and Q3): the supervisor's approval ends the child's permanency plan as
 * "Goal achieved" and blocks new plans on the birth record; it no longer opens the adoption case. The
 * family worker then creates the adoption case, choosing its case worker (`createCase`): the new
 * identity, the sealing (readable with casework.sealed.read) and the agreement move happen then.
 */
@Injectable()
export class BreakLinkService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly court: CourtLink,
    private readonly view: BreakLinkView,
    private readonly creation: AdoptionCaseCreation,
    // Increment 282: the adoption subsidy for the stop guard.
    private readonly listeners: RemovalListeners,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.break-the-link'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // Increment 280 (ADP4-26): the item opens the adoption planning page at Break the link.
      link: (caseId, _granted, subject) => adoptionStopLink(caseId, subject?.subjectId, 'break-the-link'),
    });
  }

  /** Increment 280: the Break the link stop opens once the stops it requires are done. */
  private stopOpen(tx: Tx, row: AdoptionRow) {
    return assertStopOpen(
      tx,
      // Increment 282: break the link waits for the approved adoption subsidy (stop order v3).
      { defs: this.defs, court: this.court, responses: this.responses, subsidies: this.listeners },
      row,
      'break-the-link',
    );
  }

  /** The prerequisites the reference fills automatically (FD 07 §17; ADP4-23). */
  async checks(tx: Tx, row: AdoptionRow) {
    return (await this.read(tx, row)).checks;
  }

  /** Increment 189 (ADP-29): what the Break the Link screen shows filled in. */
  async details(tx: Tx, row: AdoptionRow) {
    return (await this.view.facts(tx, row)).details;
  }

  /** Increment 283: the one view model (D10) for a reader of the case. */
  read(tx: Tx, row: AdoptionRow, who: { userId: string; caps: readonly string[] } = SYSTEM) {
    return loadCase(tx, row.caseId).then((c) => this.view.view(tx, row, c, who));
  }

  /** `GET /casework/adoptions/:id/break-link`: the case read rule; hidden once the case exists (Q29-2). */
  get(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const c = await loadCase(tx, row.caseId);
      await assertCanRead(tx, c, actor, caps);
      if (row.adoptionCaseId && !caps.includes(SEALED_READ)) throw new NotFoundError('Adoption not found');
      return this.view.view(tx, row, c, { userId: actor.userId, caps });
    });
  }

  save(actor: ActorContext, id: string, input: BreakLinkInput, caps: readonly string[], expected?: number) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'adoption');
      await this.stopOpen(tx, row);
      const today = await this.calendar.today(tx);
      if (input.courtOrderOn > today)
        throw fieldError('courtOrderOn', 'IN_FUTURE', 'The court order date cannot be in the future.');
      if (input.agreementSignedOn && input.agreementSignedOn > today)
        throw fieldError('agreementSignedOn', 'IN_FUTURE', 'The agreement date cannot be in the future.');
      const updated = await this.update(tx, row, {
        breakCourtOrderOn: input.courtOrderOn,
        ...(input.adoptiveGivenName?.trim() ? { adoptiveGivenName: input.adoptiveGivenName.trim() } : {}),
        ...(input.adoptiveFamilyName?.trim() ? { adoptiveFamilyName: input.adoptiveFamilyName.trim() } : {}),
        ...(input.agreementSignedOn !== undefined ? { breakAgreementSignedOn: input.agreementSignedOn } : {}),
      });
      await this.audit(tx, row.caseId, 'casework.break-link-saved', { adoptionId: id });
      return updated;
    });
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx, row, caseNumber) => {
      await this.stopOpen(tx, row);
      const { definition } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const checks = await this.checks(tx, row);
      const next = planTransition(
        definition,
        row.breakStatus,
        'submit',
        { userId: actor.userId, roles: caps },
        // A tenant still on workflow v2 asks the adoptive name, which is now chosen at case creation.
        (g) => g === RETIRED_GUARD || Boolean(checks.find((c) => c.key === g)?.met),
      );
      const updated = await this.update(tx, row, { breakStatus: next.to });
      await this.approvals.submit(tx, {
        subjectType: 'casework.adoption',
        subjectId: id,
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
        kind: 'casework.break-the-link',
        title: `Break the link · ${caseNumber}`,
        summary: 'Approve break the link; the worker then creates the confidential adoption case',
        dueAt: addHours(tx.now, 72),
      });
      await this.audit(tx, row.caseId, 'casework.break-link-submitted', { adoptionId: id });
      return { ...updated, message: BREAK_LINK_SAVED };
    });
  }

  /** ADP4-30…ADP4-31: the Route case grid of case workers (the family worker only). */
  routeOptions(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      assertFamilyWorker(await loadCase(tx, row.caseId), actor.userId, caps);
      return {
        workers: await this.creation.candidates(tx, actor),
        newName: await this.view.newName(tx, row),
      };
    });
  }

  /** ADP4-31, ADP4-34 (decision Q2): the family worker creates the adoption case after the approval. */
  createCase(actor: ActorContext, id: string, input: CreateCaseInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const foster = await loadCase(tx, row.caseId);
      assertFamilyWorker(foster, actor.userId, caps);
      const out = await this.creation.create(tx, actor, row, foster, input);
      await this.update(tx, row, {
        newPersonId: out.newPersonId,
        adoptionCaseId: out.adoptionCaseId,
        adoptiveGivenName: out.name.givenName,
        adoptiveFamilyName: out.name.familyName,
      });
      return {
        adoptionCaseId: out.adoptionCaseId,
        caseNumber: out.caseNumber,
        message: `Adoption case: ${out.caseNumber}`,
      };
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.load(tx, request.subjectId);
    const { definition } = await this.defs.currentWorkflow(tx, WORKFLOW);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.breakStatus, action, actor);
    if (action === 'return') {
      await this.update(tx, row, { breakStatus: next.to, breakNote: note ?? null });
      await this.audit(tx, row.caseId, 'casework.break-link-returned', { adoptionId: row.id, note });
      return;
    }
    assertCanApprove(definition, 'approve', request.submittedBy, actor);
    // Q3 (ADP4-28): the child's permanency plan ends as goal achieved, on the finalisation date.
    const { details } = await this.view.facts(tx, row);
    const plans = await endPlansAtAdoption(
      tx,
      { defs: this.defs, timers: this.timers },
      {
        caseId: row.caseId,
        childPersonId: row.childPersonId,
        today: await this.calendar.today(tx),
        achievedOn: details.finalizationOn,
      },
    );
    await this.update(tx, row, { breakStatus: next.to, breakNote: note ?? null });
    await this.audit(tx, row.caseId, 'casework.break-link-approved', {
      adoptionId: row.id,
      plansEnded: plans,
    });
    return { message: BREAK_LINK_APPROVED, toast: BREAK_LINK_APPROVED };
  }

  private async load(tx: Tx, id: string): Promise<AdoptionRow> {
    const [row] = await tx.db.select().from(adoption).where(eq(adoption.id, id));
    if (!row) throw new NotFoundError('Adoption not found');
    return row;
  }

  private async update(tx: Tx, current: AdoptionRow, changes: Partial<AdoptionRow>) {
    const [row] = await tx.db
      .update(adoption)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(adoption.id, current.id), eq(adoption.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this adoption. Reload it.');
    return row;
  }

  /** The family worker of the case, on a finalised adoption whose link is not broken or sent. */
  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: AdoptionRow, caseNumber: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const c = await loadCase(tx, row.caseId);
      assertFamilyWorker(c, actor.userId, caps);
      if (row.status !== 'finalised' || !['none', 'returned'].includes(row.breakStatus))
        throw new InvalidTransitionError('The link can be broken only after finalisation, once.');
      return fn(tx, row, c.caseNumber);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}

/** A reader with no decision rights (the adoption list's checks). */
const SYSTEM = { userId: '', caps: [] as readonly string[] };
