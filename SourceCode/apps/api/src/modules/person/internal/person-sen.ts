import { type ErrorDetail } from '@ccwis/contracts';
import { person, programAssignment } from '@ccwis/db';
import { and, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { SenStatus } from '../person.api.js';

/**
 * Increment 173 (CJAMS SEN document; regression suite "Risk of Harm" TC_001 r11, r72): the
 * substance-exposed newborn flag's rules, all from `person.sen-settings` (rules are data):
 * selectable only for a child under 65 days; Active until 90 days after it was added, the child is
 * older than 120 days, or the "Services to Families with Children - Intake" assignment has ended,
 * then Historic.
 */
export interface SenSettings {
  readonly eligibleUnderDays: number;
  readonly historicAfterDays: number;
  readonly historicAgeDays: number;
  readonly historicSubArea: string;
}

export async function senSettings(tx: Tx, defs: DefinitionReader): Promise<SenSettings> {
  const value = async (setting: string) =>
    (await defs.decide(tx, 'person.sen-settings', { setting }).catch(() => null))?.outputs[0]?.['value'];
  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
  return {
    eligibleUnderDays: num(await value('eligible-under-days'), 65),
    historicAfterDays: num(await value('historic-after-days'), 90),
    historicAgeDays: num(await value('historic-age-days'), 120),
    historicSubArea: String((await value('historic-sub-area')) ?? ''),
  };
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

interface SenChange {
  readonly value: boolean;
  readonly on: string;
}

/** The day the flag was last set (the latest change to "yes"); null when the history has none. */
export function senFlaggedOn(history: readonly SenChange[]): string | null {
  return [...history].reverse().find((h) => h.value)?.on ?? null;
}

/** Active or Historic for a flagged person (null when not flagged). */
export function senStatusOf(
  row: { substanceExposedNewborn: boolean; birthDate: string | null; senHistory: unknown },
  today: string,
  s: SenSettings,
  programEnded: boolean,
): SenStatus | null {
  if (!row.substanceExposedNewborn) return null;
  const flaggedOn = senFlaggedOn((row.senHistory ?? []) as SenChange[]);
  const historic =
    programEnded ||
    (flaggedOn !== null && daysBetween(flaggedOn, today) >= s.historicAfterDays) ||
    (row.birthDate !== null && daysBetween(row.birthDate, today) > s.historicAgeDays);
  return { status: historic ? 'historic' : 'active', flaggedOn };
}

/** The SEN status of each flagged person (unflagged people are left out). */
export async function senStatuses(
  tx: Tx,
  defs: DefinitionReader,
  today: string,
  ids: readonly string[],
): Promise<Map<string, SenStatus>> {
  const out = new Map<string, SenStatus>();
  if (!ids.length) return out;
  const rows = await tx.db
    .select({
      id: person.id,
      substanceExposedNewborn: person.substanceExposedNewborn,
      birthDate: person.birthDate,
      senHistory: person.senHistory,
    })
    .from(person)
    .where(and(inArray(person.id, [...ids]), eq(person.substanceExposedNewborn, true)));
  if (!rows.length) return out;
  const s = await senSettings(tx, defs);
  const ended = s.historicSubArea
    ? await tx.db
        .select({ personId: programAssignment.personId })
        .from(programAssignment)
        .where(
          and(
            inArray(
              programAssignment.personId,
              rows.map((r) => r.id),
            ),
            eq(programAssignment.subProgramArea, s.historicSubArea),
            isNotNull(programAssignment.endOn),
            lt(programAssignment.endOn, today),
            isNull(programAssignment.deletedAt),
          ),
        )
    : [];
  const endedIds = new Set(ended.map((e) => e.personId));
  for (const r of rows) {
    const status = senStatusOf(r, today, s, endedIds.has(r.id));
    if (status) out.set(r.id, status);
  }
  return out;
}

/** The profile view's SEN status (Active or Historic; null when not flagged). */
export async function senView(
  tx: Tx,
  defs: DefinitionReader,
  calendar: { today(tx: Tx): Promise<string> },
  row: { id: string },
): Promise<{ senStatus: SenStatus | null }> {
  return { senStatus: (await senStatuses(tx, defs, await calendar.today(tx), [row.id])).get(row.id) ?? null };
}

/**
 * The checks on ticking the flag: a child under the eligible age (CJAMS: "can be selected only if
 * the age of the child is less than 65 days") with the substance class recorded ("specify the
 * substance to which the newborn was exposed"). An unchanged flag is not re-checked.
 */
export function senProblems(
  before: { substanceExposedNewborn: boolean },
  after: { substanceExposedNewborn: boolean; birthDate: string | null; senSubstanceClass: string | null },
  today: string,
  s: SenSettings,
): ErrorDetail[] {
  if (!after.substanceExposedNewborn || before.substanceExposedNewborn) return [];
  const problems: ErrorDetail[] = [];
  if (!after.birthDate || daysBetween(after.birthDate, today) >= s.eligibleUnderDays)
    problems.push({
      field: 'substanceExposedNewborn',
      code: 'NOT_ELIGIBLE',
      message: `Substance exposed newborn can be selected only for a child younger than ${s.eligibleUnderDays} days.`,
    });
  if (!after.senSubstanceClass)
    problems.push({
      field: 'senSubstanceClass',
      code: 'REQUIRED',
      message: 'Select the substance class.',
    });
  return problems;
}
