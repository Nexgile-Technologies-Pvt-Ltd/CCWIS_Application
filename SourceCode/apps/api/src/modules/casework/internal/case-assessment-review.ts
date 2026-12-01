import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseAssessment } from '@ccwis/db';
import type { Actor } from '@ccwis/engine-workflow';
import { eq } from 'drizzle-orm';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { FormResponses } from '../../forms/forms.api.js';
import {
  addHours,
  type ApprovalDecision,
  type ApprovalQueue,
  type AssessmentReviewInput,
  assertReview,
  catalogueEntry,
  type DefinitionReader,
  type PendingApproval,
  publishFollowUps,
  recordEducationOutcomes,
} from '../../workflow/workflow.api.js';
import type { PersonEducationWriter } from '../../person/person.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { acceptAssignment } from './assessment-facilitator.js';
import { ASSESSMENT_TEMPLATES } from './case-assessments.view.js';
import { checkSupervisor } from './case-closure-extras.js';
import type { ServiceCaseRow } from './casework.store.js';

const KIND = 'casework.assessment';
type Row = typeof caseAssessment.$inferSelect;

/**
 * The supervisor's side of a service-case assessment (split from case-assessments.ts in increment
 * 201): sending it to the approval queue, the review on the record (Assessment Status Accepted or
 * Rejected, comments, signature, and the reviewed date the catalogue asks for — as on the CPS case,
 * A-10) and the decision itself, from the record or from the approval inbox.
 */
export class CaseAssessmentReview {
  constructor(
    private readonly defs: DefinitionReader,
    private readonly codes: CodeTableReader,
    private readonly approvals: ApprovalQueue,
    private readonly users: UserDirectory,
    private readonly responses: FormResponses,
    /** Increment 207: records an approved best interest determination on the Education record. */
    private readonly education?: PersonEducationWriter,
  ) {}

  async queue(
    tx: Tx,
    row: ServiceCaseRow,
    id: string,
    template: string,
    result: string,
    supervisorId: string | undefined,
    actor: ActorContext,
  ) {
    await checkSupervisor(tx, this.users, actor.userId, supervisorId);
    const label =
      (await this.codes.values(tx, ASSESSMENT_TEMPLATES)).find((v) => v.key === template)?.label ?? template;
    await this.approvals.submit(tx, {
      subjectType: KIND,
      subjectId: id,
      recordType: SERVICE_CASE_RECORD,
      recordId: row.id,
      kind: KIND,
      title: `${label} · ${row.caseNumber}`,
      summary: `Result: ${result || 'recorded'}`,
      dueAt: addHours(tx.now, 48),
      assignedTo: supervisorId ?? null,
      // Increment 156 (ASSESSMENTS PENDING APPROVAL: SUB TYPE is the template).
      // Increment 202: the template and result, for the 24-hour flag (work.approval-24h).
      details: { subType: label, template, result },
    });
  }

  /** Increment 201 (A-10): the review recorded on the assessment decides its pending approval. */
  async onRecord(tx: Tx, current: Row, input: AssessmentReviewInput, caps: readonly string[]) {
    if (current.status !== 'submitted')
      throw new InvalidTransitionError('This assessment is not waiting for a supervisor.');
    assertReview(await catalogueEntry(tx, this.defs, current.template), input);
    await tx.db
      .update(caseAssessment)
      .set({
        decisionNote: input.comments ?? null,
        supervisorSignature: input.signature ?? null,
        reviewedOn: input.reviewedOn ?? null,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(caseAssessment.id, current.id));
    const decision = input.status === 'accepted' ? 'approve' : 'return';
    const pending = await this.approvals.pendingFor(tx, current.id);
    if (!pending) throw new InvalidTransitionError('This assessment is not waiting for a supervisor.');
    // The queue's request is closed here, and the decision applied as the queue would apply it.
    await this.approvals.resolve(tx, current.id, decision, input.comments, caps);
    await this.decide(
      tx,
      { subjectId: current.id, submittedBy: pending.submittedBy } as PendingApproval,
      decision,
      input.comments,
      { userId: tx.actor.userId, roles: caps },
    );
    if (decision !== 'approve') return { id: current.id, status: 'returned' };
    // Increment 209 (Q3): an accepted meeting referral offers "Assign to Facilitator" (rule data).
    const assign = await acceptAssignment(tx, this.defs, current.template);
    return { id: current.id, status: 'approved', ...(assign ? { assign: { responsibility: assign } } : {}) };
  }

  /** The decision, from the record or the approval inbox. The worker cannot approve their own. */
  async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    if (decision === 'approve' && request.submittedBy === actor.userId)
      throw new ForbiddenError('You completed this assessment; another supervisor approves it.');
    const [row] = await tx.db.select().from(caseAssessment).where(eq(caseAssessment.id, request.subjectId));
    if (!row) throw new NotFoundError('Assessment not found');
    // Increment 201 (A-10, as on the CPS case): approved only with the reviewed date where it is asked.
    const entry = await catalogueEntry(tx, this.defs, row.template);
    if (decision === 'approve' && entry.reviewedDate && !row.reviewedOn) {
      const message = 'Please select Supervisor Reviewed Date';
      throw new ValidationError(`${message}: open the assessment on the case to review it.`, [
        { field: 'reviewedOn', code: 'REQUIRED', message },
      ]);
    }
    const status = decision === 'approve' ? 'approved' : 'returned';
    await tx.db
      .update(caseAssessment)
      .set({
        status,
        decidedBy: actor.userId,
        decidedAt: tx.now,
        decisionNote: note ?? row.decisionNote,
        version: row.version + 1,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(caseAssessment.id, row.id));
    await tx.audit({
      action: `casework.assessment-${status}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { assessmentId: row.id, template: row.template, note },
    });
    // Increment 211: an approved assessment raises the follow-ups its form decides (outbox facts).
    if (decision === 'approve') {
      const response = await this.responses.get(tx, row.formResponseId);
      const definition = await this.defs.formAt(tx, response.formKey, response.formVersion);
      await publishFollowUps(tx, this.defs, {
        definition,
        answers: response.answers,
        assessmentId: row.id,
        template: row.template,
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
      });
      // Increment 207: a best interest determination is recorded on the child's Education record.
      if (this.education)
        await recordEducationOutcomes(tx, this.education, {
          definition,
          answers: response.answers,
          assessmentId: row.id,
          template: row.template,
        });
    }
  }
}
