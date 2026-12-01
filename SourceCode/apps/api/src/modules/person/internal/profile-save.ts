import { ConcurrencyConflictError, type ErrorDetail, ValidationError } from '@ccwis/contracts';
import { person, workerSafety } from '@ccwis/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { PHYSICAL_CODES, type ProfileInput, SAFETY_QUESTIONS, type SafetyInput } from './profile-body.js';
import { priorPermanency } from './profile-permanency.js';
import { applyFollowUps, FOLLOW_UP_CODES, type FollowUpField, followUpRules } from './profile-follow-ups.js';
import { ageGroupOf, ageThresholds, fieldRules, type ProfileMode } from './profile-rules.js';
import { senProblems, senSettings } from './person-sen.js';

type PersonRow = typeof person.$inferSelect;
export interface ProfileDeps {
  readonly codes: CodeTableReader;
  readonly defs: DefinitionReader;
  readonly calendar: TenantCalendar;
}
export interface SenChange {
  readonly value: boolean;
  readonly on: string;
  readonly by: string;
}

const LABELS: Record<string, string> = {
  sex: 'Gender',
  races: 'Race',
  ethnicity: 'Ethnicity',
  birthDate: 'Date of birth',
  priorAdoption: 'Has the child ever been legally adopted?',
  priorGuardianship: 'Did the child have a prior legal guardianship before the current placement?',
  icwaInquiry: 'ICWA Status Inquiry',
  icwaUnderDefinition: 'Is child ICWA under definition',
  maritalStatus: 'Marital status',
};
const SAFETY_LABELS: Record<string, string> = {
  'danger-to-self': 'Danger to self?',
  'mentally-impaired': 'Appearance of mentally impaired?',
  'danger-to-worker': 'Danger to worker?',
  'mental-illness-signs': 'Signs of mental illness?',
};

const blank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/**
 * Checks and saves the whole CJAMS profile (increment 149). Required, disabled and hidden questions
 * come from `person.profile-rules` for the person's age group (from the date of birth being saved)
 * and the mode: `add` when the person is added at intake, `update` on every later save. The rules
 * apply when the profile is saved; stored rows are never re-checked. A disabled or hidden question
 * keeps its stored value. A coded value that is unchanged is kept even when its list no longer
 * offers it (retired values stay readable until the worker changes them).
 */
export async function applyProfile(
  tx: Tx,
  deps: ProfileDeps,
  row: PersonRow,
  input: ProfileInput,
  mode: ProfileMode,
): Promise<PersonRow> {
  const today = await deps.calendar.today(tx);
  const group = ageGroupOf(input.birthDate, today, await ageThresholds(tx, deps.defs));
  const rules = await fieldRules(tx, deps.defs, group, mode);
  const keep = <K extends keyof PersonRow>(field: string, key: K, sent: PersonRow[K] | undefined) =>
    rules[field as keyof typeof rules].enabled && rules[field as keyof typeof rules].shown
      ? sent === undefined
        ? row[key]
        : sent
      : row[key];
  const usCitizen = input.usCitizen ?? null;
  const values = {
    givenName: input.givenName.trim(),
    middleName: input.middleName?.trim() || null,
    familyName: input.familyName.trim(),
    namePrefix: input.namePrefix ?? null,
    nameSuffix: input.nameSuffix ?? null,
    birthDate: input.birthDate ?? null,
    birthDateEstimated: input.birthDateEstimated ?? false,
    deathDate: input.deathDate ?? null,
    deathDateEstimated: input.deathDate ? (input.deathDateEstimated ?? false) : false,
    sex: input.sex ?? null,
    races: [...new Set(input.races ?? [])],
    ethnicity: input.ethnicity ?? null,
    primaryLanguage: input.primaryLanguage ?? null,
    secondaryLanguage: input.secondaryLanguage ?? null,
    interpreterNeeded: input.interpreterNeeded ?? false,
    tribalAffiliation: input.tribalAffiliation?.trim() || null,
    ...priorPermanency(input, row),
    motherMarried: keep('motherMarried', 'motherMarried', input.motherMarried),
    icwaInquiry: input.icwaInquiry ?? null,
    icwaUnderDefinition: input.icwaUnderDefinition ?? null,
    usCitizen,
    // CJAMS: "Is a US citizen?" Yes sets Primary Citizenship Of to the United States (video 1 f0088).
    citizenship: usCitizen === 'yes' ? 'usa' : input.citizenship?.trim() || null,
    secondaryCitizenship: input.secondaryCitizenship?.trim() || null,
    nationality: input.nationality?.trim() || null,
    religion: input.religion?.trim() || null,
    occupation: input.occupation?.trim() || null,
    maritalStatus: input.maritalStatus ?? null,
    maritalComment: input.maritalComment?.trim() || null,
    // Increment 214 (C-2.1): not sent (an older client) keeps the stored values.
    livingArrangement:
      input.livingArrangement === undefined ? row.livingArrangement : input.livingArrangement,
    livingArrangementDescription:
      input.livingArrangementDescription === undefined
        ? row.livingArrangementDescription
        : input.livingArrangementDescription?.trim() || null,
    sexOffenderChecked: keep('sexOffenderChecked', 'sexOffenderChecked', input.sexOffenderChecked),
    judiciaryCaseSearch: input.judiciaryCaseSearch ?? false,
    safeHavenBaby: keep('safeHavenBaby', 'safeHavenBaby', input.safeHavenBaby),
    birthMatch: input.birthMatch ?? false,
    substanceExposedNewborn: keep(
      'substanceExposedNewborn',
      'substanceExposedNewborn',
      input.substanceExposedNewborn,
    ),
  };
  // Increment 173 (CJAMS "Select Substance Class"): kept with the flag; cleared when it is unticked.
  const senSubstanceClass = values.substanceExposedNewborn
    ? input.senSubstanceClass === undefined
      ? row.senSubstanceClass
      : (input.senSubstanceClass ?? null)
    : null;
  const problems: ErrorDetail[] = [];
  const need = (field: string, value: unknown, message: string) => {
    if (blank(value)) problems.push({ field, code: 'REQUIRED', message });
  };
  for (const field of Object.keys(LABELS))
    if (rules[field as keyof typeof rules].required)
      need(field, values[field as keyof typeof values], `${LABELS[field]} is required.`);
  if (rules.workerSafety.required)
    for (const q of SAFETY_QUESTIONS)
      need(`workerSafety.${q}`, safety(input, q).answer, `Answer "${SAFETY_LABELS[q]}".`);
  if (values.birthDate && values.birthDate > today)
    problems.push({ field: 'birthDate', code: 'FUTURE', message: 'The date of birth is in the future.' });
  if (values.deathDate && values.birthDate && values.deathDate < values.birthDate)
    problems.push({ field: 'deathDate', code: 'BEFORE_BIRTH', message: 'Before the date of birth' });
  // Increment 179: the ICWA follow-up questions (CJAMS Person Module r43–r47).
  const follow = applyFollowUps(await followUpRules(tx, deps.defs), input, row, values, today);
  problems.push(...follow.problems);
  problems.push(
    ...senProblems(row, { ...values, senSubstanceClass }, today, await senSettings(tx, deps.defs)),
  );
  if (problems.length) throw new ValidationError('Complete the required profile questions.', problems);
  await assertChangedCodes(tx, deps.codes, row, values, input);
  await assertCodes(
    tx,
    deps.codes,
    Object.entries(FOLLOW_UP_CODES).map(([field, table]) => {
      const v = follow.values[field as FollowUpField];
      return { field, table, value: v !== row[field as FollowUpField] ? v : null };
    }),
  );
  if (senSubstanceClass && senSubstanceClass !== row.senSubstanceClass)
    await assertCodes(tx, deps.codes, [
      { field: 'senSubstanceClass', table: 'sen-substance-class', value: senSubstanceClass },
    ]);

  const physical = mergePhysical(row.physical, input.physical);
  const senHistory = [...((row.senHistory ?? []) as SenChange[])];
  if (values.substanceExposedNewborn !== row.substanceExposedNewborn)
    senHistory.push({ value: values.substanceExposedNewborn, on: today, by: tx.actor.userId });
  const [updated] = await tx.db
    .update(person)
    .set({
      ...values,
      ...follow.values,
      physical,
      senHistory,
      senSubstanceClass,
      version: row.version + 1,
      updatedBy: tx.actor.userId,
      updatedAt: tx.now,
    })
    .where(and(eq(person.id, row.id), eq(person.version, row.version)))
    .returning();
  if (!updated) throw new ConcurrencyConflictError('Someone else changed this person. Reload and try again.');
  await saveSafety(tx, row.id, input);
  return updated;
}

function safety(input: ProfileInput, q: string): SafetyInput {
  return ((input.workerSafety ?? {}) as Record<string, SafetyInput | null | undefined>)[q] ?? {};
}

/** Coded physical fields replace the earlier free text only where sent; earlier keys stay readable. */
function mergePhysical(stored: unknown, sent: ProfileInput['physical']) {
  if (sent === undefined) return stored ?? null;
  const out: Record<string, unknown> = { ...((stored as Record<string, unknown> | null) ?? {}) };
  for (const [k, v] of Object.entries(sent ?? {})) out[k] = v ?? null;
  return out;
}

/** Code checks for values the save changes (an unchanged retired value is kept). */
async function assertChangedCodes(
  tx: Tx,
  codes: CodeTableReader,
  row: PersonRow,
  values: Record<string, unknown>,
  input: ProfileInput,
): Promise<void> {
  const changed = (field: keyof PersonRow, table: string) => {
    const v = values[field as string] as string | null;
    return { field: field as string, table, value: v !== row[field] ? v : null };
  };
  const ph = (row.physical as Record<string, unknown> | null) ?? {};
  await assertCodes(tx, codes, [
    changed('sex', 'sex'),
    changed('ethnicity', 'ethnicity'),
    {
      field: 'races',
      table: 'race',
      value: (values['races'] as string[]).filter((r) => !row.races.includes(r)),
    },
    changed('primaryLanguage', 'language'),
    changed('secondaryLanguage', 'language'),
    changed('namePrefix', 'name-prefix'),
    changed('nameSuffix', 'name-suffix'),
    changed('priorAdoption', 'prior-permanency'),
    changed('priorGuardianship', 'prior-permanency'),
    changed('motherMarried', 'mother-married-at-birth'),
    changed('icwaInquiry', 'yes-no-unknown'),
    changed('icwaUnderDefinition', 'yes-no-unknown'),
    changed('usCitizen', 'yes-no-unknown'),
    changed('citizenship', 'country'),
    changed('secondaryCitizenship', 'country'),
    changed('nationality', 'nationality'),
    changed('maritalStatus', 'marital-status'),
    changed('livingArrangement', 'person-living-arrangement'),
    ...Object.entries(PHYSICAL_CODES).map(([field, table]) => {
      const v = (input.physical as Record<string, string | null | undefined> | null | undefined)?.[field];
      return { field: `physical.${field}`, table, value: v && v !== ph[field] ? v : null };
    }),
    ...SAFETY_QUESTIONS.map((q) => ({
      field: `workerSafety.${q}`,
      table: 'yes-no-unknown',
      value: safety(input, q).answer ?? null,
    })),
  ]);
}

/** One current answer per question: changed in place, or added when the question had none. */
async function saveSafety(tx: Tx, personId: string, input: ProfileInput): Promise<void> {
  if (!input.workerSafety) return;
  const current = await tx.db
    .select()
    .from(workerSafety)
    .where(
      and(eq(workerSafety.personId, personId), isNull(workerSafety.deletedAt), isNull(workerSafety.toOn)),
    );
  for (const q of SAFETY_QUESTIONS) {
    const sent = safety(input, q);
    if (!sent.answer) continue;
    const reason = sent.reason?.trim() || null;
    const open = current.find((r) => r.question === q);
    if (open && open.answer === sent.answer && open.reason === reason) continue;
    if (open)
      await tx.db
        .update(workerSafety)
        .set({
          answer: sent.answer,
          reason,
          version: open.version + 1,
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(workerSafety.id, open.id));
    else
      await tx.db.insert(workerSafety).values({
        agencyId: tx.actor.agencyId,
        personId,
        question: q,
        answer: sent.answer,
        reason,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
  }
}
