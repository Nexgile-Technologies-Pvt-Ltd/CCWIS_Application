import { AFDC_INCOME_RULES, AFDC_MEMBER_TREATMENT, AFDC_NEED_STANDARD, INCOME_FREQUENCY } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { deemIncome, type DeemingTables, type Household, type HouseholdMember } from './deemed-income.js';

const T: DeemingTables = {
  rules: AFDC_INCOME_RULES,
  treatment: AFDC_MEMBER_TREATMENT,
  frequency: INCOME_FREQUENCY,
  needStandard: AFDC_NEED_STANDARD,
};
const child: HouseholdMember = { key: 'c', label: 'SYN child', role: 'child', inUnit: true, incomes: [] };
const mother = (
  incomes: HouseholdMember['incomes'],
  extra: Partial<HouseholdMember> = {},
): HouseholdMember => ({
  key: 'm',
  label: 'SYN mother',
  role: 'parent',
  inUnit: true,
  incomes,
  ...extra,
});
const wages = (amountCents: number, frequency = 'monthly') => ({
  source: 'employment',
  earned: true,
  frequency,
  amountCents,
});
const home = (members: HouseholdMember[], extra: Partial<Household> = {}): Household => ({
  month: '2026-08',
  members,
  ...extra,
});

describe('deemed income (increment 160, 1996 AFDC rules)', () => {
  it('no income: unit of two, zero countable, both tests met', () => {
    const r = deemIncome(home([mother([]), child]), T);
    expect(r.unitSize).toBe(2);
    expect(r.needStandardCents).toBe(43_700);
    expect(r.grossLimitCents).toBe(80_845); // 185% of $437.00
    expect(r.countableIncomeCents).toBe(0);
    expect(r.grossTestMet).toBe(true);
    expect(r.incomeTestMet).toBe(true);
    expect(r.ruleRefs).toContain('ive.afdc-need-standard@v2');
  });

  it('earned income less the $90 work expense', () => {
    const r = deemIncome(home([mother([wages(50_000)]), child]), T);
    expect(r.countableIncomeCents).toBe(41_000);
    expect(r.trace.find((l) => l.step === 'work')?.amountCents).toBe(-9_000);
  });

  it('weekly pay is converted at 4.3 weeks a month', () => {
    const r = deemIncome(home([mother([wages(10_000, 'weekly')]), child]), T);
    expect(r.members[0]!.grossEarnedCents).toBe(43_000);
    expect(r.countableIncomeCents).toBe(34_000);
  });

  it('earnings below the work expense never go negative', () => {
    const r = deemIncome(home([mother([wages(5_000)]), child]), T);
    expect(r.countableIncomeCents).toBe(0);
  });

  it('$30 and one third only for a unit that received AFDC recently', () => {
    const m = mother([wages(60_000)]);
    expect(deemIncome(home([m, child]), T).countableIncomeCents).toBe(51_000);
    // 600 - 90 = 510; - 30 = 480; - 160 = 320
    expect(deemIncome(home([m, child], { receivedAfdcRecently: true }), T).countableIncomeCents).toBe(32_000);
  });

  it('dependent care is capped at $175, or $200 under age 2', () => {
    const m = mother([wages(80_000)], {
      dependentCare: [
        { childAge: 1, monthlyCostCents: 30_000 },
        { childAge: 4, monthlyCostCents: 10_000 },
      ],
    });
    // 800 - 90 - 200 - 100 = 410
    expect(deemIncome(home([m, child]), T).countableIncomeCents).toBe(41_000);
  });

  it('the first $50 of child support is disregarded once for the unit', () => {
    const support = { source: 'child-support', earned: false, frequency: 'monthly', amountCents: 20_000 };
    const r = deemIncome(home([mother([support]), { ...child, incomes: [support] }]), T);
    expect(r.countableIncomeCents).toBe(35_000);
  });

  it("a full-time student child's earnings are disregarded", () => {
    const r = deemIncome(
      home([mother([]), { ...child, fullTimeStudent: true, incomes: [wages(40_000)] }]),
      T,
    );
    expect(r.countableIncomeCents).toBe(0);
    expect(r.grossIncomeCents).toBe(0);
  });

  it("deems a stepparent's income after the work expense and their own needs", () => {
    const step: HouseholdMember = {
      key: 's',
      label: 'SYN stepparent',
      role: 'stepparent',
      inUnit: false,
      incomes: [wages(150_000)],
      dependentsOutsideUnit: 1,
      paidOutCents: 10_000,
    };
    const r = deemIncome(home([mother([]), child, step]), T);
    // 1500 - 90 - 437 (need for 2) - 100 = 873
    expect(r.deemedIncomeCents).toBe(87_300);
    expect(r.unitSize).toBe(2);
    expect(r.countableIncomeCents).toBe(87_300);
    expect(r.incomeTestMet).toBe(false);
    expect(r.grossTestMet).toBe(false);
    expect(r.trace.filter((l) => l.member === 'SYN stepparent').map((l) => l.step)).toEqual([
      'monthly',
      'deem-earned',
      'deem-work',
      'deem-unearned',
      'deem-allowance',
      'deem-paid',
      'deemed',
    ]);
  });

  it('a stepparent with income under their allowance deems nothing', () => {
    const step: HouseholdMember = {
      key: 's',
      label: 'SYN stepparent',
      role: 'stepparent',
      inUnit: false,
      incomes: [wages(20_000)],
    };
    expect(deemIncome(home([mother([]), child, step]), T).deemedIncomeCents).toBe(0);
  });

  it('a stepparent in the unit is counted, an unrelated adult is not', () => {
    const step: HouseholdMember = {
      key: 's',
      label: 'SYN stepparent',
      role: 'stepparent',
      inUnit: true,
      incomes: [wages(19_000)],
    };
    const other: HouseholdMember = {
      key: 'o',
      label: 'SYN lodger',
      role: 'other',
      inUnit: false,
      incomes: [wages(300_000)],
    };
    const r = deemIncome(home([mother([]), child, step, other]), T);
    expect(r.unitSize).toBe(3);
    expect(r.countableIncomeCents).toBe(10_000);
    expect(r.members.find((m) => m.key === 'o')?.treatment).toBe('exclude');
  });

  it('a parent is in the filing unit even when marked outside it', () => {
    expect(deemIncome(home([{ ...mother([]), inUnit: false }, child]), T).unitSize).toBe(2);
  });

  it('an empty household has no need standard and no test result', () => {
    const r = deemIncome(home([]), T);
    expect(r.unitSize).toBe(0);
    expect(r.needStandardCents).toBeNull();
    expect(r.incomeTestMet).toBeNull();
  });

  it('the need test passes at exactly the need standard', () => {
    // 437 + 90 = 527 earned leaves exactly the need standard for two.
    expect(deemIncome(home([mother([wages(52_700)]), child]), T).incomeTestMet).toBe(true);
    expect(deemIncome(home([mother([wages(52_701)]), child]), T).incomeTestMet).toBe(false);
  });

  it('refuses an unknown frequency and fractional cents', () => {
    expect(() => deemIncome(home([mother([wages(100, 'daily')])]), T)).toThrow(/frequency/);
    expect(() => deemIncome(home([mother([wages(10.5)])]), T)).toThrow(/whole cents/);
  });
});

describe('income rows of increment 170 (CJAMS Add Income)', () => {
  it('a disregarded income or one outside the eligibility month is not counted', () => {
    const r = deemIncome(
      home([
        mother([
          { ...wages(50_000), disregard: 'syn-disregard-excluded-income' },
          { ...wages(20_000), endOn: '2026-07-31' },
          { ...wages(10_000), startOn: '2026-08-15' },
        ]),
        child,
      ]),
      T,
    );
    expect(r.grossIncomeCents).toBe(10_000);
    expect(r.trace.map((l) => l.step)).toEqual(expect.arrayContaining(['disregarded', 'outside-month']));
  });
  it('a member the role table leaves out is deemed when the specialist says so', () => {
    const uncle: HouseholdMember = {
      key: 'u',
      label: 'SYN uncle',
      role: 'other',
      inUnit: false,
      incomes: [wages(300_000)],
    };
    expect(deemIncome(home([mother([]), child, uncle]), T).deemedIncomeCents).toBe(0);
    expect(
      deemIncome(home([mother([]), child, { ...uncle, deemed: true }]), T).deemedIncomeCents,
    ).toBeGreaterThan(0);
  });
});
