import { ValidationError } from '@ccwis/contracts';
import type { FormDefinition } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Q13-3 (increment 78): with `ive.settings` approve-incomplete `no`, an incomplete determination is
 * neither sent to nor approved by the IV-E supervisor.
 */
export async function assertNotIncomplete(
  defs: DefinitionReader,
  tx: Tx,
  outcome: string | null,
): Promise<void> {
  if (outcome !== 'incomplete') return;
  const r = await defs.decide(tx, 'ive.settings', { setting: 'approve-incomplete' });
  if (String(r.outputs[0]?.['value'] ?? 'yes') !== 'no') return;
  const message = 'The agency does not approve incomplete determinations.';
  throw new ValidationError(
    'The determination is incomplete. Gather the missing facts and determine again.',
    [{ field: 'outcome', code: 'INCOMPLETE', message }],
  );
}

/**
 * Increment 170: the allowed options of a worksheet's choice fields and grid columns — code tables,
 * and the case's people (`ive.household`: the household members; `ive.parents`: the child's
 * biological or adoptive parents among them, or every member when none is recorded as a parent).
 */
export async function formOptions(
  form: FormDefinition,
  keys: (table: string) => Promise<readonly string[]>,
  household: readonly { personId: string; isParent: boolean }[],
): Promise<Map<string, readonly string[]>> {
  const options = new Map<string, readonly string[]>();
  const parents = household.filter((h) => h.isParent);
  options.set(
    'ive.household',
    household.map((h) => h.personId),
  );
  options.set(
    'ive.parents',
    (parents.length ? parents : household).map((h) => h.personId),
  );
  const fields = form.sections.flatMap((s) => s.fields).flatMap((f) => [f, ...(f.columns ?? [])]);
  for (const f of fields)
    if (f.codeTable && !options.has(f.codeTable)) options.set(f.codeTable, await keys(f.codeTable));
  return options;
}

/** A signature drawn on the pad and its date (FD 11 img17, img15; increment 170). */
export interface Signed {
  readonly signature?: string | undefined;
  readonly signedOn?: string | undefined;
}

/** Increment 170: `ive.settings` signatures `required` (CJAMS) or `optional`. */
export async function signaturesRequired(defs: DefinitionReader, tx: Tx): Promise<boolean> {
  const r = await defs.decide(tx, 'ive.settings', { setting: 'signatures' });
  return String(r.outputs[0]?.['value'] ?? 'required') === 'required';
}

/** Increment 170: the signature and its date are required (FD 11 "signature pad*, Date*"). */
export async function assertSigned(defs: DefinitionReader, tx: Tx, s: Signed, who: string): Promise<void> {
  const problems = await signatureProblems(defs, tx, s, who);
  if (problems.length) throw new ValidationError('Please Enter All Required Fields', problems);
}

/** The missing signature and date, as field problems (none when signatures are optional). */
export async function signatureProblems(defs: DefinitionReader, tx: Tx, s: Signed, who: string) {
  const problems: { field: string; code: string; message: string }[] = [];
  if (!(await signaturesRequired(defs, tx))) return problems;
  if (!s.signature)
    problems.push({ field: 'signature', code: 'REQUIRED', message: `${who} signature is required` });
  if (!s.signedOn) problems.push({ field: 'signedOn', code: 'REQUIRED', message: 'Date is required' });
  return problems;
}

/** What the specialist must do before sending the determination (moved here in increment 160). */
export function determinationChecks(row: { outcome: string | null; narrative: string | null }) {
  const determined = Boolean(row.outcome);
  const narrative = (row.narrative ?? '').trim().length >= 10;
  return [
    {
      key: 'determined',
      label: 'Eligibility determined from current facts',
      met: determined,
      detail: determined ? String(row.outcome) : 'Run the determination',
    },
    {
      key: 'narrative-recorded',
      label: 'Narrative for the IV-E supervisor',
      met: narrative,
      detail: narrative ? 'Recorded' : 'Write the narrative',
    },
  ];
}
