import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { assessment } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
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
  type CatalogueEntry,
  catalogueEntry,
  type DefinitionReader,
  type PendingApproval,
  publishFollowUps,
  recordEducationOutcomes,
} from '../../workflow/workflow.api.js';
import type { PersonEducationWriter } from '../../person/person.api.js';
import { CASE_REQUEST_WORKFLOW, INVESTIGATION_RECORD } from '../investigation.api.js';
import { hoursFor } from './case-timers.js';
import type { InvestigationRow } from './investigation.store.js';

const KIND = 'investigation.assessment';
type Row = typeof assessment.$inferSelect;

/**
 * The supervisor's side of a CPS assessment (split from cps-assessments.service.ts in increment
 * 201): sending it to the approval queue, the review on the record (increment 147: Assessment
 * Status, signature, comments and the reviewed date the catalogue asks for) and the decision itself.
 */
export class CpsAssessmentReview {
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
    row: InvestigationRow,
    id: string,
    type: string,
    entry: CatalogueEntry,
    result: string,
    supervisorId: string | undefined,
    actor: ActorContext,
  ) {
    if (supervisorId) {
      const approvers = await this.users.withCapability(tx, 'investigation.case.approve');
      if (supervisorId === actor.userId || !approvers.some((u) => u.id === supervisorId)) {
        const message = 'Choose a supervisor who approves CPS cases.';
        throw new ValidationError(message, [{ field: 'supervisorId', code: 'INVALID', message }]);
      }
    }
    // Increment 194: a scored instrument is named by the agency's own label for the template (the
    // `assessment-type` code table, generic product default), never by one state's instrument name.
    const named = entry.result ? await this.codes.labelOf(tx, 'assessment-type', type) : null;
    const generic = entry.category === 'safety' ? 'Safety assessment' : 'Risk assessment';
    const due = await hoursFor(tx, this.defs, 'case-request-approval');
    await this.approvals.submit(tx, {
      subjectType: KIND,
      subjectId: id,
      recordType: INVESTIGATION_RECORD,
      recordId: row.id,
      kind: KIND,
      title: `${named ?? (entry.category ? generic : await this.codes.labelOf(tx, 'assessment-type', type))} · ${row.caseNumber}`,
      summary: `Result: ${result || 'recorded'}`,
      dueAt: addHours(tx.now, due.hours),
      assignedTo: supervisorId ?? null,
      // Increment 202: the template and result, for the 24-hour flag (work.approval-24h).
      details: { template: type, result },
    });
  }

  /**
   * Increment 147 (supervisor step, v1 @57m00s, @58m02s): the supervisor records the review on the
   * assessment, and the status decides the pending approval (Accepted approves, Rejected returns it).
   */
  async onRecord(tx: Tx, current: Row, input: AssessmentReviewInput, caps: readonly string[]) {
    if (current.status !== 'submitted')
      throw new InvalidTransitionError('This assessment is not waiting for a supervisor.');
    assertReview(await catalogueEntry(tx, this.defs, current.type), input);
    await tx.db
      .update(assessment)
      .set({
        decisionNote: input.comments ?? null,
        supervisorSignature: input.signature ?? null,
        reviewedOn: input.reviewedOn ?? null,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(assessment.id, current.id));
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
    return { id: current.id, status: decision === 'approve' ? 'approved' : 'returned' };
  }

  async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const [row] = await tx.db.select().from(assessment).where(eq(assessment.id, request.subjectId));
    if (!row) throw new NotFoundError('Assessment not found');
    const { definition } = await this.defs.currentWorkflow(tx, CASE_REQUEST_WORKFLOW);
    planTransition(definition, 'submitted', decision === 'approve' ? 'approve' : 'return', actor);
    if (decision === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    // Increment 147 (risk assessment "Supervisor Reviewed Date *"): approved only with the reviewed date.
    const entry = await catalogueEntry(tx, this.defs, row.type);
    if (decision === 'approve' && entry.reviewedDate && !row.reviewedOn) {
      const message = 'Please select Supervisor Reviewed Date';
      throw new ValidationError(`${message}: open the assessment on the case to review it.`, [
        { field: 'reviewedOn', code: 'REQUIRED', message },
      ]);
    }
    const status = decision === 'approve' ? 'approved' : 'returned';
    await tx.db
      .update(assessment)
      .set({
        status,
        decidedBy: actor.userId,
        decidedAt: tx.now,
        decisionNote: note ?? row.decisionNote,
        updatedBy: actor.userId,
        updatedAt: tx.now,
        version: row.version + 1,
      })
      .where(eq(assessment.id, row.id));
    await tx.audit({
      action: `investigation.assessment-${status}`,
      entityType: INVESTIGATION_RECORD,
      entityId: row.investigationId,
      after: { assessmentId: row.id, type: row.type, note },
    });
    // Increment 211: an approved assessment raises the follow-ups its form decides (outbox facts).
    if (decision === 'approve') {
      const response = await this.responses.get(tx, row.formResponseId);
      const definition = await this.defs.formAt(tx, response.formKey, response.formVersion);
      await publishFollowUps(tx, this.defs, {
        definition,
        answers: response.answers,
        assessmentId: row.id,
        template: row.type,
        recordType: INVESTIGATION_RECORD,
        recordId: row.investigationId,
      });
      // Increment 207: a best interest determination is recorded on the child's Education record.
      if (this.education)
        await recordEducationOutcomes(tx, this.education, {
          definition,
          answers: response.answers,
          assessmentId: row.id,
          template: row.type,
        });
    }
  }
}
