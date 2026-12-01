import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Title IV-E adoption assistance and guardianship assistance determinations (increment 171; CJAMS
 * functional documents 12 "Title IV-E Adoption Eligibility" (FD 12) and 13 "Title IV-E GAP
 * Guardianship" (FD 13); Stage 3 suite sheets Adoption r72–r81 and Test case Matrics r148–r158;
 * the screen-to-column mapping's Applicable Child Assessment rows). 42 U.S.C. 673 (adoption
 * assistance) and 673(d) (kinship guardianship assistance).
 *
 * - Adoption: the case worker completes the Applicable Child Assessment (ACA) and sends it to the
 *   IV-E supervisor; a IV-E specialist completes the applicability decision; the supervisor approves.
 *   The adoption eligibility episode opens when the adoption case is generated (break the link).
 * - Guardianship: FD 13 opens the episode "once the Guardianship Agreement has been signed"; the
 *   product's guardianship record has no agreement step, so the case worker sends it (question).
 * - Approval of both follows foster care (narrative, signatures); FD 13 is silent and model2.json
 *   says "same as foster care" — the configurable default, with a question.
 * - 18–21 redeterminations: from the month after the 18th birthday, yearly to the extension age.
 */
export const IVE_ASSISTANCE_DETERMINATION: WorkflowDefinition = {
  key: 'ive.assistance-determination',
  version: 1,
  initial: 'to-be-assigned',
  states: [
    { key: 'to-be-assigned', label: 'To be assigned' },
    { key: 'in-progress', label: 'In progress' },
    { key: 'submitted', label: 'Waiting for the IV-E supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved', terminal: true },
  ],
  transitions: [
    {
      action: 'assign',
      from: ['to-be-assigned', 'in-progress', 'returned'],
      to: 'in-progress',
      roles: ['eligibility.ive.assign'],
    },
    {
      action: 'submit',
      from: ['in-progress', 'returned'],
      to: 'submitted',
      roles: ['eligibility.ive.use'],
      guards: ['determined', 'narrative-recorded'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['eligibility.ive.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['eligibility.ive.approve'] },
  ],
};

const NUM = (iso: string) => Number(iso.replaceAll('-', ''));
const ffy = (id: string, from: string, to: string, minAge: number) => ({
  id,
  when: [{ between: [NUM(from), NUM(to)] as [number, number] }],
  then: { minAge },
});
/**
 * The applicable child phase-in (42 U.S.C. 673(e); mapping row 334): the youngest age, at the end
 * of the federal fiscal year the agreement is entered into, at which a child is an applicable child.
 * Input `agreementDate` is YYYYMMDD; -1 = no age applies.
 */
export const IVE_APPLICABLE_CHILD_AGE: DecisionTable = {
  key: 'ive.applicable-child-age',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['agreementDate'],
  outputs: ['minAge'],
  rules: [
    ffy('ffy2010', '2009-10-01', '2010-09-30', 16),
    ffy('ffy2011', '2010-10-01', '2011-09-30', 14),
    ffy('ffy2012', '2011-10-01', '2012-09-30', 12),
    ffy('ffy2013', '2012-10-01', '2013-09-30', 10),
    ffy('ffy2014', '2013-10-01', '2014-09-30', 8),
    ffy('ffy2015', '2014-10-01', '2015-09-30', 6),
    ffy('ffy2016', '2015-10-01', '2016-09-30', 4),
    ffy('ffy2017', '2016-10-01', '2017-09-30', 2),
    ffy('ffy2018-q1', '2017-10-01', '2017-12-31', 0),
    ffy('delay-2018-2024', '2018-01-01', '2024-06-30', 2),
    ffy('from-2024-07', '2024-07-01', '2999-12-31', 0),
    { id: 'none', when: [{ any: true }], then: { minAge: -1 } },
  ],
};

/** Applicable child: by age, by 60 months in care, or as the sibling of one (673(e)). */
export const IVE_ACA_APPLICABILITY: DecisionTable = {
  key: 'ive.aca-applicability',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['age', 'inCare60', 'sibling'],
  outputs: ['outcome', 'citation'],
  rules: [
    {
      id: 'age',
      when: [{ eq: 'pass' }, { any: true }, { any: true }],
      then: { outcome: 'applicable', citation: '42 U.S.C. 673(e)(1)(A)' },
    },
    {
      id: 'in-care-60',
      when: [{ any: true }, { eq: 'pass' }, { any: true }],
      then: { outcome: 'applicable', citation: '42 U.S.C. 673(e)(1)(B)' },
    },
    {
      id: 'sibling',
      when: [{ any: true }, { any: true }, { eq: 'pass' }],
      then: { outcome: 'applicable', citation: '42 U.S.C. 673(e)(1)(C)' },
    },
    {
      id: 'missing',
      when: [{ eq: 'missing' }, { any: true }, { any: true }],
      then: { outcome: 'incomplete', citation: 'Record the agreement date and the birth date' },
    },
    {
      id: 'non-applicable',
      when: [{ any: true }, { any: true }, { any: true }],
      then: { outcome: 'non-applicable', citation: '42 U.S.C. 673(a)(2)(A)(i)' },
    },
  ],
};

/** Every criterion as one input: missing → Incomplete, any failure → InEligible (S3-MX r148–r158). */
function allPass(key: string, inputs: readonly string[], cite: string): DecisionTable {
  const any = () => inputs.map(() => ({ any: true as const }));
  const at = (i: number, v: string) => inputs.map((_, j) => (j === i ? { eq: v } : { any: true as const }));
  return {
    key,
    version: 1,
    hitPolicy: 'FIRST',
    inputs: [...inputs],
    outputs: ['outcome', 'citation'],
    rules: [
      ...inputs.map((c, i) => ({
        id: `${c}-missing`,
        when: at(i, 'missing'),
        then: { outcome: 'incomplete', citation: 'Missing information' },
      })),
      ...inputs.map((c, i) => ({
        id: `${c}-fails`,
        when: at(i, 'fail'),
        then: { outcome: 'ineligible', citation: cite },
      })),
      { id: 'all-met', when: any(), then: { outcome: 'eligible-reimbursable', citation: cite } },
    ],
  };
}

export const IVE_ADOPTION_CRITERIA = [
  'agreement',
  'special-needs-return',
  'special-needs-factor',
  'special-needs-efforts',
  'citizenship',
  'age',
  'eligibility-path',
] as const;
export const IVE_GAP_CRITERIA = [
  'removal',
  'fc-eligible',
  'relative-guardian',
  'agreement',
  'safety-checks',
  'home-approval',
] as const;
export const IVE_ASSISTANCE_REDET_CRITERIA = ['age', 'extended'] as const;

/** Adoption assistance (S3-MX r154–r155; 42 U.S.C. 673(a)(2), (c); 45 CFR 1356.40). */
export const IVE_ADOPTION_OUTCOME = allPass(
  'ive.adoption-outcome',
  IVE_ADOPTION_CRITERIA,
  '42 U.S.C. 673(a)(2), (c)',
);
/** Guardianship assistance (S3-MX r148–r149; 42 U.S.C. 673(d)). */
export const IVE_GAP_OUTCOME = allPass('ive.gap-outcome', IVE_GAP_CRITERIA, '42 U.S.C. 673(d)(3)');
/**
 * 18–21 redetermination of adoption and guardianship assistance (S3-MX r150–r152, r156–r158): a
 * failed 18–21 condition or age is InEligible (unlike foster care, which is non-reimbursable).
 */
export const IVE_ASSISTANCE_REDET_OUTCOME = allPass(
  'ive.assistance-redetermination-outcome',
  IVE_ASSISTANCE_REDET_CRITERIA,
  '42 U.S.C. 673(a)(4)(A), 675(8)(B)(iv)',
);

/**
 * Agency choices (increment 171):
 * - `extension-age` 21: assistance continues to 21 with an 18–21 condition (FD 12; 42 U.S.C.
 *   673(a)(4)(A) and 675(8)(B)); 18 ends it at 18.
 * - `documentation-days` 60: families submit the redetermination documentation this many days
 *   before the renewal date (FD 12).
 * - `gap-approval` `same-as-foster-care`: FD 13 is silent; model2.json says the IV-E supervisor
 *   approves as for foster care (question).
 */
export const IVE_ASSISTANCE_SETTINGS: DecisionTable = {
  key: 'ive.assistance-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'extension-age', when: [{ eq: 'extension-age' }], then: { value: 21 } },
    { id: 'documentation-days', when: [{ eq: 'documentation-days' }], then: { value: 60 } },
    { id: 'gap-approval', when: [{ eq: 'gap-approval' }], then: { value: 'same-as-foster-care' } },
  ],
};

export const IVE_ASSISTANCE_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'ive-special-needs-factor',
    label: 'Special needs factor',
    values: [
      { key: 'age-6-17', label: '1) Child 6-17 Years Of Age' },
      {
        key: 'disability',
        label: '2) Physical, Mental Or Emotional Disability Or Disease (Documentation Required)',
      },
      { key: 'emotional-disturbance', label: '3) Emotional Disturbance (Documentation Required)' },
      { key: 'sibling-group', label: '4) Membership In Sibling Group' },
      { key: 'high-risk', label: '5) Recognized High Risk Of Physical Or Mental Disability Or Disease' },
      { key: 'race-ethnicity', label: '6) Race Or Ethnicity (only with one of 1–5)' },
    ],
  },
  {
    key: 'ive-gap-removal-type',
    label: 'Type of removal (guardianship assistance)',
    values: [
      { key: 'vpa', label: 'Voluntary Placement (VPA)' },
      {
        key: 'court-order',
        label: 'Court Order (With Contrary To The Welfare/Best Interests Determination)',
      },
    ],
  },
  {
    key: 'ive-gap-sibling',
    label: 'Sibling exception',
    values: [
      {
        key: 'is-sibling',
        label:
          'The Child Is A Sibling Of A Child Who Is Title IV-E Reimbursable For Guardianship Assistance Payments',
      },
      {
        key: 'not-sibling',
        label:
          'The Child Is Not A Sibling Of A Child Who Is Title IV-E Reimbursable For Guardianship Assistance Payments',
      },
    ],
  },
  {
    key: 'ive-aca-status',
    label: 'Child applicability status',
    values: [
      { key: 'applicable', label: 'Applicable child' },
      { key: 'non-applicable', label: 'Non-applicable child' },
      { key: 'incomplete', label: 'Incomplete: information missing' },
    ],
  },
  {
    key: 'ive-assistance-program',
    label: 'IV-E assistance program',
    values: [
      { key: 'adoption', label: 'Adoption assistance' },
      { key: 'guardianship', label: 'Guardianship assistance (GAP)' },
    ],
  },
];

export const IVE_ASSISTANCE_WORKFLOWS = [IVE_ASSISTANCE_DETERMINATION] as const;
export const IVE_ASSISTANCE_RULES = [
  IVE_APPLICABLE_CHILD_AGE,
  IVE_ACA_APPLICABILITY,
  IVE_ADOPTION_OUTCOME,
  IVE_GAP_OUTCOME,
  IVE_ASSISTANCE_REDET_OUTCOME,
  IVE_ASSISTANCE_SETTINGS,
] as const;
