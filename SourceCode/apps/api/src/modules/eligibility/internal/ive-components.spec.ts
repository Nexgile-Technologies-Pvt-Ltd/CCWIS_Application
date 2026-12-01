import { IVE_OUTCOME_V2, IVE_REDETERMINATION_OUTCOME } from '@ccwis/model';
import { evaluate as decide } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { addMonths, type Criterion, group, type IveParameters } from './ive-components.js';
import { evaluateInitial, type InitialFacts } from './ive-initial.js';
import { evaluateRedetermination, type RedeterminationFacts } from './ive-redet.js';
import { reviewPeriods } from './ive-periods.js';
import { countableAssetsCents, type Household } from './deemed-income.js';

/** Increment 170: the CJAMS criteria, components and outcome tables (FD 11; S3-MX rows cited). */
const P: IveParameters = {
  assetLimit: 10000,
  ageLimit: 18,
  reasonableEffortsDays: 60,
  vpaDays: 180,
  relativeMonths: 6,
};
const MOTHER = 'SYN-mother';
const worksheet = {
  agencyResponsible: 'yes',
  ctwSubject: MOTHER,
  deprivation: [{ parent: MOTHER, deprived: 'yes', factor: 'absence', absenceReason: 'desertion' }],
  specifiedRelatives: [{ person: MOTHER, lastLivedWithOn: '2026-07-31' }],
};
const income = {
  month: '2026-08',
  unitSize: 2,
  needStandardCents: 43_700,
  grossIncomeCents: 0,
  grossLimitCents: 80_845,
  grossTestMet: true,
  deemedIncomeCents: 0,
  countableIncomeCents: 0,
  incomeTestMet: true,
  members: [],
  trace: [],
  ruleRefs: [],
};
const base: InitialFacts = {
  removedOn: '2026-08-01',
  today: '2026-08-20',
  manner: 'court-ordered',
  safeHaven: false,
  ageAtRemoval: 7,
  usCitizen: 'yes',
  orders: [
    { orderedOn: '2026-08-02', contraryToWelfare: true, reasonableEffortsPrevent: true, bestInterest: null },
  ],
  worksheet,
  income,
  assetsCents: 50_000,
  placement: 'licensed',
};
const values = (cs: Criterion[]) => Object.fromEntries(cs.map((c) => [c.key, c.result]));
const initial = (f: Partial<InitialFacts>, w: Record<string, unknown> = {}) =>
  evaluateInitial({ ...base, ...f, worksheet: { ...worksheet, ...w } }, P);
const outcome = (cs: Criterion[]) => decide(IVE_OUTCOME_V2, values(cs)).outputs[0]?.['outcome'];

describe('IV-E initial determination criteria and outcome (increment 170)', () => {
  it('every criterion met: eligible reimbursable (S3-MX r2)', () => {
    const cs = initial({});
    expect(Object.values(values(cs)).every((v) => v === 'pass')).toBe(true);
    expect(outcome(cs)).toBe('eligible-reimbursable');
    expect(group(cs).map((c) => c.key)).toEqual([
      'placement',
      'demographics',
      'court-order',
      'removal-type',
      'removal-home',
      'income-summary',
      'assets',
      'deprivation',
    ]);
  });

  it('placement not reimbursable or SSI not suspended: eligible non-reimbursable (r3, r4)', () => {
    expect(outcome(initial({ placement: 'unlicensed' }))).toBe('eligible-non-reimbursable');
    expect(outcome(initial({}, { ssiReceiving: 'yes', ssiSuspended: 'no' }))).toBe(
      'eligible-non-reimbursable',
    );
    expect(outcome(initial({}, { ssiReceiving: 'yes', ssiSuspended: 'yes' }))).toBe('eligible-reimbursable');
  });

  it('court, citizenship, deprivation, income, assets and relatives fail: ineligible (r5–r11)', () => {
    expect(
      outcome(
        initial({
          orders: [
            {
              orderedOn: '2026-08-02',
              contraryToWelfare: false,
              reasonableEffortsPrevent: true,
              bestInterest: null,
            },
          ],
        }),
      ),
    ).toBe('ineligible');
    expect(outcome(initial({ usCitizen: 'no' }, { qualifiedAlien: 'no' }))).toBe('ineligible');
    expect(outcome(initial({}, { deprivation: [{ parent: MOTHER, deprived: 'no' }] }))).toBe('ineligible');
    expect(outcome(initial({ income: { ...income, grossTestMet: false } }))).toBe('ineligible');
    expect(outcome(initial({ assetsCents: 1_000_100 }))).toBe('ineligible');
    expect(outcome(initial({}, { ctwSubject: 'SYN-stranger' }))).toBe('ineligible');
    expect(
      outcome(initial({}, { specifiedRelatives: [{ person: MOTHER, lastLivedWithOn: '2025-12-31' }] })),
    ).toBe('ineligible');
    expect(outcome(initial({}, { agencyResponsible: 'no' }))).toBe('ineligible');
  });

  it('missing facts are incomplete; the factor details are needed', () => {
    expect(outcome(initial({ orders: [] }))).toBe('incomplete');
    expect(
      values(initial({}, { deprivation: [{ parent: MOTHER, deprived: 'yes', factor: 'absence' }] }))[
        'deprivation'
      ],
    ).toBe('missing');
    expect(
      values(initial({}, { deprivation: [{ parent: MOTHER, deprived: 'yes', factor: 'death' }] }))[
        'deprivation'
      ],
    ).toBe('missing');
    expect(values(initial({}, { agencyResponsible: undefined }))['agency-responsible']).toBe('missing');
    expect(values(initial({ usCitizen: null }))['citizenship']).toBe('missing');
  });

  it('reasonable efforts not necessary due to emergency satisfies the finding (FD 11 img33)', () => {
    const orders = [
      {
        orderedOn: '2026-08-02',
        contraryToWelfare: true,
        reasonableEffortsPrevent: null,
        bestInterest: null,
      },
    ];
    expect(values(initial({ orders }))['court-re']).toBe('missing');
    expect(values(initial({ orders }, { emergencyEfforts: 'yes' }))['court-re']).toBe('pass');
  });

  it('safe haven baby: eligible reimbursable without the removal-home facts (r15)', () => {
    const cs = initial(
      { safeHaven: true, income: null, assetsCents: null },
      { specifiedRelatives: [], deprivation: [], ctwSubject: undefined },
    );
    expect(outcome(cs)).toBe('eligible-reimbursable');
    expect(
      outcome(
        evaluateInitial(
          {
            ...base,
            safeHaven: true,
            income: null,
            assetsCents: null,
            worksheet: { agencyResponsible: 'yes' },
          },
          { ...P, safeHavenAfdc: 'evaluate' },
        ),
      ),
    ).toBe('incomplete');
  });

  it('voluntary placement: the type is needed; the court finding waits for the 180-day period (r43)', () => {
    expect(values(initial({ manner: 'voluntary', orders: [] }))['removal-type']).toBe('missing');
    const cs = initial({ manner: 'voluntary', orders: [] }, { vpaType: 'time-limited' });
    expect(outcome(cs)).toBe('eligible-reimbursable');
  });
});

const redet: RedeterminationFacts = {
  periodNo: 2,
  periodStart: '2027-08-01',
  periodEnd: '2028-07-31',
  today: '2028-08-10',
  removedOn: '2026-08-01',
  manner: 'court-ordered',
  initialOutcome: 'eligible-reimbursable',
  ageAtPeriodStart: 8,
  orders: [
    {
      orderedOn: '2028-01-10',
      contraryToWelfare: null,
      reasonableEffortsPrevent: null,
      reasonableEffortsPermanency: true,
      bestInterest: null,
    },
  ],
  worksheet: { agencyResponsible: 'yes', lapse: 'no' },
  placement: 'licensed',
};
const rOutcome = (f: Partial<RedeterminationFacts>, p: IveParameters = P) =>
  decide(IVE_REDETERMINATION_OUTCOME, values(evaluateRedetermination({ ...redet, ...f }, p))).outputs[0]?.[
    'outcome'
  ];

describe('IV-E redetermination criteria and outcome (increment 170)', () => {
  it('eligible reimbursable with the REFPP finding in the period (r22)', () => {
    expect(rOutcome({})).toBe('eligible-reimbursable');
  });
  it('missing REFPP after the period ends: eligible non-reimbursable (r25); before: incomplete', () => {
    expect(rOutcome({ orders: [] })).toBe('eligible-non-reimbursable');
    expect(rOutcome({ orders: [], today: '2028-05-01' })).toBe('incomplete');
  });
  it('an ineligible initial, the episode end or a permanent lapse: ineligible (r20, r26)', () => {
    expect(rOutcome({ initialOutcome: 'ineligible', worksheet: null })).toBe('ineligible');
    expect(
      rOutcome({ worksheet: { agencyResponsible: 'no', lapse: 'yes', lapseType: 'permanent' }, orders: [] }),
    ).toBe('ineligible');
    expect(rOutcome({ worksheet: { agencyResponsible: 'yes', lapse: 'yes', lapseType: 'permanent' } })).toBe(
      'ineligible',
    );
  });
  it('placement or SSI: eligible non-reimbursable (r23, r24)', () => {
    expect(rOutcome({ placement: 'unlicensed' })).toBe('eligible-non-reimbursable');
    expect(
      rOutcome({
        worksheet: { agencyResponsible: 'yes', lapse: 'no', ssiReceiving: 'yes', ssiSuspended: 'na' },
      }),
    ).toBe('eligible-non-reimbursable');
  });
  it('18–21: a failed condition is non-reimbursable (r36), past the extension age ineligible', () => {
    const ext = { ...P, extensionAge: 21, extensionConditions: ['employment'] };
    expect(rOutcome({ ageAtPeriodStart: 19, extensionCondition: 'employment' }, ext)).toBe(
      'eligible-reimbursable',
    );
    expect(rOutcome({ ageAtPeriodStart: 19, extensionCondition: 'post-secondary' }, ext)).toBe(
      'eligible-non-reimbursable',
    );
    expect(rOutcome({ ageAtPeriodStart: 21, extensionCondition: 'employment' }, ext)).toBe('ineligible');
  });
  it('voluntary placement: first 180-day period needs its finding (r54, r84), later ones are non-reimbursable without (r61, r91)', () => {
    const vpa = { finding180: 'best-interest', laterFinding: 'best-interest', from: '2026-08-01' };
    const first = {
      manner: 'voluntary',
      periodNo: 1,
      periodStart: '2026-08-01',
      periodEnd: '2027-01-27',
      today: '2027-02-10',
      vpa,
    };
    expect(rOutcome({ ...first, orders: [] })).toBe('ineligible');
    expect(
      rOutcome({
        ...first,
        orders: [
          {
            orderedOn: '2026-12-01',
            contraryToWelfare: null,
            reasonableEffortsPrevent: null,
            reasonableEffortsPermanency: null,
            bestInterest: true,
          },
        ],
      }),
    ).toBe('eligible-reimbursable');
    expect(rOutcome({ manner: 'voluntary', vpa, orders: [] })).toBe('eligible-non-reimbursable');
    const timeLimited = { finding180: 'ctw-and-re', laterFinding: 'refpp', from: '2026-08-01' };
    expect(
      rOutcome({
        ...first,
        vpa: timeLimited,
        orders: [
          {
            orderedOn: '2026-09-01',
            contraryToWelfare: true,
            reasonableEffortsPrevent: true,
            reasonableEffortsPermanency: null,
            bestInterest: null,
          },
        ],
      }),
    ).toBe('eligible-reimbursable');
  });
});

describe('IV-E review periods (FD 11 img38)', () => {
  it('first period ends at the month-end before the anniversary; later periods are month-aligned years', () => {
    expect(reviewPeriods('2020-04-15', null, '2022-05-01', 0)).toEqual([
      { periodNo: 1, start: '2020-04-15', end: '2021-03-31' },
      { periodNo: 2, start: '2021-04-01', end: '2022-03-31' },
      { periodNo: 3, start: '2022-04-01', end: '2023-03-31' },
    ]);
  });
  it('the period holding the exit ends on the exit date and none follows', () => {
    expect(reviewPeriods('2025-02-25', '2025-09-23', '2026-11-01', 0)).toEqual([
      { periodNo: 1, start: '2025-02-25', end: '2025-09-23' },
    ]);
  });
  it('a voluntary placement first period is 180 days, then the annual boundary', () => {
    expect(reviewPeriods('2020-04-15', null, '2021-05-01', 180)).toEqual([
      { periodNo: 1, start: '2020-04-15', end: '2020-10-11' },
      { periodNo: 2, start: '2020-10-12', end: '2021-03-31' },
      { periodNo: 3, start: '2021-04-01', end: '2022-03-31' },
    ]);
  });
  it('adds months keeping the day within the month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('countable assets of the unit (S3 TitleIV-E_Foster_care r126–r132)', () => {
  const h: Household = {
    month: '2026-08',
    members: [
      {
        key: 'm',
        label: 'SYN mother',
        role: 'parent',
        inUnit: true,
        incomes: [],
        assets: [
          {
            type: 'cash',
            verification: 'client-reported',
            marketValueCents: 600_000,
            amountOwedCents: 100_000,
          },
          {
            type: 'life-insurance',
            verification: 'pay-stub',
            marketValueCents: 900_000,
            disregard: 'syn-disregard-excluded-asset',
          },
          { type: 'cash', verification: 'client-reported', marketValueCents: 500_000, endOn: '2026-06-30' },
        ],
      },
      {
        key: 'u',
        label: 'SYN uncle',
        role: 'other',
        inUnit: false,
        incomes: [],
        assets: [{ type: 'cash', verification: 'client-reported', marketValueCents: 9_000_000 }],
      },
    ],
  };
  it('counts unit members’ assets held in the month at market value less owed, not disregarded ones', () => {
    expect(countableAssetsCents(h)).toBe(500_000);
    expect(countableAssetsCents(null)).toBeNull();
  });
});

describe('IV-E lapse message (increment 183)', () => {
  it('names the lapse type and kind by their code-table labels, not the raw codes', () => {
    const lapse = evaluateRedetermination(
      {
        ...redet,
        worksheet: { agencyResponsible: 'yes', lapse: 'yes', lapseType: 'temporary', lapseKind: 'runaway' },
        lapseLabels: { type: 'Temporary', kind: 'Runaway' },
      },
      P,
    ).find((c) => c.key === 'lapse');
    expect(lapse?.reason).toBe('Temporary lapse: Runaway');
  });
});
