import {
  ConcurrencyConflictError,
  type ErrorDetail,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { subsidyAgreement } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  ADOPTION_SUBSIDY_GATE,
  type AdoptionSubsidyGate,
  assertNotSealedCase,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { SUBSIDY_IVE_OPENER, type SubsidyIveOpener } from '../../eligibility/eligibility.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  type ApprovalDecision,
  type ApprovalOutcome,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { ADOPTION_SIGNER_LABELS, adoptionTermProblems } from './adoption-subsidy-rules.js';
import { SubsidyAgreementFacts } from './subsidy-agreement-facts.js';
import { mergeSignatures, type Signer, type SignatureInput } from './subsidy-agreement-rules.js';
import { readSubsidyParameters, SUBSIDY_WORKFLOW_KEYS } from './subsidy-parameters.js';
import { agreementEndOn } from './subsidy-rates.js';

type Row = typeof subsidyAgreement.$inferSelect;
const KIND = SUBSIDY_WORKFLOW_KEYS.agreement;
const SUBJECT = 'finance.subsidy-agreement';
/** The adoption planning page's stop this agreement belongs to (`casework.adoption-stop-order`). */
export const ADOPTION_SUBSIDY_STOP = 'adoption-subsidy';
const OPEN = ['incomplete', 'review', 'approved'] as const;
const EDITABLE = ['incomplete', 'denied'] as const;
/** The messages of the video, in the product's wording (ADP3-29, ADP3-32). */
export const ADOPTION_AGREEMENT_SUBMITTED = 'Subsidy agreement submitted successfully.';
export const ADOPTION_AGREEMENT_APPROVED = 'Subsidy agreement approved successfully.';

/** What the adoption subsidy agreement form saves (ADP3-23…3-30). */
export interface AdoptionTermsInput {
  readonly agreementType?: string | null | undefined;
  readonly startOn?: string | null | undefined;
  readonly underAppeal?: boolean | undefined;
  readonly offered?: boolean | undefined;
  readonly offerAcceptedOn?: string | null | undefined;
  readonly provider1RefId?: string | null | undefined;
  readonly provider2RefId?: string | null | undefined;
  readonly singleParent?: boolean | undefined;
  readonly signer1SignedOn?: string | null | undefined;
  readonly signer2SignedOn?: string | null | undefined;
  readonly directorSignedOn?: string | null | undefined;
  readonly signatures?: Partial<Record<Signer, SignatureInput | null>> | undefined;
  readonly onlyIfSubsidyPaid?: boolean | null | undefined;
  readonly medicalOnly?: boolean | undefined;
  readonly comments?: string | null | undefined;
  readonly placedFrom?: string | null | undefined;
  readonly placedBy?: string | null | undefined;
}

/** The planning page's subsidy stop at a tab (the approval inbox link, ADP3-31). */
export function adoptionSubsidyLink(caseId: string, adoptionId: unknown, tab: 'agreement' | 'rates') {
  return typeof adoptionId === 'string' && adoptionId
    ? `/app/casework/cases/${caseId}/adoption/${adoptionId}/${ADOPTION_SUBSIDY_STOP}/${tab}`
    : undefined;
}

/**
 * Increment 282 (ADP3-23…3-33, ADP4-22): the adoption subsidy agreement of the adoption planning
 * page's "Adoption subsidy" stop, on the subsidy model of 271 (program `adoption`). The start date is
 * the first payment day (today by default, editable), the end date the child's 18th birthday; the
 * adoptive parents come from the adoptive family's provider; adoptive parent 1 and the director or
 * designee date and sign (drawn or typed); "Child placed by" is required (D7). The family worker
 * sends it once the adoption planning is approved (the stop order); the case supervisor approves or
 * denies through the approval inbox — the handler of `finance.subsidy-agreement` (274) hands adoption
 * agreements here. Payments, finance and approvals: second human review.
 */
@Injectable()
export class AdoptionSubsidyAgreements {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly facts: SubsidyAgreementFacts,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(ADOPTION_SUBSIDY_GATE) private readonly gate: AdoptionSubsidyGate,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(SUBSIDY_IVE_OPENER) private readonly ive: SubsidyIveOpener,
  ) {}

  create(
    actor: ActorContext,
    caseId: string,
    input: { childPersonId: string } & AdoptionTermsInput,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      assertWorker(await this.cases.context(tx, caseId), actor.userId, caps);
      const adoption = await this.gate.openStop(tx, caseId, input.childPersonId, ADOPTION_SUBSIDY_STOP);
      const [open] = await tx.db
        .select({ id: subsidyAgreement.id })
        .from(subsidyAgreement)
        .where(
          and(
            eq(subsidyAgreement.childPersonId, input.childPersonId),
            eq(subsidyAgreement.program, 'adoption'),
            inArray(subsidyAgreement.status, [...OPEN]),
          ),
        );
      if (open) throw new InvalidTransitionError('This child already has an adoption subsidy agreement.');
      const { definition, version } = await this.defs.currentWorkflow(tx, KIND);
      const [row] = await tx.db
        .insert(subsidyAgreement)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          program: 'adoption',
          endOn: await this.endOn(tx, input.childPersonId),
          // ADP3-23: the first payment day, today unless the worker changes it.
          startOn: await this.calendar.today(tx),
          provider1RefId: adoption.providerRefId,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, row!, 'finance.subsidy-agreement-drafted', adoption.adoptionId);
      return this.applyTerms(tx, row!, input);
    });
  }

  update(
    actor: ActorContext,
    id: string,
    terms: AdoptionTermsInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row, _ctx, adoptionId) => {
      assertVersion(row.version, expected, 'agreement');
      const saved = await this.applyTerms(tx, row, terms);
      await this.audit(tx, row, 'finance.subsidy-agreement-updated', adoptionId);
      return saved;
    });
  }

  /** ADP3-29: sent for approval once every guard holds; "Subsidy agreement submitted successfully." */
  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx, row, ctx, adoptionId) => {
      const problems = await this.facts.problems(tx, row);
      if (problems.length) throw new ValidationError('Complete the agreement before it is sent.', problems);
      const definition = await this.defs.workflowAt(tx, KIND, row.workflowVersion);
      const next = planTransition(
        definition,
        row.status,
        'submit',
        { userId: actor.userId, roles: caps },
        () => true,
      );
      const saved = await this.save(tx, row, {
        status: next.to,
        submittedBy: actor.userId,
        submittedAt: tx.now,
      });
      await this.approvals.submit(tx, {
        subjectType: SUBJECT,
        subjectId: id,
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
        kind: KIND,
        // ADP3-31: the inbox event "Adoption Subsidy Agreement Review".
        title: `Adoption subsidy agreement review · ${ctx.caseNumber}`,
        summary: `Adoption assistance agreement · ${row.startOn ?? 'no start'} to ${row.endOn ?? 'no end'}`,
        dueAt: addHours(tx.now, 72),
        details: { comments: 'Adoption subsidy agreement submitted for review', adoptionId },
      });
      await this.audit(tx, row, 'finance.subsidy-agreement-submitted', adoptionId);
      return { ...saved, message: ADOPTION_AGREEMENT_SUBMITTED };
    });
  }

  /**
   * ADP3-32: the case supervisor approves ("Subsidy agreement approved successfully.") or denies (a
   * reason is required; the inbox's return). No self-approval. Approval links the child's IV-E
   * adoption assistance determination when one exists (the payment run's funding source, Q8 (b)).
   */
  async decide(
    tx: Tx,
    row: Row,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<ApprovalOutcome> {
    const definition = await this.defs.workflowAt(tx, KIND, row.workflowVersion);
    const action = d === 'approve' ? 'approve' : 'deny';
    if (action === 'deny' && !note?.trim())
      throw new ValidationError('Give the reason for the denial.', [
        { field: 'note', code: 'REQUIRED', message: 'Give the reason for the denial.' },
      ]);
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', r.submittedBy, actor);
    const changes: Partial<Row> = {
      status: next.to,
      decidedBy: actor.userId,
      decidedAt: tx.now,
      decisionNote: note?.trim() || null,
    };
    if (action === 'approve' && !row.iveDeterminationId && this.ive.adoptionDetermination)
      changes.iveDeterminationId = await this.ive.adoptionDetermination(tx, {
        caseId: row.caseId,
        childPersonId: row.childPersonId,
      });
    await this.save(tx, row, changes);
    const adoption = await this.gate.adoption(tx, row.caseId, row.childPersonId);
    await this.audit(tx, row, `finance.subsidy-agreement-${next.to}`, adoption?.adoptionId ?? null, {
      note,
      ...(changes.iveDeterminationId ? { iveDeterminationId: changes.iveDeterminationId } : {}),
    });
    return {
      toast: action === 'approve' ? ADOPTION_AGREEMENT_APPROVED : 'Subsidy agreement denied.',
    };
  }

  private async applyTerms(tx: Tx, row: Row, t: AdoptionTermsInput): Promise<Row> {
    const today = await this.calendar.today(tx);
    const endOn = row.endOn ?? (await this.endOn(tx, row.childPersonId));
    const details: ErrorDetail[] = adoptionTermProblems(t, endOn, today);
    const types = await this.facts.typesOf(tx, 'adoption');
    if (t.agreementType && !types.includes(t.agreementType))
      details.push({
        field: 'agreementType',
        code: 'INVALID',
        message: 'Choose an adoption agreement type from the list.',
      });
    for (const f of ['provider1RefId', 'provider2RefId'] as const)
      if (t[f] && !(await this.providerKnown(tx, t[f]))) {
        details.push({ field: f, code: 'NOT_FOUND', message: 'Choose a provider from the search.' });
      }
    const single = t.singleParent ?? row.singleParent;
    // A single parent adoption has no second adoptive parent: no second provider, date or signature.
    const signatures = single ? { ...t.signatures, signer2: null } : t.signatures;
    const merged = mergeSignatures(
      row.signatures,
      signatures,
      tx.now.toISOString(),
      tx.actor.userId,
      ADOPTION_SIGNER_LABELS,
    );
    details.push(...merged.problems);
    if (details.length) throw new ValidationError('Check the highlighted fields.', details);
    await assertCodes(tx, this.codes, [
      { field: 'placedFrom', table: 'subsidy-placed-from', value: t.placedFrom ?? null },
      { field: 'placedBy', table: 'subsidy-placed-by', value: t.placedBy ?? null },
    ]);
    const pick = <K extends keyof AdoptionTermsInput>(k: K, fallback: unknown) =>
      t[k] === undefined ? fallback : t[k];
    return this.save(tx, row, {
      agreementType: pick('agreementType', row.agreementType) as string | null,
      startOn: (pick('startOn', row.startOn) as string | null) ?? row.startOn,
      endOn,
      underAppeal: t.underAppeal ?? row.underAppeal,
      offered: t.offered ?? row.offered,
      offerAcceptedOn: pick('offerAcceptedOn', row.offerAcceptedOn) as string | null,
      provider1RefId: pick('provider1RefId', row.provider1RefId) as string | null,
      provider2RefId: single ? null : (pick('provider2RefId', row.provider2RefId) as string | null),
      singleParent: single,
      signer1SignedOn: pick('signer1SignedOn', row.signer1SignedOn) as string | null,
      signer2SignedOn: single ? null : (pick('signer2SignedOn', row.signer2SignedOn) as string | null),
      directorSignedOn: pick('directorSignedOn', row.directorSignedOn) as string | null,
      signatures: merged.signatures,
      onlyIfSubsidyPaid: pick('onlyIfSubsidyPaid', row.onlyIfSubsidyPaid) as boolean | null,
      medicalOnly: t.medicalOnly ?? row.medicalOnly,
      comments: (pick('comments', row.comments) as string | null)?.trim() || null,
      placedFrom: pick('placedFrom', row.placedFrom) as string | null,
      placedBy: pick('placedBy', row.placedBy) as string | null,
    });
  }

  private async providerKnown(tx: Tx, id: string): Promise<boolean> {
    try {
      await this.providers.get(tx, id);
      return true;
    } catch (err) {
      if (err instanceof NotFoundError) return false;
      throw err;
    }
  }

  /** ADP3-23: the child's 18th birthday (`finance.subsidy-parameters` end-age). */
  private async endOn(tx: Tx, childPersonId: string): Promise<string | null> {
    const [child] = await this.persons.summaries(tx, [childPersonId]);
    if (!child?.birthDate) return null;
    return agreementEndOn(child.birthDate, await readSubsidyParameters(this.defs, tx));
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, id));
    if (!row || row.program !== 'adoption') throw new NotFoundError('Agreement not found');
    return row;
  }

  private async save(tx: Tx, current: Row, changes: Partial<Row>): Promise<Row> {
    const [row] = await tx.db
      .update(subsidyAgreement)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(subsidyAgreement.id, current.id), eq(subsidyAgreement.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this agreement. Reload it.');
    return row;
  }

  /** A change by the family worker to an adoption agreement still being drafted or denied. */
  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: Row, ctx: ServiceCaseContext, adoptionId: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      assertWorker(ctx, actor.userId, caps);
      if (!(EDITABLE as readonly string[]).includes(row.status))
        throw new InvalidTransitionError('This agreement cannot be changed now.');
      const a = await this.gate.openStop(tx, row.caseId, row.childPersonId, ADOPTION_SUBSIDY_STOP);
      return fn(tx, row, ctx, a.adoptionId);
    });
  }

  private audit(
    tx: Tx,
    row: Row,
    action: string,
    adoptionId: string | null,
    extra: Record<string, unknown> = {},
  ) {
    return tx.audit({
      action,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { agreementId: row.id, program: 'adoption', adoptionId, ...extra },
    });
  }
}

function assertWorker(ctx: ServiceCaseContext, userId: string, caps: readonly string[]): void {
  if (!caps.includes('finance.agreement.use') || !caps.includes('casework.case.use'))
    throw new ForbiddenError('You cannot change adoption subsidy agreements.');
  if (ctx.familyWorkerId !== userId)
    throw new ForbiddenError('Only the family worker of this case changes its agreements.');
  assertNotSealedCase(ctx);
}
