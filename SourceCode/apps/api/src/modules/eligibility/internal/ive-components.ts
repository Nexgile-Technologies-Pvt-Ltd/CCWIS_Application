/**
 * Title IV-E foster care criteria and components (FD 11; increment 13, CJAMS component set from
 * increment 170). The evaluator works out each criterion from facts gathered from the removal, the
 * court orders, the person, the household and the worksheet (pure: no I/O, no clock); the outcome
 * tables (`ive.foster-care-outcome`, `ive.redetermination-outcome`) say what each criterion's value
 * does to the outcome. Criteria are grouped for display under the CJAMS components PLACEMENT,
 * DEMOGRAPHICS, COURT ORDER, REMOVAL TYPE, REMOVAL HOME, INCOME SUMMARY, ASSETS and DEPRIVATION,
 * each with its rule messages (FD 11 img35).
 */
export type ComponentResult = 'pass' | 'fail' | 'missing';

/** A criterion's value: pass | fail | missing, or a value its outcome table names (lapse, n/a). */
export interface Criterion {
  readonly key: string;
  readonly component: string;
  readonly label: string;
  readonly result: string;
  readonly reason: string;
  /** Increment 188 (IVE-FC-33): the date of the court finding a passed court criterion relies on. */
  readonly on?: string;
}

export interface Component {
  readonly key: string;
  readonly label: string;
  readonly result: ComponentResult;
  readonly reason: string;
  /** The rule messages of the component's criteria (FD 11 img35). */
  readonly messages?: readonly { criterion: string; label: string; result: string; reason: string }[];
}

/** The CJAMS components, in CJAMS order (FD 11 "PLACEMENT, DEMOGRAPHIC, COURT ORDER, …"). */
export const COMPONENTS: readonly { key: string; label: string }[] = [
  { key: 'initial', label: 'Initial determination' },
  { key: 'placement', label: 'Placement' },
  { key: 'demographics', label: 'Demographics' },
  { key: 'court-order', label: 'Court order' },
  { key: 'removal-type', label: 'Removal type' },
  { key: 'removal-home', label: 'Removal home' },
  { key: 'income-summary', label: 'Income summary' },
  { key: 'assets', label: 'Assets' },
  { key: 'deprivation', label: 'Deprivation' },
  // Increment 171: adoption (FD 12 Sections A–C) and guardianship assistance (FD 13).
  { key: 'applicability', label: 'Applicable child' },
  { key: 'agreement', label: 'Section A.1 Adoption assistance agreement' },
  { key: 'special-needs', label: 'Section A.2 Special needs' },
  { key: 'eligibility', label: 'Section B Eligibility' },
  { key: 'general', label: 'General requirements' },
  { key: 'guardian', label: 'Guardian' },
  { key: 'safety', label: 'Safety and appropriateness' },
  { key: 'reimbursement', label: 'Title IV-E reimbursement' },
];

export interface OrderFact {
  readonly orderedOn: string;
  readonly contraryToWelfare: boolean | null;
  readonly reasonableEffortsPrevent: boolean | null;
  readonly reasonableEffortsPermanency?: boolean | null;
  readonly bestInterest: boolean | null;
}

export interface IveParameters {
  readonly assetLimit: number;
  readonly ageLimit: number;
  readonly reasonableEffortsDays: number;
  readonly vpaDays: number;
  /** Increment 170: months before removal the child must have lived with a specified relative. */
  readonly relativeMonths?: number;
  /** Increment 78 (Q13-2): the voluntary best-interest window runs from the removal or the agreement. */
  readonly voluntaryFrom?: 'removal' | 'agreement';
  /** Increment 78 (Q15-2): IV-E foster care extended to this age (18 = not extended). */
  readonly extensionAge?: number;
  /** Increment 78 (Q15-2): the 675(8)(B)(iv) conditions the agency accepts. */
  readonly extensionConditions?: readonly string[];
  /** Increment 170: `met` treats a safe haven baby's AFDC criteria as met. */
  readonly safeHavenAfdc?: 'met' | 'evaluate';
  /** Increment 191: `split` splits the review period at the age-limit birthday; `annual` does not. */
  readonly ageLimitPeriod?: 'split' | 'annual';
}

const DAY = 86_400_000;
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

export const criterion = (
  key: string,
  component: string,
  label: string,
  result: string,
  reason: string,
): Criterion => ({ key, component, label, result, reason });

/** A worksheet answer reader. */
export function answers(w: Readonly<Record<string, unknown>> | null) {
  const a = w ?? {};
  return {
    has: (k: string) => a[k] !== undefined && a[k] !== null && a[k] !== '',
    str: (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : ''),
    rows: (k: string): Readonly<Record<string, unknown>>[] =>
      Array.isArray(a[k])
        ? (a[k] as unknown[]).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
        : [],
    raw: a,
  };
}

/**
 * Components whose criteria are alternatives: the component passes when any one passes (increment
 * 183, IVE-AA-11: an applicable child by age, by 60 months in care or as a sibling, 673(e)(1)).
 */
const ANY_OF: ReadonlySet<string> = new Set(['applicability']);

/** Criteria grouped into the CJAMS components; a component fails when any of its criteria fails. */
export function group(criteria: readonly Criterion[]): Component[] {
  const failed = (r: string) => r === 'fail' || r === 'permanent' || r === 'temporary';
  return COMPONENTS.flatMap(({ key, label }) => {
    const mine = criteria.filter((c) => c.component === key);
    if (!mine.length) return [];
    const anyOf = ANY_OF.has(key);
    const result: ComponentResult = anyOf
      ? mine.some((c) => c.result === 'pass')
        ? 'pass'
        : mine.some((c) => c.result === 'missing')
          ? 'missing'
          : 'fail'
      : mine.some((c) => failed(c.result))
        ? 'fail'
        : mine.some((c) => c.result === 'missing')
          ? 'missing'
          : 'pass';
    const lead = mine.find((c) =>
      result === 'pass'
        ? !anyOf || c.result === 'pass'
        : result === 'fail'
          ? failed(c.result)
          : c.result === 'missing',
    );
    return [
      {
        key,
        label,
        result,
        reason: lead?.reason ?? '',
        messages: mine.map((c) => ({ criterion: c.key, label: c.label, result: c.result, reason: c.reason })),
      },
    ];
  });
}

/** `YYYY-MM-DD` plus whole months (the day is kept, clamped to the month's last day). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
