import type { ErrorDetail } from '@ccwis/contracts';
import type { person } from '@ccwis/db';
import { PROFILE_FOLLOW_UP_FIELDS } from '@ccwis/model';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

type PersonRow = typeof person.$inferSelect;
export type FollowUpField = (typeof PROFILE_FOLLOW_UP_FIELDS)[number];
export interface FollowUpRule {
  readonly parent: string;
  readonly parentValue: string;
  readonly required: boolean;
}
export type FollowUpInput = Partial<Record<FollowUpField, string | null | undefined>>;

const LABELS: Record<FollowUpField, string> = {
  icwaMembership: 'Current member or eligible for membership?',
  icwaTribeName: 'Name of the federally recognized tribe',
  icwaLegalNotice: 'Indicate whether legal notice was sent to the tribe',
  icwaNotifiedOn: 'Date of notification',
};
/** Coded follow-ups and their code tables (the rest are text or a date). */
export const FOLLOW_UP_CODES: Partial<Record<FollowUpField, string>> = {
  icwaMembership: 'yes-no-unknown',
  icwaLegalNotice: 'yes-no-unknown',
};

/** `person.profile-follow-ups` for every follow-up field (increment 179; CJAMS Person Module r43–r47). */
export async function followUpRules(
  tx: Tx,
  defs: DefinitionReader,
): Promise<Record<FollowUpField, FollowUpRule | null>> {
  const out = {} as Record<FollowUpField, FollowUpRule | null>;
  for (const field of PROFILE_FOLLOW_UP_FIELDS) {
    const hit = (await defs.decide(tx, 'person.profile-follow-ups', { field })).outputs[0];
    out[field] = hit
      ? {
          parent: String(hit['parent']),
          parentValue: String(hit['parentValue']),
          required: hit['required'] === true,
        }
      : null;
  }
  return out;
}

/**
 * The follow-up answers to save: a question whose parent does not have the answer it follows is
 * cleared (CJAMS hides it); a shown one keeps its stored value when the request leaves it out, and
 * is required when the rule says so. Parents are read from the values being saved.
 */
export function applyFollowUps(
  rules: Record<FollowUpField, FollowUpRule | null>,
  input: FollowUpInput,
  row: PersonRow,
  saved: Record<string, unknown>,
  today: string,
): { values: Record<FollowUpField, string | null>; problems: ErrorDetail[] } {
  const values = {} as Record<FollowUpField, string | null>;
  const problems: ErrorDetail[] = [];
  // In the table's order, so a follow-up of a follow-up sees its parent's saved value.
  for (const field of PROFILE_FOLLOW_UP_FIELDS) {
    const rule = rules[field];
    const sent = input[field];
    const stored = row[field] as string | null;
    const value = sent === undefined ? stored : typeof sent === 'string' ? sent.trim() || null : null;
    const parent = rule ? ((values as Record<string, unknown>)[rule.parent] ?? saved[rule.parent]) : null;
    const shown = !rule || parent === rule.parentValue;
    values[field] = shown ? value : null;
    if (shown && rule?.required && !value)
      problems.push({ field, code: 'REQUIRED', message: `${LABELS[field]} is required.` });
  }
  if (values.icwaNotifiedOn && values.icwaNotifiedOn > today)
    problems.push({
      field: 'icwaNotifiedOn',
      code: 'FUTURE',
      message: 'The date of notification is in the future.',
    });
  return { values, problems };
}
