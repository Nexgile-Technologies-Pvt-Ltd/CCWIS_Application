import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { subsidyAgreement } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  GAP_STEP_GATE,
  type GapStepGate,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  COURT_ORDER_LISTENERS,
  type CourtOrderListeners,
  type RecordedOrderFact,
} from '../../court/court.api.js';
import { SUBSIDY_IVE_OPENER, type SubsidyIveOpener } from '../../eligibility/eligibility.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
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
} from '../../workflow/workflow.api.js';
import { AdoptionSubsidyAgreements, adoptionSubsidyLink } from './adoption-subsidy-agreements.js';
import { SubsidyAgreementFacts } from './subsidy-agreement-facts.js';
import { mergeSignatures, type Signer, type SignatureInput } from './subsidy-agreement-rules.js';
import { readSubsidyParameters, SUBSIDY_WORKFLOW_KEYS } from './subsidy-parameters.js';
import { SubsidyReviewSchedule } from './subsidy-review-schedule.js';
import { agreementEndOn } from './subsidy-rates.js';

type Row = typeof subsidyAgreement.$inferSelect;
const KIND = SUBSIDY_WORKFLOW_KEYS.agreement;
export const SUBSIDY_AGREEMENT_SUBJECT = 'finance.subsidy-agreement';
/** The court order the guardianship agreement starts on (defect D3: never blank once recorded). */
export const CUSTODY_AND_GUARDIANSHIP_ORDER = 'guardianship-granted';
const OPEN = ['incomplete', 'review', 'approved'] as const;
const EDITABLE = ['incomplete', 'denied'] as const;

export interface AgreementTermsInput {
  readonly agreementType?: string | null | undefined;
  readonly signer1SignedOn?: string | null | undefined;
  readonly signer2SignedOn?: string | null | undefined;
  readonly directorSignedOn?: string | null | undefined;
  readonly signedDocumentUploaded?: boolean | undefined;
  readonly checklistAnswers?: FormResponse | undefined;
  readonly signatures?: Partial<Record<Signer, SignatureInput | null>> | undefined;
}

/**
 * Increment 274 (GAP1-33…1-41, GAP1-47, GAP2-6): the guardianship assistance agreement of the
 * guardianship planning's Agreement step, on the subsidy model of increment 271 (ADR-014). The family
 * worker drafts it once the application is approved (the step order), the end date is the child's
 * 18th birthday, the start date is the order of custody and guardianship (D3), and it is sent to the
 * case supervisor with the guards `required-fields`, `signer-dates` and `signatures`. Approval opens
 * the IV-E guardianship determination and links it (Q8). Finance and approvals: second human review.
 */
@Injectable()
export class SubsidyAgreements implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly facts: SubsidyAgreementFacts,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(GAP_STEP_GATE) private readonly gate: GapStepGate,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(COURT_ORDER_LISTENERS) private readonly orders: CourtOrderListeners,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(SUBSIDY_IVE_OPENER) private readonly ive: SubsidyIveOpener,
    private readonly reviews: SubsidyReviewSchedule,
    // Increment 282: adoption agreements share the kind; this handler hands them over by program.
    private readonly adoption: AdoptionSubsidyAgreements,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [KIND],
      subjectTypes: [SUBSIDY_AGREEMENT_SUBJECT],
      canReadSubject: (tx, s, p) => this.facts.canRead(tx, s.subjectId, p),
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // GAP1-38: the inbox opens the guardianship planning page on the Agreement step.
      link: (recordId, _granted, subject) => {
        // Increment 282 (ADP3-31): an adoption agreement opens the adoption planning page's subsidy stop.
        const aid = subject?.details?.['adoptionId'];
        if (aid) return adoptionSubsidyLink(recordId, aid, 'agreement');
        const gid = subject?.details?.['guardianshipId'];
        return gid ? `/app/casework/cases/${recordId}/guardianship/${gid}/agreement` : undefined;
      },
    });
    this.orders.addOrderListener({ orderRecorded: (tx, o) => this.orderRecorded(tx, o) });
  }

  create(
    actor: ActorContext,
    caseId: string,
    input: { childPersonId: string } & AgreementTermsInput,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertWorker(ctx, actor.userId, caps);
      const g = await this.guardianship(tx, caseId, input.childPersonId);
      await this.gate.openStep(tx, g, 'agreement');
      const [open] = await tx.db
        .select({ id: subsidyAgreement.id })
        .from(subsidyAgreement)
        .where(
          and(
            eq(subsidyAgreement.childPersonId, input.childPersonId),
            eq(subsidyAgreement.program, 'guardianship'),
            inArray(subsidyAgreement.status, [...OPEN]),
          ),
        );
      if (open) throw new InvalidTransitionError('This child already has a guardianship agreement.');
      const { definition, version } = await this.defs.currentWorkflow(tx, KIND);
      const [row] = await tx.db
        .insert(subsidyAgreement)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          program: 'guardianship',
          endOn: await this.endOn(tx, input.childPersonId),
          startOn: await this.orderOn(tx, caseId, input.childPersonId),
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, caseId, 'finance.subsidy-agreement-drafted', { agreementId: row!.id });
      return this.applyTerms(tx, row!, input);
    });
  }

  update(
    actor: ActorContext,
    id: string,
    terms: AgreementTermsInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'agreement');
      const saved = await this.applyTerms(tx, row, terms);
      await this.audit(tx, row.caseId, 'finance.subsidy-agreement-updated', { agreementId: id });
      return saved;
    });
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx, row, ctx, gid) => {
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
        startOn: (await this.orderOn(tx, row.caseId, row.childPersonId)) ?? row.startOn,
        ...(await this.payees(tx, row)),
      });
      await this.approvals.submit(tx, {
        subjectType: SUBSIDY_AGREEMENT_SUBJECT,
        subjectId: id,
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
        kind: KIND,
        title: `Guardianship agreement review · ${ctx.caseNumber}`,
        summary: `Guardianship assistance agreement · ends ${row.endOn ?? 'not set'}`,
        dueAt: addHours(tx.now, 72),
        // GAP1-36: the system comment; the guardianship names the planning page the inbox opens.
        details: { comments: 'Guardianship agreement submitted for review', guardianshipId: gid },
      });
      await this.audit(tx, row.caseId, 'finance.subsidy-agreement-submitted', { agreementId: id });
      return saved;
    });
  }

  /**
   * GAP1-40, GAP1-41: the case supervisor approves or denies (the inbox's return). Approval sets the
   * start from the order of custody and guardianship when it is recorded (D3), opens the child's IV-E
   * guardianship determination and links it to the agreement (Q8 (a)).
   */
  private async decide(
    tx: Tx,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const row = await this.load(tx, r.subjectId);
    if (row.program === 'adoption') {
      const result = await this.adoption.decide(tx, row, r, d, note, actor);
      // Increments 277/282: an approved adoption agreement also gets its first annual review timer.
      if (d === 'approve') await this.reviews.agreementApproved(tx, row.id);
      return result;
    }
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
    if (action === 'approve') {
      changes.startOn = (await this.orderOn(tx, row.caseId, row.childPersonId)) ?? row.startOn;
      changes.iveDeterminationId =
        row.iveDeterminationId ??
        (await this.ive.openGuardianship(tx, { caseId: row.caseId, childPersonId: row.childPersonId }));
      // The guardians are paid: 273 pays the rate period's provider, else the agreement's provider 1.
      Object.assign(changes, await this.payees(tx, row));
    }
    await this.save(tx, row, changes);
    // Increment 277: an approved agreement gets its first annual review timer (the anniversary).
    if (action === 'approve') await this.reviews.agreementApproved(tx, row.id);
    await this.audit(tx, row.caseId, `finance.subsidy-agreement-${next.to}`, {
      agreementId: row.id,
      note,
      ...(changes.iveDeterminationId ? { iveDeterminationId: changes.iveDeterminationId } : {}),
      ...(changes.provider1RefId
        ? { provider1RefId: changes.provider1RefId, provider2RefId: changes.provider2RefId ?? null }
        : {}),
    });
  }

  /** D3: the order of custody and guardianship sets the open agreement's start date. */
  private async orderRecorded(tx: Tx, o: RecordedOrderFact): Promise<void> {
    if (o.type !== CUSTODY_AND_GUARDIANSHIP_ORDER) return;
    const rows = await tx.db
      .select()
      .from(subsidyAgreement)
      .where(
        and(
          eq(subsidyAgreement.caseId, o.caseId),
          eq(subsidyAgreement.childPersonId, o.childPersonId),
          eq(subsidyAgreement.program, 'guardianship'),
          inArray(subsidyAgreement.status, [...OPEN, 'denied']),
        ),
      );
    for (const row of rows) {
      if (row.startOn) continue;
      if (row.endOn && o.orderedOn > row.endOn) continue;
      await this.save(tx, row, { startOn: o.orderedOn });
      // Increment 277: an approved agreement that only now has its start gets its review timer.
      if (row.status === 'approved') await this.reviews.agreementApproved(tx, row.id);
      await this.audit(tx, row.caseId, 'finance.subsidy-agreement-started', {
        agreementId: row.id,
        startOn: o.orderedOn,
        orderId: o.orderId,
      });
    }
  }

  private async applyTerms(tx: Tx, row: Row, t: AgreementTermsInput): Promise<Row> {
    const today = await this.calendar.today(tx);
    const details = [];
    for (const f of ['signer1SignedOn', 'signer2SignedOn', 'directorSignedOn'] as const)
      if ((t[f] ?? '') > today)
        details.push({ field: f, code: 'IN_FUTURE', message: 'The date cannot be in the future.' });
    if (t.agreementType && !(await this.codes.keys(tx, 'subsidy-agreement-type')).includes(t.agreementType))
      details.push({
        field: 'agreementType',
        code: 'INVALID',
        message: 'Choose an agreement type from the list.',
      });
    const merged = mergeSignatures(row.signatures, t.signatures, tx.now.toISOString(), tx.actor.userId);
    details.push(...merged.problems);
    let checklist: { form: { key: string; version: number } } | null = null;
    if (t.checklistAnswers) {
      const form = await this.facts.checklistForm(tx);
      const known = new Set(form.definition.sections.flatMap((s) => s.fields.map((f) => f.key)));
      for (const k of Object.keys(t.checklistAnswers).filter((x) => !known.has(x)))
        details.push({
          field: `checklist.${k}`,
          code: 'UNKNOWN',
          message: 'Not a question of the checklist.',
        });
      checklist = { form: { key: form.definition.key, version: form.version } };
      // Wrong values are refused on a draft save; missing answers wait for the submit guard.
      const problems = (await this.facts.checklistProblems(tx, t.checklistAnswers)).filter(
        (p) => p.code !== 'REQUIRED',
      );
      for (const p of problems) details.push({ ...p, field: `checklist.${p.field}` });
    }
    if (details.length) throw new ValidationError('Check the highlighted fields.', details);
    const pick = <K extends keyof AgreementTermsInput>(k: K, fallback: Row[keyof Row & K]) =>
      t[k] === undefined ? fallback : t[k];
    return this.save(tx, row, {
      agreementType: pick('agreementType', row.agreementType) as string | null,
      signer1SignedOn: pick('signer1SignedOn', row.signer1SignedOn) as string | null,
      signer2SignedOn: pick('signer2SignedOn', row.signer2SignedOn) as string | null,
      directorSignedOn: pick('directorSignedOn', row.directorSignedOn) as string | null,
      signedDocumentUploaded: t.signedDocumentUploaded ?? row.signedDocumentUploaded,
      signatures: merged.signatures,
      ...(checklist
        ? {
            checklistAnswers: { ...t.checklistAnswers },
            checklistFormKey: checklist.form.key,
            checklistFormVersion: checklist.form.version,
          }
        : {}),
      endOn: row.endOn ?? (await this.endOn(tx, row.childPersonId)),
      startOn: row.startOn ?? (await this.orderOn(tx, row.caseId, row.childPersonId)),
      ...(await this.payees(tx, row)),
    });
  }

  /**
   * The guardians who are paid (flagged by increment 279). Provider 1 is the primary guardian's
   * provider (chosen on the application, or pinned from the placement provider when the application
   * was saved, 269); provider 2 is the secondary guardian's own provider when there is one. Set while
   * the agreement is drafted or sent (so the screens show who will be paid) and again on approval,
   * never after, so an approved switch (279) keeps the providers it swapped. Nothing when no guardian
   * provider is known yet.
   */
  private async payees(tx: Tx, row: Row): Promise<Partial<Row>> {
    const g = (await this.cases.assistanceFacts(tx, row.caseId, row.childPersonId)).guardianship;
    const primary = g?.guardianProviderId ?? null;
    if (!primary) return {};
    const secondary = g?.secondaryProviderId ?? null;
    return { provider1RefId: primary, provider2RefId: secondary && secondary !== primary ? secondary : null };
  }

  /** GAP1-33, GAP1-47: the child's 18th birthday (`finance.subsidy-parameters` end-age). */
  private async endOn(tx: Tx, childPersonId: string): Promise<string | null> {
    const [child] = await this.persons.summaries(tx, [childPersonId]);
    if (!child?.birthDate) return null;
    return agreementEndOn(child.birthDate, await readSubsidyParameters(this.defs, tx));
  }

  private orderOn(tx: Tx, caseId: string, childPersonId: string): Promise<string | null> {
    return this.facts.orderOn(tx, caseId, childPersonId);
  }

  /** The child's guardianship on the case (the planning the agreement belongs to). */
  private async guardianship(tx: Tx, caseId: string, childPersonId: string): Promise<string> {
    const g = (await this.cases.assistanceFacts(tx, caseId, childPersonId)).guardianship;
    if (!g) throw new InvalidTransitionError('Start the guardianship planning first.');
    return g.id;
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, id));
    if (!row) throw new NotFoundError('Agreement not found');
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

  /** A change by the family worker to a guardianship agreement still being drafted or denied. */
  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: Row, ctx: ServiceCaseContext, guardianshipId: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      if (row.program !== 'guardianship') throw new NotFoundError('Agreement not found');
      const ctx = await this.cases.context(tx, row.caseId);
      assertWorker(ctx, actor.userId, caps);
      if (!(EDITABLE as readonly string[]).includes(row.status))
        throw new InvalidTransitionError('This agreement cannot be changed now.');
      const gid = await this.guardianship(tx, row.caseId, row.childPersonId);
      await this.gate.openStep(tx, gid, 'agreement');
      return fn(tx, row, ctx, gid);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}

function assertWorker(ctx: ServiceCaseContext, userId: string, caps: readonly string[]): void {
  if (!caps.includes('finance.agreement.use') || !caps.includes('casework.case.use'))
    throw new ForbiddenError('You cannot change guardianship agreements.');
  if (ctx.familyWorkerId !== userId)
    throw new ForbiddenError('Only the family worker of this case changes its agreements.');
  assertNotSealedCase(ctx);
}
