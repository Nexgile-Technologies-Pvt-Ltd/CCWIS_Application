import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseAssessment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  type FieldAssessment,
  type FieldAssessmentTemplate,
  type FieldCommit,
  type FieldRecord,
  savingRecord,
} from '../../../common/field-work.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { AssessmentBody, ReviseBody, SendBody } from './case-assessments.controller.js';
import { CaseAssessmentsService } from './case-assessments.js';
import { ASSESSMENT_TEMPLATES, type caseAssessmentsOf } from './case-assessments.view.js';

type CaseAssessments = Awaited<ReturnType<typeof caseAssessmentsOf>>;

/**
 * Service-case assessments in the CCWIS Field mobile app (C16; API contract §6, §8.2). The catalogue
 * and the assessments are the case page's own (CaseAssessmentsService.forCase); `assessment.save`
 * and `assessment.submit` run CaseAssessmentsService (submit, revise, send) with its validation, its
 * lifecycle and its supervisor queue, keeping the id the device made.
 */
@Injectable()
export class ServiceFieldAssessments {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly service: CaseAssessmentsService,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  /** The case view's catalogue and assessments (newest first), as the phone holds them. */
  async fields(
    tx: Tx,
    view: CaseAssessments,
  ): Promise<{ assessmentTemplates: FieldAssessmentTemplate[]; assessments: FieldAssessment[] }> {
    const assessmentTemplates = view.templates.map((e) => ({
      template: e.template,
      form: e.form,
      perChild: e.perChild,
      noApproval: e.noApproval,
      legacy: e.legacy,
      offered: e.offered,
      dueDays: e.dueDays,
    }));
    // The view leaves out where the answers are kept; the form version is read from there.
    const ids = view.items.map((i) => i.id);
    const stored = ids.length
      ? await tx.db
          .select({ id: caseAssessment.id, formResponseId: caseAssessment.formResponseId })
          .from(caseAssessment)
          .where(inArray(caseAssessment.id, ids))
      : [];
    const responseOf = new Map(stored.map((r) => [r.id, r.formResponseId]));
    const assessments: FieldAssessment[] = [];
    for (const a of view.items) {
      const responseId = responseOf.get(a.id);
      const response = responseId ? await this.responses.get(tx, responseId).catch(() => null) : null;
      assessments.push({
        id: a.id,
        template: a.template,
        label: (await this.codes.labelOf(tx, ASSESSMENT_TEMPLATES, a.template)) ?? a.template,
        formKey: response?.formKey ?? a.formKey ?? a.template,
        formVersion: response?.formVersion ?? 0,
        status: a.status,
        version: a.version,
        answers: response?.answers ?? null,
        childPersonId: a.childPersonId,
        childPersonIds: a.childPersonIds,
        result: a.result,
        submittedAt: a.submittedAt,
        decisionNote: a.decisionNote,
        routedTo: a.routedTo,
        updatedAt: a.updatedAt,
      });
    }
    return { assessmentTemplates, assessments };
  }

  async save(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    payload: unknown,
    baseVersion: number | null,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const saved = savingRecord(actor, commit, (tx) => this.read(tx, assessmentId));
    if (baseVersion === null) {
      const input = parseBody(AssessmentBody, payload);
      await this.assertNew(actor, assessmentId);
      await this.service.submit(saved.actor, caseId, { ...input, id: assessmentId }, caps);
    } else {
      const input = parseBody(ReviseBody, payload);
      await this.assertOnCase(actor, caseId, assessmentId);
      await this.service.revise(saved.actor, assessmentId, input, caps, baseVersion);
    }
    return saved.record();
  }

  async submit(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const saved = savingRecord(actor, commit, (tx) => this.read(tx, assessmentId));
    const { supervisorId } = parseBody(SendBody, payload ?? {});
    await this.assertOnCase(actor, caseId, assessmentId);
    await this.service.send(saved.actor, assessmentId, supervisorId, caps);
    return saved.record();
  }

  /**
   * The device's id must be new: a create resent as another command is refused rather than run twice
   * (the primary key would refuse it too, as an error the device could only retry).
   */
  private assertNew(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const [taken] = await tx.db
        .select({ id: caseAssessment.id })
        .from(caseAssessment)
        .where(eq(caseAssessment.id, id));
      if (taken) throw new ValidationError('An assessment with this id already exists.', []);
    });
  }

  /** The service finds an assessment by its id alone; the device names its case, which must match. */
  private assertOnCase(actor: ActorContext, caseId: string, assessmentId: string) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select({ caseId: caseAssessment.caseId })
        .from(caseAssessment)
        .where(and(eq(caseAssessment.id, assessmentId), isNull(caseAssessment.deletedAt)));
      if (row?.caseId !== caseId) throw new NotFoundError('Assessment not found');
    });
  }

  /** The saved assessment as the device records it: its version, status and result. */
  private async read(tx: Tx, id: string): Promise<FieldRecord> {
    const [row] = await tx.db
      .select({
        id: caseAssessment.id,
        version: caseAssessment.version,
        status: caseAssessment.status,
        result: caseAssessment.result,
      })
      .from(caseAssessment)
      .where(eq(caseAssessment.id, id));
    if (!row) throw new Error(`Assessment ${id} was not saved`);
    return { id: row.id, version: row.version, status: row.status, result: row.result };
  }
}
