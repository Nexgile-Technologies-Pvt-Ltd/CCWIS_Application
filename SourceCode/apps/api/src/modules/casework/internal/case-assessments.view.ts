import { caseAssessment } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { addBusinessDaysOn } from '../../../common/business-days.js';
import { historyOf } from '../../../infrastructure/history.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import { agencyHolidays, type CodeTableReader } from '../../config/config.api.js';
import type { ProgramAssignments } from '../../person/person.api.js';
import {
  ASSESSMENT_DONE,
  assessmentHistory,
  type CatalogueEntry,
  catalogueEntry,
  catalogueFor,
  caseFollowUps,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { members, type ServiceCaseRow } from './casework.store.js';

export const ASSESSMENT_TEMPLATES = 'inhome-assessment-type';

type CaseRow = Pick<ServiceCaseRow, 'id' | 'caseType' | 'serviceStartOn' | 'programArea'>;

/** What the service-case assessment views and commands read (the service's own dependencies). */
export interface AssessmentReaders {
  readonly defs: DefinitionReader;
  readonly codes: CodeTableReader;
  readonly users: UserDirectory;
  readonly programs: ProgramAssignments;
}

/**
 * Increment 201 (A-3): the program areas of a service case — its own program and those its people
 * are served under today.
 */
export async function caseAreas(tx: Tx, programs: ProgramAssignments, row: CaseRow): Promise<string[]> {
  const open = (await programs.areasOn?.(tx, SERVICE_CASE_RECORD, row.id)) ?? [];
  return [...new Set([row.programArea, ...open])];
}

/**
 * Increment 124: when a template is due on this case, counted from the case start (the family
 * worker's assignment): casework.assessment-due in working days, else the catalogue's calendar days
 * (increment 201: for the case's program areas, assessment.timeframes).
 */
export async function dueOnFor(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  row: Pick<ServiceCaseRow, 'caseType' | 'serviceStartOn'>,
  entry: Pick<CatalogueEntry, 'template' | 'dueDays'>,
): Promise<string | null> {
  if (!row.serviceStartOn) return null;
  const rule = (
    await defs.decide(tx, 'casework.assessment-due', { caseType: row.caseType, template: entry.template })
  ).outputs[0];
  // Increment 154: a template that is never due on this case type.
  if (rule?.['noDue'] === true) return null;
  const working = Number(rule?.['workingDays'] ?? 0);
  if (working > 0) return addBusinessDaysOn(row.serviceStartOn, working, await agencyHolidays(tx, codes));
  if (!entry.dueDays) return null;
  const at = new Date(`${row.serviceStartOn}T12:00:00Z`);
  return new Date(at.getTime() + entry.dueDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The case's assessments (not deleted), newest first; the catalogue it lists (increment 201: each
 * template with whether it is offered, its count and last status; legacy ones only with instances);
 * and what is still due (per child where the template is; a recurring reassessment too).
 */
export async function caseAssessmentsOf(
  tx: Tx,
  readers: AssessmentReaders,
  row: CaseRow,
  answersOf?: (formResponseId: string) => Promise<{ formKey: string; answers: FormResponse }>,
) {
  const { defs, codes } = readers;
  const rows = await tx.db
    .select()
    .from(caseAssessment)
    .where(and(eq(caseAssessment.caseId, row.id), isNull(caseAssessment.deletedAt)))
    .orderBy(desc(caseAssessment.createdAt));
  const children = (await members(tx, row.id)).filter((m) => m.roles.includes('child'));
  const areas = await caseAreas(tx, readers.programs, row);
  const catalogue = await catalogueFor(
    tx,
    {
      decide: (t, k, f) => defs.decide(t, k, f),
      entry: (t, k) => catalogueEntry(t, defs, k).catch(() => null),
    },
    await codes.keys(tx, ASSESSMENT_TEMPLATES),
    areas,
    rows,
  );
  const due: { template: string; childPersonId: string | null; dueOn: string; reassessment?: boolean }[] = [];
  for (const entry of catalogue.filter((e) => e.offered)) {
    if (entry.reassessOn)
      due.push({
        template: entry.template,
        childPersonId: null,
        dueOn: entry.reassessOn,
        reassessment: true,
      });
    const dueOn = await dueOnFor(tx, defs, codes, row, entry);
    if (!dueOn) continue;
    const done = (child: string | null) =>
      rows.some(
        (r) =>
          r.template === entry.template &&
          ASSESSMENT_DONE.includes(r.status) &&
          (!child || r.childPersonId === child || r.childPersonIds.includes(child)),
      );
    for (const child of entry.perChild ? children.map((c) => c.personId) : [null])
      if (!done(child) && !entry.reassessOn)
        due.push({ template: entry.template, childPersonId: child, dueOn });
  }
  const history = await historyOf(tx, [row.id]);
  const names = await readers.users.names(tx, [
    ...rows.flatMap((r) => [r.createdBy, r.updatedBy, r.decidedBy ?? '', r.routedTo ?? '']),
    ...history.map((h) => h.actorId),
  ]);
  return {
    templates: catalogue.map((e) => ({
      template: e.template,
      form: e.form,
      perChild: e.perChild,
      legacy: e.legacy,
      dueDays: e.dueDays,
      noApproval: e.noApproval,
      reviewedDate: e.reviewedDate,
      group: e.group,
      programAreas: e.programAreas,
      offered: e.offered,
      reassessEveryMonths: e.reassessEveryMonths,
      count: e.count,
      lastStatus: e.lastStatus,
      documents: e.documents,
    })),
    due,
    /** Increment 201: the case's program areas the catalogue was offered for. */
    programAreas: areas,
    /** Increment 205: the follow-up due items on the case (the form rail's linked follow-ups). */
    followUps: await caseFollowUps(tx, defs, row.id),
    items: await Promise.all(
      rows.map(async (r) => {
        const response = answersOf ? await answersOf(r.formResponseId).catch(() => null) : null;
        return {
          id: r.id,
          template: r.template,
          childPersonId: r.childPersonId,
          /** Increment 147: every child a safety assessment covers. */
          childPersonIds: r.childPersonIds,
          result: r.result,
          status: r.status,
          dueOn: r.dueOn,
          // Before increment 124 an assessment was submitted when it was created.
          submittedAt: r.status === 'draft' ? null : (r.submittedAt ?? r.createdAt).toISOString(),
          version: r.version, // Increment 132: sent back as If-Match.
          decisionNote: r.decisionNote,
          // Increment 201: the form the answers were given on (a legacy instance keeps its own).
          formKey: response?.formKey ?? catalogue.find((t) => t.template === r.template)?.form ?? null,
          answers: response?.answers ?? null,
          // Increment 201 (A-8, A-10): the record as on the CPS case.
          createdAt: r.createdAt.toISOString(),
          createdBy: r.createdBy,
          createdByName: names[r.createdBy] ?? null,
          updatedAt: r.updatedAt.toISOString(),
          updatedByName: names[r.updatedBy] ?? null,
          routedTo: r.routedTo,
          routedToName: r.routedTo ? (names[r.routedTo] ?? null) : null,
          decidedAt: r.decidedAt?.toISOString() ?? null,
          decidedByName: r.decidedBy ? (names[r.decidedBy] ?? null) : null,
          supervisorSignature: r.supervisorSignature,
          reviewedOn: r.reviewedOn,
          copiedFrom: r.copiedFrom,
          documentIds: r.documentIds,
          history: assessmentHistory(history, 'casework.assessment-', r.id, names),
        };
      }),
    ),
  };
}
