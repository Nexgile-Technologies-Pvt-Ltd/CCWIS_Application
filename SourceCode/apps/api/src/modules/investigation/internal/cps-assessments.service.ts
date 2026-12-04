import { ConcurrencyConflictError, InvalidTransitionError } from '@ccwis/contracts';
import { assessment, uuidv7 } from '@ccwis/db';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { withChildRow } from '../../../common/form-answers.js';
import { jurisdictionOptions } from '../../../common/jurisdictions.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  DOCUMENT_DIRECTORY,
  DOCUMENT_SUBJECTS,
  type DocumentDirectory,
} from '../../documents/documents.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_EDUCATION,
  type PersonDirectory,
  type PersonEducationWriter,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import {
  ORG_UNITS,
  type OrgUnitReader,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalQueue,
  type ApprovalRegistry,
  assessmentApprovalLink,
  type AssessmentReviewInput,
  assertEditable,
  assertOffered,
  assessmentResult,
  type CatalogueEntry,
  catalogueEntry,
  checkedDocuments,
  copiedAnswers,
  DEFINITION_READER,
  type DefinitionReader,
  followUpsDone,
  publishSaveFollowUps,
  savedStatus,
  startableEntry,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import {
  assertNoneWaiting,
  assessmentPeople,
  coveredChildren,
  loadAssessment,
  validateAssessment,
  type CpsAssessmentInput,
} from './assessment-people.js';
import { cpsAreas } from './cps-assessment-catalogue.js';
import { CpsAssessmentReview } from './cps-assessment-review.js';
import { InvestigationService } from './investigation.service.js';

const KIND = 'investigation.assessment';

/**
 * Safety and risk instruments on the CPS case (CPS-IR stage 5; split from case-items.service.ts).
 * Increment 147 (CPS-IR video v1 @43m38s–58m30s): save as draft, change and delete a draft, change
 * and send again after a return, route to a chosen supervisor, one safety assessment covering several
 * children, submission and approval times stamped, and the supervisor's review on the assessment.
 * Increment 201 (the one lifecycle, parity with the service case): program-assignment gating, copy
 * to a new pre-filled draft, templates completed on save, and the documents checklist.
 */
@Injectable()
export class CpsAssessmentsService implements OnModuleInit {
  private readonly review: CpsAssessmentReview;

  constructor(
    private readonly cases: InvestigationService,
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(USER_DIRECTORY) users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(ORG_UNITS) private readonly orgUnits: OrgUnitReader,
    @Inject(PERSON_EDUCATION) education: PersonEducationWriter,
  ) {
    this.review = new CpsAssessmentReview(defs, codes, approvals, users, responses, education);
  }

  onModuleInit(): void {
    this.registry.register({
      kinds: [KIND],
      decide: (tx, r, d, n, a) => this.review.decide(tx, r, d, n, a),
      // Increment 202 (A-13): the inbox opens the instance on the case, for a viewer who can read it.
      link: assessmentApprovalLink('investigation.case', 'investigation.case.read'),
    });
  }

  /** Records an assessment: sent to the supervisor, completed (no approval), or kept as a draft. */
  async submit(actor: ActorContext, caseId: string, input: CpsAssessmentInput, caps: readonly string[]) {
    let out = { id: '', result: null as string | null, status: '' };
    await this.cases.work(actor, caseId, caps, async (tx, row) => {
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'assessment-type', value: input.type }]);
      const entry = await startableEntry(tx, this.defs, input.type);
      assertOffered(entry, await cpsAreas(tx, this.programs, caseId));
      const draft = input.draft === true;
      const status = savedStatus(entry, draft);
      const { form, children, answers } = await this.checked(
        tx,
        caseId,
        entry,
        input.answers,
        input.childPersonId,
        draft,
      );
      if (status === 'submitted') await assertNoneWaiting(tx, caseId, input.type, children);
      const documentIds = await this.attached(tx, caseId, input.type, input.documentIds, draft);
      const id = input.id ?? uuidv7();
      const formResponseId = await this.save(tx, form, id, answers);
      const result = draft ? null : await assessmentResult(tx, this.defs, entry, form.definition, answers);
      await tx.db.insert(assessment).values({
        id,
        agencyId: actor.agencyId,
        investigationId: caseId,
        type: input.type,
        childPersonId: children[0] ?? null,
        childPersonIds: children,
        formResponseId,
        status,
        result,
        submittedAt: draft ? null : tx.now,
        decidedAt: status === 'completed' ? tx.now : null,
        routedTo: input.supervisorId ?? null,
        documentIds,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await tx.audit({
        action: `investigation.assessment-${draft ? 'drafted' : status}`,
        entityType: INVESTIGATION_RECORD,
        entityId: caseId,
        after: {
          assessmentId: id,
          type: input.type,
          form: `${form.definition.key}@v${form.version}`,
          result,
        },
      });
      // Increments 209–210: the follow-ups a save raises (the placement notice's entry).
      await this.saveFollowUps(tx, form.definition, answers, null, { id, type: input.type, caseId, status });
      if (status === 'submitted')
        await this.review.queue(tx, row, id, input.type, entry, result ?? '', input.supervisorId, actor);
      out = { id, result, status };
    });
    return out;
  }

  /** Increment 147: a draft or rejected assessment is changed in place (answers and documents). */
  revise(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    input: { answers: FormResponse; documentIds?: readonly string[] | undefined },
    caps: readonly string[],
    expected?: number,
  ) {
    return this.cases.work(actor, caseId, caps, async (tx) => {
      const current = await loadAssessment(tx, caseId, assessmentId);
      assertVersion(current.version, expected, 'assessment');
      assertEditable(current.status);
      const entry = await catalogueEntry(tx, this.defs, current.type);
      const { form, children } = await this.checked(tx, caseId, entry, input.answers, undefined, true);
      const documentIds = input.documentIds
        ? await this.attached(tx, caseId, current.type, input.documentIds, true)
        : current.documentIds;
      const previous = (await this.responses.get(tx, current.formResponseId)).answers;
      const formResponseId = await this.save(tx, form, current.id, input.answers);
      const [saved] = await tx.db
        .update(assessment)
        .set({
          formResponseId,
          childPersonId: children[0] ?? current.childPersonId,
          childPersonIds: children.length ? children : current.childPersonIds,
          documentIds,
          version: current.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(assessment.id, current.id), eq(assessment.version, current.version)))
        .returning({ id: assessment.id });
      if (!saved) throw new ConcurrencyConflictError('Someone else changed this assessment. Reload it.');
      await tx.audit({
        action: 'investigation.assessment-revised',
        entityType: INVESTIGATION_RECORD,
        entityId: caseId,
        after: { assessmentId: current.id, form: `${form.definition.key}@v${form.version}` },
      });
      const ref = { id: current.id, type: current.type, caseId };
      await this.saveFollowUps(tx, form.definition, input.answers, previous, ref);
    });
  }

  private saveFollowUps(
    tx: Tx,
    definition: FormDefinition,
    answers: FormResponse,
    previous: FormResponse | null,
    ref: { id: string; type: string; caseId: string; status?: string },
  ) {
    return publishSaveFollowUps(tx, this.defs, {
      ...(ref.status ? { status: ref.status } : {}),
      definition,
      answers,
      previous,
      assessmentId: ref.id,
      template: ref.type,
      recordType: INVESTIGATION_RECORD,
      recordId: ref.caseId,
    });
  }

  /** Increment 147: sends a draft, or a rejected one again, to the (chosen) supervisor; or completes it. */
  async send(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    supervisorId: string | undefined,
    caps: readonly string[],
  ) {
    let out = { id: assessmentId, result: '', status: '' };
    await this.cases.work(actor, caseId, caps, async (tx, row) => {
      const current = await loadAssessment(tx, caseId, assessmentId);
      if (!['draft', 'returned'].includes(current.status))
        throw new InvalidTransitionError('This assessment is already with the supervisor.');
      const entry = await catalogueEntry(tx, this.defs, current.type);
      const answers = (await this.responses.get(tx, current.formResponseId)).answers;
      const { form, children } = await this.checked(
        tx,
        caseId,
        entry,
        answers,
        current.childPersonId ?? undefined,
        false,
      );
      const status = savedStatus(entry, false);
      if (status === 'submitted') await assertNoneWaiting(tx, caseId, current.type, children);
      await this.attached(tx, caseId, current.type, current.documentIds, false);
      const result = await assessmentResult(tx, this.defs, entry, form.definition, answers);
      await tx.db
        .update(assessment)
        .set({
          status,
          result,
          childPersonId: children[0] ?? null,
          childPersonIds: children,
          submittedAt: tx.now,
          routedTo: supervisorId ?? null,
          decidedBy: null,
          decidedAt: status === 'completed' ? tx.now : null,
          version: current.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(assessment.id, current.id));
      const action =
        status === 'completed' ? 'completed' : current.status === 'returned' ? 'resubmitted' : 'submitted';
      await tx.audit({
        action: `investigation.assessment-${action}`,
        entityType: INVESTIGATION_RECORD,
        entityId: caseId,
        after: { assessmentId: current.id, type: current.type, result },
      });
      // Increment 205: a completed (or sent) follow-up assessment marks its due item done.
      await followUpsDone(tx, this.defs, { recordId: caseId, template: current.type, status });
      if (status === 'submitted')
        await this.review.queue(tx, row, current.id, current.type, entry, result, supervisorId, actor);
      out = { id: assessmentId, result, status };
    });
    return out;
  }

  /** Increment 147 (delete action): a draft is removed from the case (kept, marked deleted). */
  remove(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.cases.work(actor, caseId, caps, async (tx) => {
      const current = await loadAssessment(tx, caseId, assessmentId);
      assertVersion(current.version, expected, 'assessment');
      if (current.status !== 'draft') throw new InvalidTransitionError('Only a draft can be deleted.');
      await tx.db
        .update(assessment)
        .set({ deletedAt: tx.now, version: current.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(assessment.id, current.id));
      await tx.audit({
        action: 'investigation.assessment-deleted',
        entityType: INVESTIGATION_RECORD,
        entityId: caseId,
        after: { assessmentId: current.id, type: current.type },
      });
    });
  }

  /** Increment 201 (A-8): a new draft of the same template, pre-filled from this one (no signatures). */
  async copy(actor: ActorContext, caseId: string, assessmentId: string, caps: readonly string[]) {
    const id = uuidv7();
    await this.cases.work(actor, caseId, caps, async (tx) => {
      const source = await loadAssessment(tx, caseId, assessmentId);
      const entry = await startableEntry(tx, this.defs, source.type);
      assertOffered(entry, await cpsAreas(tx, this.programs, caseId));
      const served = await this.defs.form(tx, entry.form);
      const answers = copiedAnswers(
        served.definition,
        (await this.responses.get(tx, source.formResponseId)).answers,
      );
      const { form } = await this.checked(tx, caseId, entry, answers, undefined, true);
      await tx.db.insert(assessment).values({
        id,
        agencyId: actor.agencyId,
        investigationId: caseId,
        type: source.type,
        childPersonId: source.childPersonId,
        childPersonIds: source.childPersonIds,
        formResponseId: await this.save(tx, form, id, answers),
        status: 'draft',
        copiedFrom: source.id,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await tx.audit({
        action: 'investigation.assessment-copied',
        entityType: INVESTIGATION_RECORD,
        entityId: caseId,
        after: { assessmentId: id, copiedFrom: source.id, type: source.type },
      });
    });
    return { id };
  }

  /** Increment 147: the supervisor's review recorded on the assessment decides it. */
  reviewOnRecord(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    input: AssessmentReviewInput,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) =>
      this.review.onRecord(tx, await loadAssessment(tx, caseId, assessmentId), input, caps),
    );
  }

  private async attached(
    tx: Tx,
    caseId: string,
    template: string,
    documentIds: readonly string[] | undefined,
    draft: boolean,
  ) {
    const caseDocumentIds = await this.documents.idsFor(tx, DOCUMENT_SUBJECTS.investigation, caseId);
    return checkedDocuments(tx, this.defs, this.documents, {
      template,
      documentIds: documentIds ?? [],
      caseDocumentIds,
      draft,
    });
  }

  private async checked(
    tx: Tx,
    caseId: string,
    entry: CatalogueEntry,
    answers: FormResponse,
    childPersonId: string | undefined,
    draft: boolean,
  ) {
    const people = await assessmentPeople(tx, this.persons, this.calendar, caseId, this.documents);
    const served = await this.defs.form(tx, entry.form);
    // Increment 147: a client naming one child gets it as the child grid's row.
    const given = entry.perChild ? withChildRow(served.definition, answers, childPersonId) : answers;
    // Increment 206: the agency's jurisdictions, for a form that picks one (the exit survey).
    const lists = { ...people, ...(await jurisdictionOptions(tx, this.orgUnits, served.definition)) };
    const form = await validateAssessment(tx, this.codes, served, given, lists, draft);
    const children = coveredChildren(
      entry.perChild,
      form.definition,
      given,
      childPersonId,
      people['case.children'] ?? [],
      draft,
    );
    return { form, children, answers: given };
  }

  private save(
    tx: Tx,
    form: { definition: { key: string }; version: number },
    id: string,
    answers: FormResponse,
  ) {
    return this.responses.save(tx, {
      formKey: form.definition.key,
      formVersion: form.version,
      subjectType: KIND,
      subjectId: id,
      answers,
    });
  }
}
