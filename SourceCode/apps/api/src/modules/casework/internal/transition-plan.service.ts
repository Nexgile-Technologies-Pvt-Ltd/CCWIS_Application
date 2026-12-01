import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { transitionPlan } from '@ccwis/db';
import { type FormDefinition, type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { assertVersion } from '../../../common/zod-body.js';
import { type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_DIRECTORY, type DocumentDirectory } from '../../documents/documents.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';
import { dayIn } from './ooh-fact-port.js';
import { addDays } from './ooh-requirements.js';
import { activeRemovals } from './removal.store.js';
import { INSURANCE_GRID, OFFICIAL_DOCUMENTS_GRID } from '@ccwis/model';
import { TRANSITION_PLAN_FORM, TransitionPlanSnapshots } from './transition-plan-snapshot.js';
import { cleanSection, fixedRows, userSection } from './transition-plan-sources.js';
import {
  auditPlan,
  documentsOf,
  EDITABLE,
  fieldError,
  IN_PROGRESS,
  loadPlan,
  needsSignedDocument,
  PLAN_TIME_FRAME_TABLE,
  planVersions,
  rowsOf,
  sectionsOf,
  TRANSITION_PLAN_ELIGIBILITY,
  TRANSITION_PLAN_WORKFLOW,
  type TransitionPlanActor,
  type TransitionPlanDocument,
  type TransitionPlanRow,
  updatePlan,
  YOUTH_SIGNED_MESSAGE,
} from './transition-plan.store.js';

export interface TimeFrame {
  readonly frame: string;
  readonly label: string;
  readonly order: number;
  readonly fromDay: number;
  readonly toDay: number | null;
}

export interface CreateInput {
  readonly youthPersonId: string;
  readonly rangeType: 'period' | 'date';
  readonly timeFrame?: string | undefined;
  readonly startOn?: string | undefined;
  readonly endOn?: string | undefined;
}

/**
 * Increment 240 (OOH-47, OOH-48, OOH-49; B14): the youth transition plan of a youth aged 14 or
 * over. "+Youth Transition Plan" creates a Draft for a Period Range or a Date Range; each page of
 * the left domain menu has its own Save (its own required answers, its own message); the YTP
 * MEETING page keeps the uploaded documents; Copy Version makes a new Draft with the user input of
 * the source and the automatic fields read again. Sending and the supervisor's decision are in
 * TransitionPlanApprovals.
 */
@Injectable()
export class TransitionPlanService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly snapshots: TransitionPlanSnapshots,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
  ) {}

  /** The time frames of `casework.plan-time-frame` for the youth transition plan, in order. */
  async timeFrames(tx: Tx): Promise<TimeFrame[]> {
    const decided = await this.defs.decide(tx, PLAN_TIME_FRAME_TABLE, { plan: 'transition-plan' });
    return decided.outputs
      .map((o) => ({
        frame: String(o['frame']),
        label: String(o['label']),
        order: Number(o['order'] ?? 0),
        fromDay: Number(o['fromDay'] ?? 0),
        toDay: typeof o['toDay'] === 'number' ? o['toDay'] : null,
      }))
      .sort((a, b) => a.order - b.order);
  }

  /** B14 "all youth 14 and over" (`casework.transition-plan-eligibility`). */
  async minAge(tx: Tx): Promise<number> {
    const decided = await this.defs.decide(tx, TRANSITION_PLAN_ELIGIBILITY, { plan: 'transition-plan' });
    return Number(decided.outputs[0]?.['minAge'] ?? 14);
  }

  /** The youth's age today, or null without a date of birth. */
  async ageOf(tx: Tx, youthPersonId: string): Promise<number | null> {
    const [youth] = await this.persons.summaries(tx, [youthPersonId]);
    return youth?.birthDate ? ageOn(youth.birthDate, await this.calendar.today(tx)) : null;
  }

  /** The youth's latest current removal day, or null. */
  async removalOn(tx: Tx, caseId: string, youthPersonId: string): Promise<string | null> {
    const removedAt = (await activeRemovals(tx, caseId))
      .filter((r) => r.childPersonId === youthPersonId)
      .map((r) => r.removedAt)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    return removedAt ? dayIn(removedAt, await this.calendar.timeZone(tx)) : null;
  }

  /** What the YTP Timeframe field shows: the range's label and its dates. */
  async rangeText(tx: Tx, p: Pick<TransitionPlanRow, 'rangeType' | 'timeFrame' | 'periodFrom' | 'periodTo'>) {
    const label =
      p.rangeType === 'period'
        ? ((await this.timeFrames(tx)).find((f) => f.frame === p.timeFrame)?.label ?? p.timeFrame ?? '')
        : ((await this.codes.labelOf(tx, 'ytp-range-type', 'date')) ?? 'Date Range');
    return `${label}: ${p.periodFrom} – ${p.periodTo ?? 'open'}`;
  }

  /** "+Youth Transition Plan" with the Version Generation Filters: a Draft. */
  create(who: TransitionPlanActor, caseId: string, input: CreateInput) {
    const { actor, caps } = who;
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      const people = await members(tx, caseId);
      if (!people.some((p) => p.personId === input.youthPersonId && p.roles.includes('child')))
        throw fieldError('youthPersonId', 'NOT_A_CHILD', 'Choose a youth who is a child of this case.');
      const minAge = await this.minAge(tx);
      const age = await this.ageOf(tx, input.youthPersonId);
      if (age === null || age < minAge)
        throw fieldError(
          'youthPersonId',
          'UNDER_AGE',
          `A youth transition plan is for youth ${minAge} and over (record the date of birth first).`,
        );
      const versions = await planVersions(tx, caseId, input.youthPersonId);
      if (versions.some((v) => IN_PROGRESS.includes(v.status)))
        throw new InvalidTransitionError(
          'Finish the youth transition plan version in progress for this youth first.',
        );
      const range = await this.range(tx, caseId, input);
      const { definition, version } = await this.defs.currentWorkflow(tx, TRANSITION_PLAN_WORKFLOW);
      const values = {
        agencyId: actor.agencyId,
        caseId,
        youthPersonId: input.youthPersonId,
        versionNo: (versions[0]?.versionNo ?? 0) + 1,
        ...range,
        status: definition.initial,
        workflowVersion: version,
      };
      const snapshot = await this.snapshot(tx, who, values);
      const [created] = await tx.db
        .insert(transitionPlan)
        .values({ ...values, snapshot, snapshotAt: tx.now, createdBy: actor.userId, updatedBy: actor.userId })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await auditPlan(tx, caseId, 'casework.transition-plan-created', {
        transitionPlanId: created.id,
        youthPersonId: input.youthPersonId,
        rangeType: input.rangeType,
        timeFrame: range.timeFrame,
      });
      return created;
    });
  }

  /** One page's Save: its user input (its own required answers), and the automatic fields again. */
  saveSection(
    who: TransitionPlanActor,
    planId: string,
    section: string,
    answers: FormResponse,
    expected?: number,
  ) {
    return this.work(who, planId, async (tx, plan) => {
      assertVersion(plan.version, expected, 'youth transition plan');
      const { definition, version } = await this.defs.form(tx, TRANSITION_PLAN_FORM);
      const page = await this.userPage(tx, definition, section);
      let clean = cleanSection(page.fields, answers);
      clean = await this.withFixedRows(tx, section, clean);
      const one: FormDefinition = { ...definition, sections: [page] };
      const options = await this.options(tx, one);
      const problems = validateResponse(one, clean, (t) => options.get(t) ?? []);
      if (section === 'meeting' && needsSignedDocument(plan, clean))
        problems.push({ field: 'documents', code: 'REQUIRED', message: YOUTH_SIGNED_MESSAGE });
      if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
      const snapshot = await this.snapshot(tx, who, plan);
      const saved = await updatePlan(tx, plan, {
        sections: { ...sectionsOf(plan), [section]: clean },
        formVersion: version,
        snapshot,
        snapshotAt: tx.now,
      });
      await auditPlan(tx, plan.caseId, 'casework.transition-plan-section-saved', {
        transitionPlanId: plan.id,
        section,
      });
      return saved;
    });
  }

  /** The YTP MEETING upload grid: a case document the worker uploaded, with its title and subcategory. */
  attachDocument(
    who: TransitionPlanActor,
    planId: string,
    input: { documentId: string; title: string; subcategory: string },
  ) {
    return this.work(who, planId, async (tx, plan) => {
      const facts = await this.documents.facts(tx, input.documentId);
      if (facts.subjectType !== SERVICE_CASE_RECORD || facts.subjectId !== plan.caseId)
        throw new ForbiddenError('The document is not filed on this case.');
      if (!(await this.codes.keys(tx, 'ytp-document-subcategory')).includes(input.subcategory))
        throw fieldError('subcategory', 'INVALID', 'Choose a subcategory from the list.');
      const rest = documentsOf(plan).filter((d) => d.documentId !== input.documentId);
      const doc: TransitionPlanDocument = {
        documentId: input.documentId,
        name: facts.title,
        title: input.title,
        date: await this.calendar.today(tx),
        category: facts.categoryKey ?? '',
        subcategory: input.subcategory,
      };
      const saved = await updatePlan(tx, plan, { documents: [...rest, doc] });
      await auditPlan(tx, plan.caseId, 'casework.transition-plan-document-attached', {
        transitionPlanId: plan.id,
        documentId: input.documentId,
        subcategory: input.subcategory,
      });
      return saved;
    });
  }

  /** The upload grid's ACTION: the document is no longer part of the plan (it stays on the case). */
  detachDocument(who: TransitionPlanActor, planId: string, documentId: string) {
    return this.work(who, planId, async (tx, plan) => {
      const saved = await updatePlan(tx, plan, {
        documents: documentsOf(plan).filter((d) => d.documentId !== documentId),
      });
      await auditPlan(tx, plan.caseId, 'casework.transition-plan-document-detached', {
        transitionPlanId: plan.id,
        documentId,
      });
      return saved;
    });
  }

  /**
   * Copy Version (after the B14 confirmation): a new Draft with the user input of the source version
   * (its pages and uploaded documents) and every automatic field read again from the record.
   */
  copy(who: TransitionPlanActor, planId: string) {
    return this.uow.run(who.actor, async (tx) => {
      const source = await loadPlan(tx, planId);
      const row = await loadCase(tx, source.caseId);
      assertFamilyWorker(row, who.actor.userId, who.caps);
      if (row.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      const versions = await planVersions(tx, source.caseId, source.youthPersonId);
      if (versions.some((v) => IN_PROGRESS.includes(v.status)))
        throw new InvalidTransitionError(
          'Finish the youth transition plan version in progress for this youth first.',
        );
      const { definition, version } = await this.defs.currentWorkflow(tx, TRANSITION_PLAN_WORKFLOW);
      const values = {
        agencyId: who.actor.agencyId,
        caseId: source.caseId,
        youthPersonId: source.youthPersonId,
        versionNo: (versions[0]?.versionNo ?? 0) + 1,
        rangeType: source.rangeType,
        timeFrame: source.timeFrame,
        periodFrom: source.periodFrom,
        periodTo: source.periodTo,
        status: definition.initial,
        workflowVersion: version,
      };
      const snapshot = await this.snapshot(tx, who, values);
      const [created] = await tx.db
        .insert(transitionPlan)
        .values({
          ...values,
          sections: sectionsOf(source),
          formVersion: source.formVersion,
          documents: documentsOf(source),
          copiedFromId: source.id,
          snapshot,
          snapshotAt: tx.now,
          createdBy: who.actor.userId,
          updatedBy: who.actor.userId,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await auditPlan(tx, source.caseId, 'casework.transition-plan-copied', {
        transitionPlanId: created.id,
        copiedFromId: source.id,
      });
      return created;
    });
  }

  /** A page's starting answers: what was saved, with the fixed grids' rows in place. */
  async initial(tx: Tx, plan: TransitionPlanRow, section: string): Promise<FormResponse> {
    return this.withFixedRows(tx, section, sectionsOf(plan)[section] ?? {});
  }

  async snapshot(
    tx: Tx,
    who: TransitionPlanActor,
    p: Pick<
      TransitionPlanRow,
      'caseId' | 'youthPersonId' | 'rangeType' | 'timeFrame' | 'periodFrom' | 'periodTo'
    >,
  ) {
    return this.snapshots.take(
      tx,
      {
        caseId: p.caseId,
        youthPersonId: p.youthPersonId,
        today: await this.calendar.today(tx),
        timeFrame: await this.rangeText(tx, p),
      },
      who.permissions,
    );
  }

  /** Period Range: a time frame counted from the youth's removal; Date Range: the two dates. */
  private async range(tx: Tx, caseId: string, input: CreateInput) {
    if (input.rangeType === 'date') {
      if (!input.startOn) throw fieldError('startOn', 'REQUIRED', 'Start Date is required');
      if (input.endOn && input.endOn < input.startOn)
        throw fieldError('endOn', 'INVALID', 'End Date must be on or after the Start Date');
      return { rangeType: 'date', timeFrame: null, periodFrom: input.startOn, periodTo: input.endOn ?? null };
    }
    const frame = (await this.timeFrames(tx)).find((f) => f.frame === input.timeFrame);
    if (!frame) throw fieldError('timeFrame', 'UNKNOWN_TIME_FRAME', 'Choose a period from the list.');
    const removalOn = await this.removalOn(tx, caseId, input.youthPersonId);
    if (!removalOn)
      throw fieldError(
        'rangeType',
        'NO_REMOVAL',
        'A Period Range counts from the removal; this youth has none. Choose a Date Range.',
      );
    return {
      rangeType: 'period',
      timeFrame: frame.frame,
      periodFrom: addDays(removalOn, frame.fromDay),
      periodTo: frame.toDay === null ? null : addDays(removalOn, frame.toDay),
    };
  }

  /** The section's user fields (the automatic ones are filled by the system, never typed). */
  private async userPage(tx: Tx, form: FormDefinition, section: string) {
    const automatic = new Set(((await this.snapshots.rows(tx))[section] ?? []).map((r) => r.field));
    const page = userSection(form, section, automatic);
    if (!page) throw fieldError('section', 'UNKNOWN_SECTION', 'There is no such page in the plan.');
    return page;
  }

  /** The fixed-row grids keep one row per code value (official documents, insurance kinds). */
  private async withFixedRows(tx: Tx, section: string, answers: FormResponse): Promise<FormResponse> {
    const fixed: Record<string, { grid: string; column: string; table: string }> = {
      documentation: { grid: OFFICIAL_DOCUMENTS_GRID, column: 'document', table: 'ytp-official-document' },
      'self-care': { grid: INSURANCE_GRID, column: 'kind', table: 'ytp-insurance-kind' },
    };
    const f = fixed[section];
    if (!f) return answers;
    const labels = (await this.codes.values(tx, f.table)).map((v) => v.label);
    return { ...answers, [f.grid]: fixedRows(f.column, labels, rowsOf(answers, f.grid)) };
  }

  private async options(tx: Tx, form: FormDefinition) {
    const options = new Map<string, string[]>();
    for (const f of form.sections.flatMap((s) => s.fields.flatMap((x) => [x, ...(x.columns ?? [])])))
      if (f.codeTable && !options.has(f.codeTable))
        options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
    return options;
  }

  private work<T>(
    who: TransitionPlanActor,
    planId: string,
    fn: (tx: Tx, plan: TransitionPlanRow) => Promise<T>,
  ) {
    return this.uow.run(who.actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      assertFamilyWorker(await loadCase(tx, plan.caseId), who.actor.userId, who.caps);
      if (!EDITABLE.includes(plan.status))
        throw new InvalidTransitionError(`A youth transition plan that is ${plan.status} cannot be changed.`);
      return fn(tx, plan);
    });
  }
}
