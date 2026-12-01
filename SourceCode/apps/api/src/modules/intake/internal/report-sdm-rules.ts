import type { ErrorDetail } from '@ccwis/contracts';
import { type FieldDefinition, type FormResponse, isVisible } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Increment 144 (video fidelity, CJAMS screening tab): helpers for the screening tool's answers.
 * What derives from what is the decision table `cps-ir.sdm-derived`; what an item means for
 * screening is `cps-ir.sdm-item` (rules are data).
 */

/** Only answers to questions that apply, repeated until stable (a follow-up of a hidden question goes too). */
export function applicable(fields: readonly FieldDefinition[], answers: FormResponse): FormResponse {
  let current = answers;
  for (;;) {
    const next = Object.fromEntries(
      Object.entries(current).filter(([k]) => fields.some((f) => f.key === k && isVisible(f, current))),
    );
    if (Object.keys(next).length === Object.keys(current).length) return next;
    current = next;
  }
}

/**
 * The response store keeps one row per value, so a list with one value reads back as that value:
 * a multiselect answer is a list again (otherwise a single screen-in override reason or alleged
 * victim would not count, nor save again).
 */
export function asLists(fields: readonly FieldDefinition[], answers: FormResponse): FormResponse {
  const lists = new Set(fields.filter((f) => f.type === 'multiselect').map((f) => f.key));
  return Object.fromEntries(
    Object.entries(answers).map(([k, v]) => [k, lists.has(k) && typeof v === 'string' ? [v] : v]),
  );
}

/** What the answers mark:ticked items by key, chosen options as `field=value`. */
export function marks(answers: FormResponse): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(answers)) {
    if (v === true) out.push(k);
    else if (typeof v === 'string' && v) out.push(`${k}=${v}`);
  }
  return out;
}

/** The derived criteria by source (`cps-ir.sdm-derived` rows): the web ticks them live from this. */
export async function derivedSources(tx: Tx, defs: DefinitionReader): Promise<Record<string, string[]>> {
  const table = await defs.rule(tx, 'cps-ir.sdm-derived');
  const out: Record<string, string[]> = {};
  for (const r of table.rules) {
    const when = r.when[0];
    const criterion = r.then['criterion'];
    if (!when || !('eq' in when) || typeof criterion !== 'string') continue;
    (out[String(when.eq)] ??= []).push(criterion);
  }
  return out;
}

/**
 * The derived criteria are the server's: whatever the client sent for them is replaced by what the
 * answers derive (CJAMS shows them greyed; the worker does not tick them).
 */
export function withDerived(answers: FormResponse, sources: Record<string, string[]>): FormResponse {
  const derived = new Set(Object.values(sources).flat());
  const kept = Object.fromEntries(Object.entries(answers).filter(([k]) => !derived.has(k)));
  // Increment 173: a derived criterion can tick another (an Active SEN child ticks Substance
  // Exposed Newborn, which ticks the SEN response time), so derive until nothing new is ticked.
  const on = new Set<string>();
  let frontier = marks(kept);
  while (frontier.length) {
    frontier = frontier.flatMap((m) => sources[m] ?? []).filter((c) => !on.has(c));
    for (const c of frontier) on.add(c);
  }
  return { ...kept, ...Object.fromEntries([...on].map((c) => [c, true])) };
}

interface Participant {
  readonly id: string;
  readonly roles: readonly string[];
}

/**
 * Checks the form engine cannot express: the alleged victims and maltreators are people on the
 * report with that role, and the screen-in override applies only when no maltreatment type is
 * marked (CJAMS greys it out once an item is marked).
 */
export async function sdmProblems(
  tx: Tx,
  defs: DefinitionReader,
  answers: FormResponse,
  participants: readonly Participant[],
): Promise<ErrorDetail[]> {
  const problems: ErrorDetail[] = [];
  for (const [field, role, label] of [
    ['allegedVictims', 'alleged-victim', 'an alleged victim'],
    ['allegedMaltreators', 'alleged-maltreator', 'an alleged maltreator'],
  ] as const) {
    const ids = answers[field];
    if (!Array.isArray(ids)) continue;
    if (ids.some((id) => !participants.some((p) => p.id === id && p.roles.includes(role))))
      problems.push({
        field,
        code: 'INVALID',
        message: `Choose people recorded on this report as ${label}`,
      });
  }
  if (answers['overrideChoice'] === 'screen-in') {
    for (const item of marks(answers)) {
      const out = (await defs.decide(tx, 'cps-ir.sdm-item', { item })).outputs[0] ?? {};
      if (Number(out['rank'] ?? 0) > 0) {
        problems.push({
          field: 'overrideChoice',
          code: 'INVALID',
          message: 'The screen-in override applies only when no maltreatment type is marked',
        });
        break;
      }
    }
  }
  return problems;
}
