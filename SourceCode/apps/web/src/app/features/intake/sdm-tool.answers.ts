import { type FieldDefinition, type FormResponse, isVisible } from '@ccwis/engine-forms';

/** Increment 144: a person listed on the screening tool (section 1). */
export interface SdmPerson {
  readonly id: string;
  readonly name: string;
}

/** What an answer marks: a ticked item by key, a chosen option as `field=value`. */
function markOf(key: string, value: unknown): string | null {
  if (value === true) return key;
  return typeof value === 'string' && value ? `${key}=${value}` : null;
}

/** The greyed criteria the answers tick (sources from `cps-ir.sdm-derived`, sent by the server). */
export function derivedOn(answers: FormResponse, sources: Readonly<Record<string, string[]>>): Set<string> {
  const on = new Set<string>();
  const derived = new Set(Object.values(sources).flat());
  let frontier = Object.entries(answers)
    .filter(([k]) => !derived.has(k))
    .map(([k, v]) => markOf(k, v))
    .filter((m): m is string => m !== null);
  // Increment 173: a derived criterion can tick another (an Active SEN child ticks Substance
  // Exposed Newborn, which ticks the SEN response time), as on the server.
  while (frontier.length) {
    frontier = frontier.flatMap((m) => sources[m] ?? []).filter((c) => !on.has(c));
    for (const c of frontier) on.add(c);
  }
  return on;
}

/**
 * The override an answer saved before increment 144 belongs to (its reasons say which); new
 * answers start at "No overrides apply" (CJAMS default).
 */
export function inferredChoice(saved: FormResponse): string {
  const any = (prefix: string) =>
    Object.entries(saved).some(
      ([k, v]) => k.startsWith(prefix) && (v === true || (Array.isArray(v) && v.length > 0)),
    );
  if (any('so-')) return 'screen-out';
  return any('screen-in-override') || any('si-') ? 'screen-in' : 'none';
}

/**
 * The answers to send: only those that apply (repeated until stable, so a follow-up of a hidden
 * question goes too), without empty values or the derived criteria (the server derives them).
 */
export function applicableAnswers(
  fields: readonly FieldDefinition[],
  answers: FormResponse,
  derived: (key: string) => boolean,
): FormResponse {
  let current: FormResponse = Object.fromEntries(
    Object.entries(answers).filter(([k, v]) => v !== null && v !== false && !derived(k)),
  );
  for (;;) {
    const next = Object.fromEntries(
      Object.entries(current).filter(([k]) => fields.some((f) => f.key === k && isVisible(f, current))),
    );
    if (Object.keys(next).length === Object.keys(current).length) return next;
    current = next;
  }
}
