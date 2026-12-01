import { ValidationError } from '@ccwis/contracts';
import { type DecisionTable, evaluate as decide, type Scalar } from '@ccwis/engine-rules';

/**
 * Deemed and countable income of the removal home for Title IV-E AFDC relatedness (increment 160).
 * The child is AFDC-related when the home would have qualified for AFDC under the State plan in
 * effect on July 16, 1996 (42 U.S.C. 672(a)(3)(A)); the steps follow the 1996 AFDC income rules
 * (45 CFR 233.20(a)(3), (a)(11); 42 U.S.C. 602(a)(8), (a)(18) as then in effect). Pure: the decision
 * tables are passed in, every amount is integer cents, and each step is written to the trace that
 * the specialist and the IV-E supervisor read.
 */
export interface IncomeItem {
  /** Code table `income-source`; `child-support` gets the child support disregard. */
  readonly source: string;
  readonly earned: boolean;
  /** Code table `income-frequency`. */
  readonly frequency: string;
  readonly amountCents: number;
  /**
   * Increment 170 (CJAMS Add Income, FD 11 img4): the dates the income runs (an income outside the
   * AFDC eligibility month is not counted), the verification (code table ive-income-verification,
   * required on the screen), a disregard (code table ive-income-disregard: the income is not
   * counted) and a note.
   */
  readonly startOn?: string | null;
  readonly endOn?: string | null;
  readonly verification?: string | null;
  readonly disregard?: string | null;
  readonly note?: string | null;
  /** Increment 183 (FD 11 img4): Entry Date, Entered By (server-stamped) and Data Source (ive-income-data-source). */
  readonly enteredOn?: string | null;
  readonly enteredBy?: string | null;
  readonly dataSource?: string | null;
}

/** Increment 170 (CJAMS Add Asset, FD 11 img5): one asset of a household member; amounts in cents. */
export interface AssetItem {
  /** Code table ive-asset-type. */
  readonly type: string;
  /** Code table ive-income-verification. */
  readonly verification: string;
  readonly startOn?: string | null;
  readonly endOn?: string | null;
  readonly marketValueCents: number;
  readonly faceValueCents?: number | null;
  readonly amountOwedCents?: number | null;
  /** Code table ive-income-disregard: the asset is not counted. */
  readonly disregard?: string | null;
  readonly locationName?: string | null;
  readonly note?: string | null;
  /** Increment 183 (FD 11 img5): account, beneficiary, the asset's address, and the server-made entry stamp. */
  readonly accountNumber?: string | null;
  readonly beneficiary?: string | null;
  readonly address1?: string | null;
  readonly address2?: string | null;
  readonly city?: string | null;
  readonly state?: string | null;
  readonly county?: string | null;
  readonly zip?: string | null;
  readonly enteredOn?: string | null;
  readonly enteredBy?: string | null;
}

export interface DependentCare {
  /** Age in whole years of the dependent in care. */
  readonly childAge: number;
  readonly monthlyCostCents: number;
}

export interface HouseholdMember {
  readonly key: string;
  readonly label: string;
  /** Code table `afdc-member-role`. */
  readonly role: string;
  readonly inUnit: boolean;
  readonly fullTimeStudent?: boolean;
  readonly incomes: readonly IncomeItem[];
  /** Dependent care this earner pays so they can work. */
  readonly dependentCare?: readonly DependentCare[];
  /** For a deemed member: their own dependents in the home who are not in the unit. */
  readonly dependentsOutsideUnit?: number;
  /** For a deemed member: paid to dependents outside the home, and alimony or child support paid. */
  readonly paidOutCents?: number;
  /** Increment 170: the case member this row was filled from (person id), when it was. */
  readonly personId?: string | null;
  /** Increment 170 (CJAMS "Is income deemed"): deem a member outside the unit the role table excludes. */
  readonly deemed?: boolean;
  /** Increment 170: the member's assets (CJAMS Finance › Assets). */
  readonly assets?: readonly AssetItem[];
}

export interface Household {
  /** `YYYY-MM`: the AFDC eligibility month (the month of removal). */
  readonly month: string;
  /** The unit received AFDC in one of the four months before (the $30 and one third). */
  readonly receivedAfdcRecently?: boolean;
  readonly members: readonly HouseholdMember[];
}

export interface DeemingTables {
  readonly rules: DecisionTable;
  readonly treatment: DecisionTable;
  readonly frequency: DecisionTable;
  readonly needStandard: DecisionTable;
}

export interface TraceLine {
  readonly member: string | null;
  readonly step: string;
  readonly label: string;
  readonly amountCents: number;
  readonly ref: string;
}

export interface MemberResult {
  readonly key: string;
  readonly label: string;
  readonly treatment: 'count' | 'deem' | 'exclude';
  readonly grossEarnedCents: number;
  readonly grossUnearnedCents: number;
  /** Counted toward the unit after disregards (count), or deemed to the unit (deem). */
  readonly toUnitCents: number;
}

export interface DeemedIncomeResult {
  readonly month: string;
  readonly unitSize: number;
  readonly needStandardCents: number | null;
  readonly grossIncomeCents: number;
  readonly grossLimitCents: number | null;
  readonly grossTestMet: boolean | null;
  readonly deemedIncomeCents: number;
  readonly countableIncomeCents: number;
  readonly incomeTestMet: boolean | null;
  readonly members: readonly MemberResult[];
  readonly trace: readonly TraceLine[];
  readonly ruleRefs: readonly string[];
}

const CFR = {
  unit: '45 CFR 206.10(a)(1)(vii)',
  stepparent: '45 CFR 233.20(a)(3)(xiv)',
  grandparent: '45 CFR 233.20(a)(3)(xviii)',
  student: '42 U.S.C. 602(a)(8)(A)(i) (1996)',
  work: '42 U.S.C. 602(a)(8)(A)(ii) (1996)',
  care: '42 U.S.C. 602(a)(8)(A)(iii) (1996)',
  third: '42 U.S.C. 602(a)(8)(A)(iv) (1996)',
  support: '42 U.S.C. 602(a)(8)(A)(vi) (1996)',
  gross: '42 U.S.C. 602(a)(18) (1996)',
  need: '42 U.S.C. 672(a)(3)(A)',
} as const;

/** `$1,234.56` for the trace and component reasons. */
export function dollars(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function deemIncome(h: Household, t: DeemingTables): DeemedIncomeResult {
  const refs = new Set<string>();
  const trace: TraceLine[] = [];
  const look = (table: DecisionTable, facts: Record<string, Scalar>) => {
    const r = decide(table, facts);
    refs.add(`${r.tableKey}@v${r.tableVersion}`);
    return r.outputs[0] ?? null;
  };
  const rule = (key: string): Scalar => look(t.rules, { rule: key })?.['value'] ?? null;
  const cents = (key: string) => Number(rule(key) ?? 0);
  const need = (size: number): number | null => {
    if (size < 1) return null;
    const v = look(t.needStandard, { householdSize: size })?.['monthlyNeedCents'];
    return typeof v === 'number' ? v : null;
  };
  const line = (member: string | null, step: string, label: string, amountCents: number, ref: string) =>
    trace.push({ member, step, label, amountCents, ref });

  const monthly = (m: HouseholdMember, i: IncomeItem): number => {
    const f = look(t.frequency, { frequency: i.frequency });
    if (!f) throw invalid('frequency', `Unknown income frequency ${i.frequency}`);
    if (!Number.isInteger(i.amountCents) || i.amountCents < 0)
      throw invalid('amountCents', 'Income amounts are whole cents, zero or more');
    const value = Math.round((i.amountCents * Number(f['numerator'])) / Number(f['denominator']));
    line(m.label, 'monthly', `${i.source} (${i.frequency}) as a monthly amount`, value, t.frequency.key);
    return value;
  };

  const members: MemberResult[] = [];
  let deemed = 0;
  let gross = 0;
  let countable = 0;
  let supportLeft = cents('child-support-cents');
  const thirtyAndThird = rule('thirty-and-third') === 'recent-recipients' && h.receivedAfdcRecently === true;
  const studentDisregard = rule('student-earnings') === 'yes';

  for (const m of h.members) {
    const byRole = String(
      look(t.treatment, { role: m.role, inUnit: m.inUnit })?.['treatment'] ?? 'exclude',
    ) as MemberResult['treatment'];
    // Increment 170: the specialist's "Is income deemed" for a member the role table leaves out.
    const treatment = byRole === 'exclude' && m.deemed === true ? 'deem' : byRole;
    let earned = 0;
    let unearned = 0;
    let support = 0;
    for (const i of m.incomes) {
      if (!inMonth(i, h.month)) {
        line(m.label, 'outside-month', `${i.source}: not received in the eligibility month`, 0, CFR.need);
        continue;
      }
      if (i.disregard) {
        line(m.label, 'disregarded', `${i.source}: disregarded (${i.disregard})`, 0, 'ive-income-disregard');
        continue;
      }
      const v = monthly(m, i);
      if (i.earned) earned += v;
      else {
        unearned += v;
        if (i.source === 'child-support') support += v;
      }
    }
    let toUnit = 0;
    if (treatment === 'exclude') {
      if (earned + unearned > 0)
        line(m.label, 'excluded', 'Not in the assistance unit: income not counted', 0, t.treatment.key);
    } else if (treatment === 'deem') {
      const ref = m.role === 'minor-parent-parent' ? CFR.grandparent : CFR.stepparent;
      const work = Math.min(earned, cents('work-expense-cents'));
      const allowance = need(1 + Math.max(0, m.dependentsOutsideUnit ?? 0)) ?? 0;
      const paid = Math.max(0, m.paidOutCents ?? 0);
      line(m.label, 'deem-earned', 'Gross earned income', earned, ref);
      line(m.label, 'deem-work', 'Less the work expense disregard', -work, CFR.work);
      line(m.label, 'deem-unearned', 'Plus unearned income', unearned, ref);
      line(
        m.label,
        'deem-allowance',
        `Less the need standard for the member and ${m.dependentsOutsideUnit ?? 0} dependents outside the unit`,
        -allowance,
        t.needStandard.key,
      );
      if (paid) line(m.label, 'deem-paid', 'Less support paid to dependents outside the home', -paid, ref);
      toUnit = Math.max(0, earned - work + unearned - allowance - paid);
      line(m.label, 'deemed', 'Deemed to the assistance unit', toUnit, ref);
      deemed += toUnit;
      gross += toUnit;
    } else {
      const student = studentDisregard && m.fullTimeStudent === true && m.role !== 'parent';
      const counted = student ? 0 : earned;
      if (student && earned)
        line(m.label, 'student', 'Earnings of a full-time student disregarded', -earned, CFR.student);
      gross += counted + unearned;
      let net = counted;
      if (net > 0) {
        const work = Math.min(net, cents('work-expense-cents'));
        line(m.label, 'work', 'Less the work expense disregard', -work, CFR.work);
        net -= work;
        if (thirtyAndThird && net > 0) {
          const thirty = Math.min(net, cents('thirty-cents'));
          const third = Math.floor((net - thirty) / 3);
          line(m.label, 'thirty-third', 'Less $30 and one third of the rest', -(thirty + third), CFR.third);
          net -= thirty + third;
        }
        for (const d of m.dependentCare ?? []) {
          if (net <= 0) break;
          const cap =
            d.childAge < Number(rule('dependent-care-young-age') ?? 2)
              ? cents('dependent-care-young-cents')
              : cents('dependent-care-cents');
          const care = Math.min(net, Math.max(0, d.monthlyCostCents), cap);
          line(
            m.label,
            'care',
            `Less dependent care (age ${d.childAge}, up to ${dollars(cap)})`,
            -care,
            CFR.care,
          );
          net -= care;
        }
      }
      const supportDisregard = Math.min(support, supportLeft);
      supportLeft -= supportDisregard;
      if (supportDisregard)
        line(m.label, 'support', 'Less the child support disregard', -supportDisregard, CFR.support);
      toUnit = net + unearned - supportDisregard;
      line(m.label, 'counted', 'Countable income', toUnit, CFR.unit);
      countable += toUnit;
    }
    members.push({
      key: m.key,
      label: m.label,
      treatment,
      grossEarnedCents: earned,
      grossUnearnedCents: unearned,
      toUnitCents: toUnit,
    });
  }

  countable += deemed;
  const unitSize = members.filter((m) => m.treatment === 'count').length;
  const needCents = need(unitSize);
  const pct = Number(rule('gross-income-percent') ?? 185);
  const grossLimit = needCents === null ? null : Math.floor((needCents * pct) / 100);
  line(null, 'unit-size', `Assistance unit of ${unitSize}`, 0, CFR.unit);
  if (needCents !== null) line(null, 'need', 'Need standard for the unit', needCents, t.needStandard.key);
  line(null, 'gross', 'Gross income of the unit (with deemed income)', gross, CFR.gross);
  if (grossLimit !== null) line(null, 'gross-limit', `${pct}% of the need standard`, grossLimit, CFR.gross);
  if (deemed) line(null, 'deemed-total', 'Deemed income', deemed, CFR.stepparent);
  line(null, 'countable', 'Countable income of the unit (with deemed income)', countable, CFR.need);
  return {
    month: h.month,
    unitSize,
    needStandardCents: needCents,
    grossIncomeCents: gross,
    grossLimitCents: grossLimit,
    grossTestMet: grossLimit === null ? null : gross <= grossLimit,
    deemedIncomeCents: deemed,
    countableIncomeCents: countable,
    incomeTestMet: needCents === null ? null : countable <= needCents,
    members,
    trace,
    ruleRefs: [...refs],
  };
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError(message, [{ field, code: 'INVALID', message }]);
}

/** Whether a dated item runs in the eligibility month `YYYY-MM` (undated items do). */
export function inMonth(i: { startOn?: string | null; endOn?: string | null }, month: string): boolean {
  const first = `${month}-01`;
  const last = `${month}-31`;
  return (!i.startOn || i.startOn <= last) && (!i.endOn || i.endOn >= first);
}

/**
 * Increment 170 (S3 TitleIV-E_Foster_care r126–r132): the countable assets of the assistance unit
 * in cents: each asset of a member in the unit (a parent always is) held in the eligibility month and
 * not disregarded, at its market value less the amount owed. Null when no household is recorded.
 */
export function countableAssetsCents(h: Household | null): number | null {
  if (!h) return null;
  let total = 0;
  for (const m of h.members) {
    if (!m.inUnit && m.role !== 'parent') continue;
    for (const a of m.assets ?? []) {
      if (a.disregard || !inMonth(a, h.month)) continue;
      total += Math.max(0, a.marketValueCents - (a.amountOwedCents ?? 0));
    }
  }
  return total;
}
