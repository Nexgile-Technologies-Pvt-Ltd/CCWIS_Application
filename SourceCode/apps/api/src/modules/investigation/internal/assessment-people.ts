import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { assessment } from '@ccwis/db';
import { and, arrayOverlaps, eq, isNull } from 'drizzle-orm';
import {
  codeTables,
  type FormDefinition,
  type FormResponse,
  subjectIds,
  validateResponse,
} from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_SUBJECTS, type DocumentDirectory } from '../../documents/documents.api.js';
import { ageOn, type PersonDirectory } from '../../person/person.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import { participants } from './investigation.store.js';

/**
 * Increment 147 (CJAMS SAFE-C child grid, caregivers picked from the case): the people an assessment
 * form may name — everyone on the case (`case.persons`) and the children a safety assessment can be
 * for (`case.children`: alleged victims, children, and household members under 18 today).
 * Increment 154: and the case's documents a placeholder form attaches (`case.documents`).
 */
export async function assessmentPeople(
  tx: Tx,
  persons: PersonDirectory,
  calendar: TenantCalendar,
  investigationId: string,
  documents: DocumentDirectory,
): Promise<Record<string, string[]>> {
  const people = await participants(tx, investigationId);
  const today = await calendar.today(tx);
  const members = people.filter((p) => p.roles.includes('household-member')).map((p) => p.personId);
  const minors = new Set(
    (await persons.summaries(tx, members))
      .filter((p) => p.birthDate !== null && ageOn(p.birthDate, today) < 18)
      .map((p) => p.id),
  );
  return {
    'case.documents': await documents.idsFor(tx, DOCUMENT_SUBJECTS.investigation, investigationId),
    'case.persons': [...new Set(people.map((p) => p.personId))],
    'case.children': [
      ...new Set(
        people
          .filter(
            (p) => p.roles.includes('alleged-victim') || p.roles.includes('child') || minors.has(p.personId),
          )
          .map((p) => p.personId),
      ),
    ],
  };
}

/**
 * Validates answers with the same form engine the browser runs, against live code tables and the
 * case's people; a draft may leave required answers empty but not give wrong ones.
 */
export async function validateAssessment(
  tx: Tx,
  codes: CodeTableReader,
  form: { definition: FormDefinition; version: number },
  answers: FormResponse,
  people: Record<string, string[]>,
  draft: boolean,
) {
  const options = new Map<string, string[]>(Object.entries(people));
  // Increment 181: grid columns' code tables too (MFIRA member grid Primary Caregiver, B:157).
  for (const table of codeTables(form.definition))
    if (!options.has(table)) options.set(table, await codes.keys(tx, table));
  const problems = validateResponse(form.definition, answers, (t) => options.get(t) ?? []).filter(
    (p) => !draft || p.code !== 'REQUIRED',
  );
  if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
  return form;
}

/**
 * The children a per-child assessment covers: the form's child grid (SAFE-C) or, for a form without
 * one, the child named with it. A draft may name none yet; a submitted one needs at least one.
 */
export function coveredChildren(
  perChild: boolean,
  definition: FormDefinition,
  answers: FormResponse,
  childPersonId: string | undefined,
  children: readonly string[],
  draft: boolean,
): string[] {
  if (!perChild) return [];
  const fromGrid = subjectIds(definition, answers);
  const ids = fromGrid.length ? fromGrid : childPersonId ? [childPersonId] : [];
  if (ids.some((id) => !children.includes(id)) || (!draft && ids.length === 0)) {
    const message = 'Choose the child this assessment is for.';
    throw new ValidationError(message, [{ field: 'childPersonId', code: 'REQUIRED', message }]);
  }
  return ids;
}

/** Increment 127: one submission at a time per instrument and child (no double approvals). */
export async function assertNoneWaiting(tx: Tx, caseId: string, type: string, children: readonly string[]) {
  const [pending] = await tx.db
    .select({ id: assessment.id })
    .from(assessment)
    .where(
      and(
        eq(assessment.investigationId, caseId),
        eq(assessment.type, type),
        eq(assessment.status, 'submitted'),
        isNull(assessment.deletedAt),
        ...(children.length ? [arrayOverlaps(assessment.childPersonIds, [...children])] : []),
      ),
    )
    .limit(1);
  if (pending)
    throw new InvalidTransitionError(
      'This assessment is already waiting for your supervisor. Wait for the decision before submitting it again.',
    );
}

/** Increment 147: an assessment of this case that is not deleted. */
export async function loadAssessment(tx: Tx, caseId: string, id: string) {
  const [row] = await tx.db
    .select()
    .from(assessment)
    .where(and(eq(assessment.id, id), isNull(assessment.deletedAt)));
  if (!row || row.investigationId !== caseId) throw new NotFoundError('Assessment not found');
  return row;
}

/** Increment 147 (moved here in increment 154): the inputs of the CPS assessment routes. */
export interface CpsAssessmentInput {
  readonly type: string;
  readonly childPersonId?: string | undefined;
  readonly answers: FormResponse;
  /** Increment 147: keep as a draft (CJAMS SAVE AS DRAFT) instead of sending it. */
  readonly draft?: boolean | undefined;
  /** Increment 147: the supervisor to send it to (CJAMS "Route to supervisor"). */
  readonly supervisorId?: string | undefined;
  /** Increment 201 (A-18): case documents attached from the form's documents checklist. */
  readonly documentIds?: readonly string[] | undefined;
  /** C16: the id the CCWIS Field mobile app made offline (field-assessments.ts); never from the web. */
  readonly id?: string | undefined;
}
