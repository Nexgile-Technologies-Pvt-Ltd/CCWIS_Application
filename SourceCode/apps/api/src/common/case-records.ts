import { ValidationError } from '@ccwis/contracts';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { z } from 'zod';
import type { Tx } from '../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../modules/config/config.api.js';
import type { FormResponses } from '../modules/forms/forms.api.js';
import type { DefinitionReader } from '../modules/workflow/workflow.api.js';

/**
 * Contact records filed against a case (increment 104; CJAMS Contacts sub-tabs Meeting, Resource
 * Consult Review and Visitation Log): each kind's form comes from `case-records.kinds`, the answers
 * are validated by the form engine (people from `case-persons` must be on the case) and stored as a
 * form response with the subject `<caseSubject>.record` and the case id. Shared by CPS and service
 * cases; each module checks access to its own case first.
 */
export interface CaseRecordDeps {
  readonly defs: DefinitionReader;
  readonly codes: CodeTableReader;
  readonly responses: FormResponses;
}

export const CaseRecordBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});

async function kindForm(tx: Tx, defs: DefinitionReader, kind: string) {
  const out = (await defs.decide(tx, 'case-records.kinds', { kind })).outputs[0];
  if (!out) throw new ValidationError(`No contact record kind ${kind} is configured.`);
  return { form: String(out['form']), label: String(out['label'] ?? kind) };
}

/** Files one record; returns its id. */
export async function addCaseRecord(
  tx: Tx,
  deps: CaseRecordDeps,
  input: {
    caseSubject: string;
    caseId: string;
    kind: string;
    personIds: readonly string[];
    answers: FormResponse;
  },
): Promise<string> {
  const { form } = await kindForm(tx, deps.defs, input.kind);
  const { definition, version } = await deps.defs.form(tx, form);
  const options = new Map<string, string[]>([['case-persons', [...input.personIds]]]);
  for (const f of definition.sections.flatMap((s) => s.fields))
    if (f.codeTable && !options.has(f.codeTable))
      options.set(f.codeTable, await deps.codes.keys(tx, f.codeTable));
  const problems = validateResponse(definition, input.answers, (t) => options.get(t) ?? []);
  if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
  return deps.responses.save(tx, {
    formKey: definition.key,
    formVersion: version,
    subjectType: `${input.caseSubject}.record`,
    subjectId: input.caseId,
    answers: input.answers,
  });
}

/** The case's records with their kind (from the form), oldest first. */
export async function caseRecordsOf(
  tx: Tx,
  deps: Pick<CaseRecordDeps, 'defs' | 'responses'>,
  caseSubject: string,
  caseId: string,
) {
  const kinds = new Map<string, string>();
  for (const kind of ['meeting', 'consult-review', 'visitation-log'])
    kinds.set((await kindForm(tx, deps.defs, kind)).form, kind);
  return (await deps.responses.list(tx, `${caseSubject}.record`, caseId)).map((r) => ({
    id: r.id,
    kind: kinds.get(r.formKey) ?? r.formKey,
    formKey: r.formKey,
    answers: r.answers,
    completedAt: r.completedAt,
    completedBy: r.completedBy,
  }));
}
