import type { SectionMarks } from '@ccwis/design/menu';
import type { PersonProfile, ProfileRules } from '../../core/api/person-types';
import { ageGroupOf, SAFETY_QUESTIONS } from './profile-draft';

/** The profile questions `person.profile-rules` can make required (the form's own list). */
const RULED_FIELDS = [
  'sex',
  'races',
  'ethnicity',
  'birthDate',
  'priorAdoption',
  'priorGuardianship',
  'icwaInquiry',
  'icwaUnderDefinition',
  'maritalStatus',
] as const;

/**
 * CW-ASMT-002 (client): the required profile questions still unanswered, by the same rules the
 * profile form and the server use (`person.profile-rules` for the age the date of birth gives, in
 * update mode): the name, the ruled questions, the ICWA follow-ups and the worker-safety answers.
 */
export function profileMissing(p: PersonProfile, rules: ProfileRules, today: Date): string[] {
  const values = p as unknown as Record<string, unknown>;
  const group = ageGroupOf(p.birthDate ?? '', rules, today);
  const rule = (field: string) => rules.rules.update[group][field];
  const blank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  const missing: string[] = [];
  if (blank(p.givenName)) missing.push('givenName');
  if (blank(p.familyName)) missing.push('familyName');
  for (const field of RULED_FIELDS) if (rule(field)?.required && blank(values[field])) missing.push(field);
  for (const [field, f] of Object.entries(rules.followUps ?? {}))
    if (f?.required && values[f.parent] === f.parentValue && blank(values[field])) missing.push(field);
  if (rule('workerSafety')?.required) {
    const answers = p.sections['safety'];
    // Not shown to this viewer: nothing to judge by, so it does not count against the profile.
    if (answers && !answers.restricted)
      for (const [q] of SAFETY_QUESTIONS)
        if (!answers.items.some((i) => i['question'] === q && !i['toOn'] && !blank(i['answer'])))
          missing.push(`workerSafety.${q}`);
  }
  return missing;
}

/** The Profile menu item's mark: a tick once the required questions are answered (saved). */
export function profileMarks(
  p: PersonProfile,
  rules: ProfileRules | null | undefined,
  today = new Date(Date.now()),
): SectionMarks | undefined {
  if (!rules) return undefined;
  return profileMissing(p, rules, today).length ? { missing: true } : { done: true, required: true };
}
