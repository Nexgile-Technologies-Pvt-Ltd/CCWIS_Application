import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { caseAssessment, uuidv7 } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { withChildRow } from '../../../common/form-answers.js';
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
  PERSON_EDUCATION,
  type PersonEducationWriter,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import { ORG_UNITS, type OrgUnitReader } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalQueue,
  type ApprovalRegistry,
  assessmentApprovalLink,
  assertEditable,
  assertOffered,
  assessmentResult,
  catalogueEntry,
  checkedDocuments,
  copiedAnswers,
  DEFINITION_READER,
  type DefinitionReader,
  followUpsDone,
  publishSaveFollowUps,
  savedStatus,
  startableEntry,
  timeframesOf,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { YouthAgeCheck } from './case-assessment-ages.js';
import { assessmentChildren, followUpRef, validatedForm } from './case-assessment-children.js';
import { CaseAssessmentReview } from './case-assessment-review.js';
import { ASSESSMENT_TEMPLATES, caseAreas, caseAssessmentsOf, dueOnFor } from './case-assessments.view.js';
import { assertFamilyWorker, loadCase, type ServiceCaseRow } from './casework.store.js';

const KIND = 'casework.assessment';

export interface AssessmentInput {
  readonly template: string;
  readonly childPersonId?: string | undefined;
  readonly answers: FormResponse;
  readonly draft?: boolean | undefined;
  readonly supervisorId?: string | undefined;
  /** Increment 201 (A-18): case documents attached from the form's documents checklist. */
  readonly documentIds?: readonly string[] | undefined;
  /** C16: the id the CCWIS Field mobile app made offline (field-assessments.ts); never from the web. */
  readonly id?: string | undefined;
}
export interface ReviseInput {
  readonly answers: FormResponse;
  readonly childPersonId?: string | undefined;
  readonly documentIds?: readonly string[] | undefined;
}

/**
 * Assessments on a service case (increment 96; Assessments tab): the family worker completes a
 * template from the catalogue, validated by the same form engine the browser runs; the result is
 * worked out by the catalogue's decision tables, and a supervisor approves or returns it. The worker
 * cannot approve their own. Increment 124: save as draft, edit and resubmit after a return, choose
 * the supervisor, and the due date from the case start.
 * Increment 201 (the one lifecycle, parity with the CPS case): program-assignment gating, delete a
 * draft, copy to a new pre-filled draft, the supervisor's review on the record (status, comments,
 * signature, reviewed date), templates completed on save, and the documents checklist.
 */
@Injectable()
export class CaseAssessmentsService implements OnModuleInit {
  private readonly review: CaseAssessmentReview;

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(APPROVAL_QUEUE) approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(ORG_UNITS) private readonly orgUnits: OrgUnitReader,
    @Inject(PERSON_EDUCATION) education: PersonEducationWriter,
    private readonly ages: YouthAgeCheck,
  ) {
    this.review = new CaseAssessmentReview(defs, codes, approvals, users, responses, education);
  }

  private get readers() {
    const { defs, codes, users, programs, documents, orgUnits } = this;
    return { defs, codes, users, programs, documents, orgUnits };
  }

  /** For the case view: the assessments, the catalogue the case lists and what is due. */
  forCase(tx: Tx, row: Pick<ServiceCaseRow, 'id' | 'caseType' | 'serviceStartOn' | 'programArea'>) {
    return caseAssessmentsOf(tx, this.readers, row, (id) => this.responses.get(tx, id));
  }

  onModuleInit(): void {
    this.registry.register({
      kinds: [KIND],
      decide: (tx, r, d, n, a) => this.review.decide(tx, r, d, n, a),
      // Increment 202 (A-13): the inbox opens the instance on the case, for a viewer who can read it.
      link: assessmentApprovalLink(SERVICE_CASE_RECORD, 'casework.case.read'),
    });
  }

  /** Records an assessment: sent to the supervisor, completed (no approval), or kept as a draft. */
  submit(actor: ActorContext, caseId: string, input: AssessmentInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.workable(tx, caseId, actor, caps);
      await assertCodes(tx, this.codes, [
        { field: 'template', table: ASSESSMENT_TEMPLATES, value: input.template },
      ]);
      const entry = await startableEntry(tx, this.defs, input.template);
      const areas = await caseAreas(tx, this.programs, row);
      assertOffered(entry, areas);
      // Increment 147: a client naming one child gets it as the child grid's row.
      const answers = entry.perChild
        ? withChildRow((await this.defs.form(tx, entry.form)).definition, input.answers, input.childPersonId)
        : input.answers;
      const draft = input.draft === true;
      const status = savedStatus(entry, draft);
      const { definition, version } = await validatedForm(
        tx,
        this.readers,
        caseId,
        entry.form,
        answers,
        draft,
      );
      const children = await assessmentChildren(
        tx,
        caseId,
        entry,
        input.childPersonId,
        definition,
        answers,
        draft,
      );
      const documentIds = await this.attached(tx, caseId, input.template, input.documentIds, draft);
      const id = input.id ?? uuidv7();
      const formResponseId = await this.save(tx, definition.key, version, id, answers);
      const result = draft ? null : await assessmentResult(tx, this.defs, entry, definition, answers);
      const { dueDays } = await timeframesOf(tx, this.defs, entry, areas);
      await tx.db.insert(caseAssessment).values({
        id,
        agencyId: actor.agencyId,
        caseId,
        template: input.template,
        childPersonId: children[0] ?? null,
        childPersonIds: children,
        formResponseId,
        result,
        status,
        dueOn: await dueOnFor(tx, this.defs, this.codes, row, { template: entry.template, dueDays }),
        submittedAt: draft ? null : tx.now,
        decidedAt: status === 'completed' ? tx.now : null,
        routedTo: input.supervisorId ?? null,
        documentIds,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await tx.audit({
        action: `casework.assessment-${draft ? 'drafted' : status}`,
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { assessmentId: id, template: input.template, form: `${definition.key}@v${version}`, result },
      });
      // Increments 209–210: the follow-ups a save raises (the placement notice's entry).
      const ref = followUpRef(id, input.template, caseId);
      await publishSaveFollowUps(tx, this.defs, { ...ref, definition, answers, previous: null, status });
      if (status === 'submitted')
        await this.review.queue(tx, row, id, input.template, result ?? '', input.supervisorId, actor);
      return { id, result, status };
    });
  }

  /** Increment 124: a draft or returned (rejected) assessment is changed in place by the family worker. */
  revise(
    actor: ActorContext,
    assessmentId: string,
    input: ReviseInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const current = await this.load(tx, assessmentId);
      assertVersion(current.version, expected, 'assessment'); // Increment 132 (F4 phase 1).
      await this.workable(tx, current.caseId, actor, caps);
      assertEditable(current.status);
      const entry = await catalogueEntry(tx, this.defs, current.template);
      const childPersonId = input.childPersonId ?? current.childPersonId ?? undefined;
      const answers = entry.perChild
        ? withChildRow((await this.defs.form(tx, entry.form)).definition, input.answers, childPersonId)
        : input.answers;
      const { definition, version } = await validatedForm(
        tx,
        this.readers,
        current.caseId,
        entry.form,
        answers,
        true,
      );
      const children = await assessmentChildren(
        tx,
        current.caseId,
        entry,
        childPersonId,
        definition,
        answers,
        true,
      );
      const documentIds = input.documentIds
        ? await this.attached(tx, current.caseId, current.template, input.documentIds, true)
        : current.documentIds;
      const previous = (await this.responses.get(tx, current.formResponseId)).answers;
      const formResponseId = await this.save(tx, definition.key, version, current.id, answers);
      const [saved] = await tx.db
        .update(caseAssessment)
        .set({
          formResponseId,
          childPersonId: children[0] ?? null,
          childPersonIds: children,
          documentIds,
          version: current.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(caseAssessment.id, current.id), eq(caseAssessment.version, current.version)))
        .returning({ id: caseAssessment.id });
      if (!saved) throw new ConcurrencyConflictError('Someone else changed this assessment. Reload it.');
      await tx.audit({
        action: 'casework.assessment-revised',
        entityType: SERVICE_CASE_RECORD,
        entityId: current.caseId,
        after: { assessmentId: current.id, form: `${definition.key}@v${version}` },
      });
      const { template, caseId } = current;
      const ref = followUpRef(current.id, template, caseId);
      await publishSaveFollowUps(tx, this.defs, { ...ref, definition, answers, previous });
      return { id: current.id };
    });
  }

  /** Increment 124: sends a draft, or a rejected one again, to the (chosen) supervisor; or completes it. */
  send(actor: ActorContext, assessmentId: string, supervisorId: string | undefined, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const current = await this.load(tx, assessmentId);
      const row = await this.workable(tx, current.caseId, actor, caps);
      if (!['draft', 'returned'].includes(current.status))
        throw new InvalidTransitionError('This assessment is already with the supervisor.');
      const entry = await catalogueEntry(tx, this.defs, current.template);
      const answers = (await this.responses.get(tx, current.formResponseId)).answers;
      const { definition } = await validatedForm(
        tx,
        this.readers,
        current.caseId,
        entry.form,
        answers,
        false,
      );
      const children = await assessmentChildren(
        tx,
        current.caseId,
        entry,
        current.childPersonId ?? undefined,
        definition,
        answers,
        false,
      );
      await this.attached(tx, current.caseId, current.template, current.documentIds, false);
      // Demo validation, video 9 (B-5, B-18): a youth-only template is for its ages only.
      await this.ages.assert(tx, current.template, definition, answers);
      const result = await assessmentResult(tx, this.defs, entry, definition, answers);
      const status = savedStatus(entry, false);
      await tx.db
        .update(caseAssessment)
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
        .where(eq(caseAssessment.id, current.id));
      const action =
        status === 'completed' ? 'completed' : current.status === 'returned' ? 'resubmitted' : 'submitted';
      await tx.audit({
        action: `casework.assessment-${action}`,
        entityType: SERVICE_CASE_RECORD,
        entityId: current.caseId,
        after: { assessmentId: current.id, template: current.template, result },
      });
      // Increment 205: a completed (or sent) follow-up assessment marks its due item done.
      await followUpsDone(tx, this.defs, { recordId: current.caseId, template: current.template, status });
      if (status === 'submitted')
        await this.review.queue(tx, row, current.id, current.template, result, supervisorId, actor);
      return { id: current.id, result, status };
    });
  }

  /** Increment 201 (A-8): a draft is removed from the case (kept, marked deleted). */
  remove(actor: ActorContext, assessmentId: string, caps: readonly string[], expected?: number) {
    return this.uow.run(actor, async (tx) => {
      const current = await this.load(tx, assessmentId);
      assertVersion(current.version, expected, 'assessment');
      await this.workable(tx, current.caseId, actor, caps);
      if (current.status !== 'draft') throw new InvalidTransitionError('Only a draft can be deleted.');
      await tx.db
        .update(caseAssessment)
        .set({ deletedAt: tx.now, version: current.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(caseAssessment.id, current.id));
      await tx.audit({
        action: 'casework.assessment-deleted',
        entityType: SERVICE_CASE_RECORD,
        entityId: current.caseId,
        after: { assessmentId: current.id, template: current.template },
      });
    });
  }

  /** Increment 201 (A-8): a new draft of the same template, pre-filled from this one (no signatures). */
  copy(actor: ActorContext, assessmentId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const source = await this.load(tx, assessmentId);
      const row = await this.workable(tx, source.caseId, actor, caps);
      const entry = await startableEntry(tx, this.defs, source.template);
      const areas = await caseAreas(tx, this.programs, row);
      assertOffered(entry, areas);
      const served = await this.defs.form(tx, entry.form);
      const answers = copiedAnswers(
        served.definition,
        (await this.responses.get(tx, source.formResponseId)).answers,
      );
      const { definition, version } = await validatedForm(
        tx,
        this.readers,
        row.id,
        entry.form,
        answers,
        true,
      );
      const id = uuidv7();
      const { dueDays } = await timeframesOf(tx, this.defs, entry, areas);
      await tx.db.insert(caseAssessment).values({
        id,
        agencyId: actor.agencyId,
        caseId: row.id,
        template: source.template,
        childPersonId: source.childPersonId,
        childPersonIds: source.childPersonIds,
        formResponseId: await this.save(tx, definition.key, version, id, answers),
        status: 'draft',
        dueOn: await dueOnFor(tx, this.defs, this.codes, row, { template: entry.template, dueDays }),
        copiedFrom: source.id,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await tx.audit({
        action: 'casework.assessment-copied',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.id,
        after: { assessmentId: id, copiedFrom: source.id, template: source.template },
      });
      return { id };
    });
  }

  /** Increment 201 (A-10): the supervisor's review on the record, as on the CPS case. */
  reviewOnRecord(
    actor: ActorContext,
    assessmentId: string,
    input: Parameters<CaseAssessmentReview['onRecord']>[2],
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) =>
      this.review.onRecord(tx, await this.load(tx, assessmentId), input, caps),
    );
  }

  private async attached(
    tx: Tx,
    caseId: string,
    template: string,
    documentIds: readonly string[] | undefined,
    draft: boolean,
  ) {
    const caseDocumentIds = await this.documents.idsFor(tx, DOCUMENT_SUBJECTS.serviceCase, caseId);
    return checkedDocuments(tx, this.defs, this.documents, {
      template,
      documentIds: documentIds ?? [],
      caseDocumentIds,
      draft,
    });
  }

  private save(tx: Tx, formKey: string, formVersion: number, id: string, answers: FormResponse) {
    return this.responses.save(tx, { formKey, formVersion, subjectType: KIND, subjectId: id, answers });
  }

  private async workable(tx: Tx, caseId: string, actor: ActorContext, caps: readonly string[]) {
    const row = await loadCase(tx, caseId);
    assertFamilyWorker(row, actor.userId, caps);
    if (row.status !== 'open') throw new ValidationError('The case is not open.');
    return row;
  }

  private async load(tx: Tx, id: string) {
    const [row] = await tx.db
      .select()
      .from(caseAssessment)
      .where(and(eq(caseAssessment.id, id), isNull(caseAssessment.deletedAt)));
    if (!row) throw new NotFoundError('Assessment not found');
    return row;
  }
}
