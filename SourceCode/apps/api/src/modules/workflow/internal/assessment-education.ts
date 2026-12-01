import {
  type FormDefinition,
  type FormResponse,
  formFields,
  gridRows,
  subjectIds,
} from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

/**
 * Increment 207: a form field answered from this code table is a best interest determination for
 * educational placement; its keys are the Education record's `best-interest-determination` keys
 * (remain, transfer). When such an assessment is approved, the outcome is recorded on the Education
 * record of each child the form is about (its subject column), through the person module's port.
 */
export const EDUCATION_OUTCOME_TABLE = 'bid-outcome';

/** The outcome as the person module records it (kept local: workflow does not import person). */
export interface EducationOutcome {
  readonly personId: string;
  readonly determination: string;
  readonly meetingOn: string | null;
  readonly decidedOn: string;
  readonly school: string | null;
  readonly note: string;
  readonly source: { readonly assessmentId: string; readonly template: string };
}
interface EducationWriter {
  recordBestInterest(tx: Tx, outcome: EducationOutcome): Promise<unknown>;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The outcomes an approved assessment's answers give (none when the form decides no placement). */
export function educationOutcomes(
  definition: FormDefinition,
  answers: FormResponse,
  source: EducationOutcome['source'],
  decidedOn: string,
): EducationOutcome[] {
  const fields = formFields(definition);
  const field = fields.find((f) => f.codeTable === EDUCATION_OUTCOME_TABLE);
  const determination = field ? str(answers[field.key]) : null;
  if (!field || !determination) return [];
  const meetingOn = str(answers['meetingOn']);
  // The school the determination names: the school of origin when the student remains.
  const named = determination === 'remain' ? str(answers['originSchool']) : null;
  const subjectGrids = fields.filter((f) => f.type === 'grid' && f.columns?.some((c) => c.subject));
  return subjectIds(definition, answers).map((personId) => {
    const row = subjectGrids
      .flatMap((g) => gridRows(answers[g.key]))
      .find((r) => Object.values(r).includes(personId));
    const school = named ?? str(row?.['currentSchool']);
    return {
      personId,
      determination,
      meetingOn,
      decidedOn,
      school,
      note: `Best interest determination approved${school ? `; school: ${school}` : ''}`,
      source,
    };
  });
}

/** Records each outcome of an approved assessment; returns how many were recorded. */
export async function recordEducationOutcomes(
  tx: Tx,
  writer: EducationWriter,
  input: { definition: FormDefinition; answers: FormResponse; assessmentId: string; template: string },
): Promise<number> {
  const decidedOn = tx.now.toISOString().slice(0, 10);
  const outcomes = educationOutcomes(
    input.definition,
    input.answers,
    { assessmentId: input.assessmentId, template: input.template },
    decidedOn,
  );
  for (const o of outcomes) await writer.recordBestInterest(tx, o);
  return outcomes.length;
}
