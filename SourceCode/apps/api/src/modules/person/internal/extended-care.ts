import { educationRecord, healthRecord, incomeRecord } from '@ccwis/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** The five extended foster care conditions, in the federal order (42 U.S.C. 675(8)(B)(iv)). */
const CONDITIONS = ['secondary', 'post-secondary', 'employment-program', 'employed-80', 'medical-condition'];

export interface ExtendedCareView {
  readonly fromAge: number;
  readonly toAge: number;
  /** Each condition, Yes or No, and which record made it Yes. */
  readonly conditions: readonly { key: string; met: boolean; source: string | null }[];
  readonly anyMet: boolean;
  /**
   * Increment 183 (FD 12 img15): the current records the conditions were read from — Disability
   * (Health), Education, Employment and Employment barrier (pre-employment programs) details.
   */
  readonly details: ExtendedCareDetails;
}

export interface ExtendedCareDetail {
  /** Health type, school, or employer / program name. */
  readonly name: string;
  /** Type of class (education level or program) or the income source; null otherwise. */
  readonly type: string | null;
  readonly fromOn: string | null;
  readonly toOn: string | null;
  /** Working hours per month (employment). */
  readonly hours: number | null;
  /** The condition the record meets (person.extended-care-conditions), or null. */
  readonly condition: string | null;
}
export interface ExtendedCareDetails {
  readonly disability: readonly ExtendedCareDetail[];
  readonly education: readonly ExtendedCareDetail[];
  readonly employment: readonly ExtendedCareDetail[];
  readonly barrier: readonly ExtendedCareDetail[];
}
type Detail = Omit<ExtendedCareDetail, 'condition'>;

/** Whole years between a birth date and today, both `YYYY-MM-DD`. */
export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

const current = (r: { fromOn: string | null; toOn: string | null }, today: string) =>
  (!r.fromOn || r.fromOn <= today) && (!r.toOn || r.toOn >= today);

/**
 * The CJAMS "18-21" tab (increment 97): for a youth in the configured ages
 * (`person.extended-care-settings`), each condition is Yes when a current Education, Employment or
 * Health record meets it (`person.extended-care-conditions`). Null outside those ages.
 */
export async function extendedCare(
  tx: Tx,
  defs: DefinitionReader,
  personId: string,
  birthDate: string | null,
  today: string,
): Promise<ExtendedCareView | null> {
  if (!birthDate) return null;
  const setting = async (key: string, fallback: number) =>
    Number(
      (await defs.decide(tx, 'person.extended-care-settings', { setting: key })).outputs[0]?.['value'] ??
        fallback,
    );
  const fromAge = await setting('from-age', 18);
  const toAge = await setting('to-age', 21);
  const age = ageOn(birthDate, today);
  if (age < fromAge || age >= toAge) return null;

  const facts: { kind: string; code: string; hours: number; source: string; detail: Detail }[] = [];
  const live = (t: typeof educationRecord | typeof incomeRecord | typeof healthRecord) =>
    and(eq(t.personId, personId), isNull(t.deletedAt));
  for (const r of await tx.db.select().from(educationRecord).where(live(educationRecord)))
    if (current(r, today) && r.enrollment)
      facts.push({
        kind: 'education',
        code: r.enrollment,
        hours: 0,
        source: `Education: ${r.school}`,
        detail: {
          name: r.school,
          type: r.level ?? r.educationProgram ?? null,
          fromOn: r.fromOn,
          toOn: r.toOn,
          hours: null,
        },
      });
  for (const r of await tx.db.select().from(incomeRecord).where(live(incomeRecord)))
    if (current(r, today))
      facts.push({
        kind: 'income',
        code: r.source,
        hours: r.hoursPerMonth ?? 0,
        source: `Employment: ${r.employer ?? r.source}`,
        detail: {
          name: r.employer ?? r.source,
          type: r.source,
          fromOn: r.fromOn,
          toOn: r.toOn,
          hours: r.hoursPerMonth ?? null,
        },
      });
  for (const r of await tx.db.select().from(healthRecord).where(live(healthRecord)))
    if (current(r, today))
      facts.push({
        kind: 'health',
        code: r.type,
        hours: 0,
        source: 'Health: documented condition',
        detail: { name: r.type, type: null, fromOn: r.fromOn, toOn: r.toOn, hours: null },
      });

  const met = new Map<string, string>();
  const details = {
    disability: [] as ExtendedCareDetail[],
    education: [] as ExtendedCareDetail[],
    employment: [] as ExtendedCareDetail[],
    barrier: [] as ExtendedCareDetail[],
  };
  for (const f of facts) {
    const out = await defs.decide(tx, 'person.extended-care-conditions', {
      kind: f.kind,
      code: f.code,
      hours: f.hours,
    });
    for (const o of out.outputs) {
      const c = String(o['condition'] ?? '');
      if (c && !met.has(c)) met.set(c, f.source);
    }
    const condition = out.outputs.map((o) => String(o['condition'] ?? '')).find(Boolean) ?? null;
    const list =
      f.kind === 'health'
        ? details.disability
        : f.kind === 'education'
          ? details.education
          : condition === 'employment-program'
            ? details.barrier
            : details.employment;
    list.push({ ...f.detail, condition });
  }
  const conditions = CONDITIONS.map((key) => ({ key, met: met.has(key), source: met.get(key) ?? null }));
  return { fromAge, toAge, conditions, anyMet: conditions.some((c) => c.met), details };
}
