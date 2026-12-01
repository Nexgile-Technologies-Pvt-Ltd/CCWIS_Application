import {
  IVE_ACA_APPLICABILITY,
  IVE_ADOPTION_OUTCOME,
  IVE_APPLICABLE_CHILD_AGE,
  IVE_ASSISTANCE_REDET_OUTCOME,
  IVE_GAP_OUTCOME,
} from '@ccwis/model';
import { type DecisionTable, evaluate as decide } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import {
  acaCriteria,
  adoptionCriteria,
  type AdoptionFacts,
  assistanceRedetCriteria,
  ffyEnd,
  gapCriteria,
} from './ive-assistance-criteria.js';
import { assistancePeriods } from './ive-assistance-periods.js';
import { type Criterion, group } from './ive-components.js';

/** Increment 171: IV-E adoption and guardianship assistance (FD 12, FD 13; S3-MX r148–r158). */
const outcome = (t: DecisionTable, cs: Criterion[]) =>
  decide(t, Object.fromEntries(cs.map((c) => [c.key, c.result]))).outputs[0]?.['outcome'];
const minAge = (date: string) =>
  Number(
    decide(IVE_APPLICABLE_CHILD_AGE, { agreementDate: Number(date.replaceAll('-', '')) }).outputs[0]?.[
      'minAge'
    ],
  );

describe('Applicable Child Assessment (42 U.S.C. 673(e))', () => {
  it('the phase-in table: age 2 in 2018–June 2024, all ages from July 2024', () => {
    expect(minAge('2010-03-01')).toBe(16);
    expect(minAge('2020-05-01')).toBe(2);
    expect(minAge('2025-01-15')).toBe(0);
    expect(ffyEnd('2025-11-02')).toBe('2026-09-30');
  });
  it('applicable by age, by 60 months in care or as a sibling; otherwise non-applicable', () => {
    const aca = { agreementSignOn: '2020-05-01', inCare60: 'no', siblingOfApplicable: 'no' };
    const run = (birthDate: string, a: Record<string, unknown> = aca) =>
      outcome(
        IVE_ACA_APPLICABILITY,
        acaCriteria({ birthDate, aca: a, minAge: minAge(String(a['agreementSignOn'])) }),
      );
    expect(run('2018-01-01')).toBe('applicable');
    expect(run('2019-12-01')).toBe('non-applicable');
    expect(run('2019-12-01', { ...aca, inCare60: 'yes' })).toBe('applicable');
    expect(outcome(IVE_ACA_APPLICABILITY, acaCriteria({ birthDate: null, aca, minAge: null }))).toBe(
      'incomplete',
    );
  });
  it('the Applicable child component passes when any one criterion passes (increment 183, IVE-AA-11)', () => {
    const at = (a: Record<string, unknown>, birthDate: string | null = '2018-01-01') =>
      group(acaCriteria({ birthDate, aca: a, minAge: birthDate ? 2 : null }))[0];
    const aca = { agreementSignOn: '2020-05-01', inCare60: 'no', siblingOfApplicable: 'no' };
    expect(at(aca)).toMatchObject({
      key: 'applicability',
      result: 'pass',
      reason: expect.stringMatching(/^Age 2/),
    });
    expect(at(aca, '2019-12-01')).toMatchObject({ result: 'fail' });
    expect(at({ ...aca, inCare60: 'yes' }, '2019-12-01')).toMatchObject({ result: 'pass', reason: 'Yes' });
    expect(at(aca, null)).toMatchObject({ result: 'missing' });
  });
});

const worksheet = {
  parent1SignedOn: '2026-01-10',
  parent2SignedOn: '2026-01-10',
  agencySignedOn: '2026-01-12',
  factors: ['sibling-group'],
  effortsMade: 'yes',
};
const base: AdoptionFacts = {
  worksheet,
  birthDate: '2016-04-01',
  usCitizen: 'yes',
  inherited: { finalizedOn: '2026-02-01', tprBoth: 'yes' },
  applicability: 'applicable',
  aca: { involuntaryCtw: 'yes' },
  fosterCareOutcome: null,
};
const adoption = (f: Partial<AdoptionFacts>) =>
  outcome(IVE_ADOPTION_OUTCOME, adoptionCriteria({ ...base, ...f }));

describe('adoption assistance (FD 12; S3-MX r154–r155)', () => {
  it('all criteria pass: eligible reimbursable', () => {
    expect(adoption({})).toBe('eligible-reimbursable');
  });
  it('any criterion fails: ineligible', () => {
    expect(adoption({ worksheet: { ...worksheet, agencySignedOn: '2026-03-01' } })).toBe('ineligible');
    expect(adoption({ worksheet: { ...worksheet, factors: ['race-ethnicity'] } })).toBe('ineligible');
    expect(adoption({ worksheet: { ...worksheet, effortsMade: 'no' } })).toBe('ineligible');
    expect(adoption({ usCitizen: 'no', worksheet: { ...worksheet, qualifiedAlien: 'no' } })).toBe(
      'ineligible',
    );
    expect(adoption({ aca: { involuntaryCtw: 'no', vpa: 'no' } })).toBe('ineligible');
  });
  it('a non-applicable child needs AFDC (IV-E foster care), SSI, a minor parent or previous assistance', () => {
    expect(adoption({ applicability: 'non-applicable', fosterCareOutcome: 'eligible-reimbursable' })).toBe(
      'eligible-reimbursable',
    );
    expect(adoption({ applicability: 'non-applicable', fosterCareOutcome: 'ineligible' })).toBe('ineligible');
  });
  it('missing: incomplete; a single parent needs no second signature', () => {
    expect(adoption({ applicability: null })).toBe('incomplete');
    expect(adoption({ worksheet: { ...worksheet, parent2SignedOn: null } })).toBe('incomplete');
    expect(adoption({ worksheet: { ...worksheet, parent2SignedOn: null, singleParent: true } })).toBe(
      'eligible-reimbursable',
    );
  });
  it('an inherited value is overridden by the worksheet (FD 12 "Editable")', () => {
    expect(adoption({ worksheet: { ...worksheet, finalizedOn: '2026-01-05' } })).toBe('ineligible');
  });
});

const gap = {
  homeApprovalOn: '2025-01-01',
  decreeAt: '2026-03-01T10:00',
  primaryAgreementSignedOn: '2026-02-01',
  primaryIsRelative: 'yes',
  primarySafetyFbiOn: '2025-01-01',
  primarySafetyStateOn: '2025-01-01',
  primarySafetyRegistryOn: '2025-01-01',
  removedPursuant: 'yes',
  fcEligible6Months: 'yes',
};
describe('guardianship assistance (FD 13; S3-MX r148–r149; 42 U.S.C. 673(d))', () => {
  it('all criteria pass: eligible reimbursable; any fails: ineligible', () => {
    expect(outcome(IVE_GAP_OUTCOME, gapCriteria(gap, {}))).toBe('eligible-reimbursable');
    expect(outcome(IVE_GAP_OUTCOME, gapCriteria({ ...gap, fcEligible6Months: 'no' }, {}))).toBe('ineligible');
    expect(
      outcome(IVE_GAP_OUTCOME, gapCriteria({ ...gap, primaryAgreementSignedOn: '2026-04-01' }, {})),
    ).toBe('ineligible');
  });
  it('the sibling exception replaces the six months (673(d)(3)(B)); missing checks: incomplete', () => {
    expect(
      outcome(
        IVE_GAP_OUTCOME,
        gapCriteria({ ...gap, fcEligible6Months: 'no', siblingException: 'is-sibling' }, {}),
      ),
    ).toBe('eligible-reimbursable');
    expect(outcome(IVE_GAP_OUTCOME, gapCriteria({ ...gap, primarySafetyFbiOn: null }, {}))).toBe(
      'incomplete',
    );
  });
});

describe('18–21 redetermination (FD 12; S3-MX r150–r152, r156–r158)', () => {
  const met = {
    anyMet: true,
    conditions: [{ key: 'employed-80', met: true, source: 'Employment: SYN Store' }],
  };
  it('a condition met: eligible reimbursable; none or past the age: ineligible', () => {
    expect(outcome(IVE_ASSISTANCE_REDET_OUTCOME, assistanceRedetCriteria(19, 21, met))).toBe(
      'eligible-reimbursable',
    );
    expect(outcome(IVE_ASSISTANCE_REDET_OUTCOME, assistanceRedetCriteria(19, 21, null))).toBe('ineligible');
    expect(outcome(IVE_ASSISTANCE_REDET_OUTCOME, assistanceRedetCriteria(21, 21, met))).toBe('ineligible');
  });
  it('periods start the month after the 18th birthday, yearly to the extension age', () => {
    expect(assistancePeriods('2008-05-17', 21, '2030-01-01')).toEqual([
      { periodNo: 1, start: '2026-06-01', end: '2027-05-31' },
      { periodNo: 2, start: '2027-06-01', end: '2028-05-31' },
      { periodNo: 3, start: '2028-06-01', end: '2029-05-31' },
    ]);
    expect(assistancePeriods('2008-05-17', 21, '2026-05-01')).toEqual([]);
  });
});
