import { ValidationError } from '@ccwis/contracts';
import { assessment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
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
import type { cpsCatalogue } from './cps-assessment-catalogue.js';
import { AssessmentBody, ReviseBody, SendBody } from './cps-assessments.controller.js';
import { CpsAssessmentsService } from './cps-assessments.service.js';

type CatalogueRow = Awaited<ReturnType<typeof cpsCatalogue>>[number];
type AssessmentRow = typeof assessment.$inferSelect;

/**
 * CPS assessments in the CCWIS Field mobile app (C16; API contract §6, §8.2). The catalogue and the
 * assessments are the case page's own (InvestigationViews.view); `assessment.save` and
 * `assessment.submit` run CpsAssessmentsService (submit, revise, send) with its validation, its
 * lifecycle and its supervisor queue, keeping the id the device made.
 */
@Injectable()
export class CpsFieldAssessments {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly service: CpsAssessmentsService,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  /** The case view's catalogue and assessments (oldest first there), newest first for the phone. */
  async fields(
    tx: Tx,
    catalogue: readonly CatalogueRow[],
    rows: readonly AssessmentRow[],
  ): Promise<{ assessmentTemplates: FieldAssessmentTemplate[]; assessments: FieldAssessment[] }> {
    const assessmentTemplates = catalogue.map((e) => ({
      template: e.template,
      form: e.form,
      perChild: e.perChild,
      noApproval: e.noApproval,
      legacy: e.legacy,
      offered: e.offered,
      dueDays: e.dueDays,
    }));
    const assessments: FieldAssessment[] = [];
    for (const a of [...rows].reverse()) {
      const response = await this.responses.get(tx, a.formResponseId).catch(() => null);
      assessments.push({
        id: a.id,
        template: a.type,
        label: (await this.codes.labelOf(tx, 'assessment-type', a.type)) ?? a.type,
        formKey: response?.formKey ?? catalogue.find((e) => e.template === a.type)?.form ?? a.type,
        formVersion: response?.formVersion ?? 0,
        status: a.status,
        version: a.version,
        answers: response?.answers ?? null,
        childPersonId: a.childPersonId,
        childPersonIds: a.childPersonIds,
        result: a.result,
        submittedAt: a.submittedAt?.toISOString() ?? null,
        decisionNote: a.decisionNote,
        routedTo: a.routedTo,
        updatedAt: a.updatedAt.toISOString(),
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
    } else
      await this.service.revise(
        saved.actor,
        caseId,
        assessmentId,
        parseBody(ReviseBody, payload),
        caps,
        baseVersion,
      );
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
    await this.service.send(saved.actor, caseId, assessmentId, supervisorId, caps);
    return saved.record();
  }

  /**
   * The device's id must be new: a create resent as another command is refused rather than run twice
   * (the primary key would refuse it too, as an error the device could only retry).
   */
  private assertNew(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const [taken] = await tx.db.select({ id: assessment.id }).from(assessment).where(eq(assessment.id, id));
      if (taken) throw new ValidationError('An assessment with this id already exists.', []);
    });
  }

  /** The saved assessment as the device records it: its version, status and result. */
  private async read(tx: Tx, id: string): Promise<FieldRecord> {
    const [row] = await tx.db
      .select({
        id: assessment.id,
        version: assessment.version,
        status: assessment.status,
        result: assessment.result,
      })
      .from(assessment)
      .where(eq(assessment.id, id));
    if (!row) throw new Error(`Assessment ${id} was not saved`);
    return { id: row.id, version: row.version, status: row.status, result: row.result };
  }
}
