import { PROFILE_RULE_FIELDS } from '@ccwis/model';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { followUpRules } from './profile-follow-ups.js';
import { senSettings } from './person-sen.js';

export type AgeGroup = 'infant' | 'child' | 'adult' | 'unknown';
export type ProfileMode = 'add' | 'update';
export type RuleField = (typeof PROFILE_RULE_FIELDS)[number];
export interface FieldRule {
  readonly required: boolean;
  readonly enabled: boolean;
  readonly shown: boolean;
}
export interface AgeThresholds {
  readonly infantUnderMonths: number;
  readonly adultFromYears: number;
}

const AGE_GROUPS: readonly AgeGroup[] = ['infant', 'child', 'adult', 'unknown'];
const MODES: readonly ProfileMode[] = ['add', 'update'];

/** `person.profile-age-groups`: the age (months, years) that ends infancy and starts adulthood. */
export async function ageThresholds(tx: Tx, defs: DefinitionReader): Promise<AgeThresholds> {
  const setting = async (key: string, fallback: number) => {
    const out = (await defs.decide(tx, 'person.profile-age-groups', { setting: key })).outputs[0];
    return typeof out?.['value'] === 'number' ? out['value'] : fallback;
  };
  return {
    infantUnderMonths: await setting('infant-under-months', 12),
    adultFromYears: await setting('adult-from-years', 18),
  };
}

/** Whole months from the date of birth to `today` (both `YYYY-MM-DD`). */
export function ageInMonths(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0);
}

export function ageGroupOf(birthDate: string | null | undefined, today: string, t: AgeThresholds): AgeGroup {
  if (!birthDate) return 'unknown';
  const months = ageInMonths(birthDate, today);
  if (months < t.infantUnderMonths) return 'infant';
  return months < t.adultFromYears * 12 ? 'child' : 'adult';
}

/** `person.profile-rules` for every field, for one age group and save mode. */
export async function fieldRules(
  tx: Tx,
  defs: DefinitionReader,
  ageGroup: AgeGroup,
  mode: ProfileMode,
): Promise<Record<RuleField, FieldRule>> {
  const out = {} as Record<RuleField, FieldRule>;
  for (const field of PROFILE_RULE_FIELDS) {
    const hit = (await defs.decide(tx, 'person.profile-rules', { field, ageGroup, mode })).outputs[0];
    out[field] = {
      required: hit?.['required'] === true,
      enabled: hit?.['enabled'] !== false,
      shown: hit?.['shown'] !== false,
    };
  }
  return out;
}

/** Every age group and mode at once, for the page: it applies them as the date of birth changes. */
export async function allProfileRules(tx: Tx, defs: DefinitionReader) {
  const rules: Record<string, Record<string, Record<RuleField, FieldRule>>> = {};
  for (const mode of MODES) {
    rules[mode] = {};
    for (const group of AGE_GROUPS) rules[mode][group] = await fieldRules(tx, defs, group, mode);
  }
  // Increment 179: the follow-up questions; increment 173: the SEN checkbox's age limit in days.
  const sen = await senSettings(tx, defs);
  return {
    thresholds: { ...(await ageThresholds(tx, defs)), senEligibleUnderDays: sen.eligibleUnderDays },
    rules,
    followUps: await followUpRules(tx, defs),
  };
}
