import { ValidationError } from '@ccwis/contracts';
import {
  codeTables,
  type FormDefinition,
  type FormResponse,
  subjectIds,
  validateResponse,
} from '@ccwis/engine-forms';
import { jurisdictionOptions } from '../../../common/jurisdictions.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_SUBJECTS, type DocumentDirectory } from '../../documents/documents.api.js';
import type { OrgUnitReader } from '../../platform/platform.api.js';
import type { CatalogueEntry, DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { members } from './casework.store.js';

/** Increments 209–210: the record a service-case assessment's follow-up facts name. */
export const followUpRef = (assessmentId: string, template: string, recordId: string) => ({
  assessmentId,
  template,
  recordType: SERVICE_CASE_RECORD,
  recordId,
});

/**
 * The children a per-child assessment on a service case covers (increment 147: the safety child
 * grid, else the child named with it); a draft may name none yet. Each must be a child on the case.
 */
export async function assessmentChildren(
  tx: Tx,
  caseId: string,
  entry: CatalogueEntry,
  childPersonId: string | undefined,
  definition: FormDefinition,
  answers: FormResponse,
  draft: boolean,
): Promise<string[]> {
  if (!entry.perChild) return [];
  const children = (await members(tx, caseId))
    .filter((m) => m.roles.includes('child'))
    .map((m) => m.personId);
  const fromGrid = subjectIds(definition, answers);
  const ids = fromGrid.length ? fromGrid : childPersonId ? [childPersonId] : [];
  if (ids.some((id) => !children.includes(id)) || (!draft && ids.length === 0)) {
    const message = 'Choose the child this assessment is for.';
    throw new ValidationError(message, [{ field: 'childPersonId', code: 'REQUIRED', message }]);
  }
  return ids;
}

/**
 * The form engine's checks on a service-case assessment (moved here in increment 201); a draft may
 * leave required answers empty but not give wrong ones.
 */
export async function validatedForm(
  tx: Tx,
  deps: {
    defs: DefinitionReader;
    codes: CodeTableReader;
    documents: DocumentDirectory;
    orgUnits?: OrgUnitReader;
  },
  caseId: string,
  formKey: string,
  answers: FormResponse,
  draft: boolean,
) {
  const form = await deps.defs.form(tx, formKey);
  // Increment 147: the case's people, for fields that pick them (safety children and caregivers).
  const people = await members(tx, caseId);
  const options = new Map<string, string[]>([
    ['case.persons', people.map((m) => m.personId)],
    ['case.children', people.filter((m) => m.roles.includes('child')).map((m) => m.personId)],
    // Increment 154: the case's documents a placeholder form attaches.
    ['case.documents', await deps.documents.idsFor(tx, DOCUMENT_SUBJECTS.serviceCase, caseId)],
    // Increment 206: the agency's jurisdictions (the exit survey).
    ...Object.entries(await jurisdictionOptions(tx, deps.orgUnits, form.definition)),
  ]);
  // Increment 181: grid columns' code tables too (the risk member grid's Primary Caregiver).
  for (const table of codeTables(form.definition))
    if (!options.has(table)) options.set(table, await deps.codes.keys(tx, table));
  const problems = validateResponse(form.definition, answers, (t) => options.get(t) ?? []).filter(
    (p) => !draft || p.code !== 'REQUIRED',
  );
  if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
  return form;
}
