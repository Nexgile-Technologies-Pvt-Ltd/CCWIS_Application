import { inHomeTemplateValues } from './assessments-templates.js';
import { SERVICE_PLAN_B12_RULES } from './service-plan-b12.js';
import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * In-home service plan parity with CJAMS (increment 92; In-Home Services training video): goals from
 * a list, item statuses, related needs and strengths, and the per-child candidacy determination
 * (Family First prevention or traditional). Lists the video does not show are product defaults
 * (marked) for an agency to replace.
 */
const list = (key: string, label: string, values: [string, string][]) => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

/**
 * The candidacy-criterion values, as the CJAMS Candidacy Determination Criteria list shows them
 * (increment 151; In-Home Services video 27m38s-27m50s). Two labels are cut off in the video
 * ("...Behavioral Ne...", "...Adoption disrup...") and completed here; the list may continue below
 * "Substance Use Disorder" (open question). CJAMS shows "Other" but greys it out (open question).
 * Increment 236 (spec part B, B12 Candidacy): the out-of-home video's six criteria first, in its
 * order and words ("Juvenile services involvement"); the five other values stay as agency data.
 */
export const CJAMS_CANDIDACY_CRITERIA = [
  { key: 'complex-medical', label: 'Complex Medical Needs' },
  { key: 'complex-behavioral', label: 'Complex Psychological or Behavioral Needs' },
  { key: 'djs-involvement', label: 'Juvenile services involvement' },
  { key: 'informal-kinship', label: 'Informal Kinship' },
  { key: 'prior-child-welfare', label: 'Prior Child Welfare Experience' },
  { key: 'none', label: 'None' },
  { key: 'direct-order', label: 'A direct order' },
  { key: 'other', label: 'Other' },
  { key: 'potential-disruption', label: 'Potential Guardianship/Adoption disruption' },
  { key: 'risk-of-harm', label: 'Risk of Harm' },
  { key: 'substance-use-disorder', label: 'Substance Use Disorder' },
] as const;

export const SERVICE_PLAN_CJAMS_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  // Increment 151: the CJAMS goal list as the video opens it (v3 29m20s-29m32s), in its order.
  list('service-plan-goal', 'Service plan goal', [
    ['connections', 'The continuity of family relationships and connections is preserved for youth'],
    ['family-capacity', "Families have enhanced capacity to provide for their youth's needs"],
    ['parenting-youth', 'Parenting youth needs are met'],
    ['pregnant-expecting', 'Pregnant youth or expecting father needs are met'],
    ['educational-needs', 'Youth educational needs are met'],
    ['safe-from-maltreatment', 'Youth are first and foremost protected from abuse and neglect'],
    ['health-needs', 'Youth physical and mental health needs are met'],
    ['independence', 'Youth are prepared for independence'],
    ['permanency', 'Youth have permanency and stability in their living situations'],
    ['safely-at-home', 'Youth are safely maintained in their homes whenever possible and appropriate'],
  ]),
  // Increment 236 (B12): the video's words, In Progress / Achieved / Not Achieved.
  list('plan-item-status', 'Status', [
    ['in-progress', 'In Progress'],
    ['achieved', 'Achieved'],
    ['not-achieved', 'Not Achieved'],
  ]),
  list('need', 'Need', [
    ['parenting', 'Parenting skills'],
    ['housing', 'Housing'],
    ['income', 'Income or employment'],
    ['substance-use', 'Substance use'],
    ['mental-health', 'Mental health'],
    ['domestic-violence', 'Domestic violence'],
    ['child-behaviour', "Child's behaviour"],
    ['child-health', "Child's physical health"],
    ['education', 'Education'],
    ['other', 'Other'],
  ]),
  list('strength', 'Strength', [
    ['support-network', 'Support network of family and friends'],
    ['motivated', 'Motivated to make changes'],
    ['bond', 'Strong bond between caregiver and child'],
    ['stable-housing', 'Stable housing'],
    ['employment', 'Employment'],
    ['community', 'Community or faith connections'],
    ['other', 'Other'],
  ]),
  list('candidacy-track', 'Candidacy determination', [
    ['prevention', 'Prevention services eligibility (Family First)'],
    ['traditional', 'Traditional eligibility'],
  ]),
  // Increment 151: the CJAMS EBP Utilization? and Reason lists (v3 28m04s, 28m14s).
  list('ebp-utilization', 'EBP Utilization?', [
    ['utilized', 'EBP Utilized'],
    ['not-utilized', 'EBP Not Utilized'],
  ]),
  list('ebp-reason', 'Reason', [
    ['declined-after-referral', 'Declined after referral'],
    ['family-refused', 'Family Refused Service'],
    ['not-available', 'Not Available at the Local Agency'],
    ['not-appropriate', 'Service Not Appropriate'],
    ['waitlist', 'Waitlisted'],
    ['not-eligible-age', 'Youth Not Eligibility based on Age'],
  ]),
  // Increment 95 (CJAMS plan version signatures and visitation plans); product defaults.
  list('plan-signer-type', 'Signer', [
    ['parent', 'Parent'],
    ['caregiver', 'Caregiver'],
    ['child', 'Child or youth'],
    ['worker', 'Caseworker'],
    ['supervisor', 'Supervisor'],
    ['collateral', 'Collateral or service provider'],
    ['other', 'Other'],
  ]),
  list('signature-method', 'How it was signed', [
    ['drawn', 'Signed on the pad'],
    ['uploaded', 'Signed copy uploaded'],
    ['refused', 'Refused to sign'],
    ['unavailable', 'Unavailable to sign'],
  ]),
  // Increment 96: the catalogue templates an in-home case offers (assessment.catalogue). Increment
  // 154: every template of the CJAMS in-home "Assessment Template" grid, in its order and with its
  // titles (video v3 @37m42s–39m06s, @44m42s); licensed ones stay off in the catalogue until enabled.
  { key: 'inhome-assessment-type', label: 'In-home assessment', values: inHomeTemplateValues() },
  list('visit-frequency', 'Visit frequency', [
    ['weekly', 'Weekly'],
    ['twice-weekly', 'Twice a week'],
    ['biweekly', 'Every two weeks'],
    ['monthly', 'Monthly'],
    ['other', 'Other'],
  ]),
];

/**
 * Increment 123 (CJAMS Add Action: persons benefiting, the responsible person and the start and
 * target dates are required). Increment 151 (CJAMS Goal panel, v3 29m22s): a goal is chosen from
 * the goal list (`code`) and needs a Status. Which fields each plan item needs is configuration.
 * v3 (increment 236, OOH-38 and B12): an objective and an action need a Status* too.
 */
export const PLAN_ITEM_REQUIRED: DecisionTable = {
  key: 'casework.plan-item-required',
  version: 3,
  hitPolicy: 'FIRST',
  inputs: ['kind'],
  outputs: ['beneficiaries', 'responsiblePerson', 'startOn', 'endOn', 'code', 'status'],
  rules: [
    {
      id: 'goal',
      when: [{ eq: 'goal' }],
      then: {
        beneficiaries: false,
        responsiblePerson: false,
        startOn: false,
        endOn: false,
        code: true,
        status: true,
      },
    },
    {
      id: 'objective',
      when: [{ eq: 'objective' }],
      then: {
        beneficiaries: false,
        responsiblePerson: false,
        startOn: false,
        endOn: false,
        code: false,
        status: true,
      },
    },
    {
      id: 'action',
      when: [{ eq: 'action' }],
      then: {
        beneficiaries: true,
        responsiblePerson: true,
        startOn: true,
        endOn: true,
        code: false,
        status: true,
      },
    },
    {
      id: 'other',
      when: [{ any: true }],
      then: {
        beneficiaries: false,
        responsiblePerson: false,
        startOn: false,
        endOn: false,
        code: false,
        status: false,
      },
    },
  ],
};

/**
 * Increment 151 (CJAMS candidacy grid, v3 28m00s-28m20s): the criteria and the EBP referral are
 * always required; EBP Utilization? only when a referral was made, and its Reason only when the EBP
 * was not utilized. Inputs: whether a referral was made and the utilization code.
 */
export const CANDIDACY_REQUIRED: DecisionTable = {
  key: 'casework.candidacy-required',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['ebpReferral', 'ebpUtilization'],
  outputs: ['criteria', 'ebpUtilization', 'ebpReason'],
  rules: [
    {
      id: 'referral-not-utilized',
      when: [{ eq: true }, { eq: 'not-utilized' }],
      then: { criteria: true, ebpUtilization: true, ebpReason: true },
    },
    {
      id: 'referral',
      when: [{ eq: true }, { any: true }],
      then: { criteria: true, ebpUtilization: true, ebpReason: false },
    },
    {
      id: 'no-referral',
      when: [{ any: true }, { any: true }],
      then: { criteria: true, ebpUtilization: false, ebpReason: false },
    },
  ],
};

/**
 * Increment 123 (CJAMS: the in-home sub-type chosen at intake sets the case's sub-program area). The
 * first sub-type with a row wins; with none, the case type's default (casework.case-config) applies.
 * Sub-types without a clear sub-program in the sources keep the default (product default).
 */
export const SUB_PROGRAM_MAP: DecisionTable = {
  key: 'intake.sub-program-map',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['caseType', 'value'],
  outputs: ['subProgramArea'],
  rules: [
    {
      id: 'consolidated',
      when: [{ eq: 'in-home' }, { eq: 'consolidated-services' }],
      then: { subProgramArea: 'consolidated-services' },
    },
    {
      id: 'interagency',
      when: [{ eq: 'in-home' }, { eq: 'interagency-family-preservation' }],
      then: { subProgramArea: 'interagency-family-preservation' },
    },
    {
      id: 'cina',
      when: [{ eq: 'in-home' }, { eq: 'cina-petition' }],
      then: { subProgramArea: 'continuing-protective-services' },
    },
    { id: 'none', when: [{ any: true }, { any: true }], then: { subProgramArea: '' } },
  ],
};

/**
 * Increment 145 (CJAMS Assign Service Case: Program Area* and Program Sub Area*; Add Program
 * Assignment, v3 f0071): the sub areas each program area offers, in list order (comma separated).
 * The supervisor picks them at approval. A sub area the intake maps to that is not listed for the
 * case's program area falls back to the case type's default. Out of Home: the video does not show
 * its sub areas (open question), so it offers None.
 */
export const PROGRAM_SUB_AREAS: DecisionTable = {
  key: 'casework.program-sub-areas',
  // v2 (increment 174 fix): Services to Families with Children - Intake, the sub area a SEN service
  // case (roh-sen) starts with; without it the Assign Service Case dialog refused the default.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['programArea'],
  outputs: ['subProgramAreas'],
  rules: [
    {
      id: 'in-home',
      when: [{ eq: 'in-home-services' }],
      then: {
        subProgramAreas:
          'consolidated-services,continuing-protective-services,family-preservation,intensive-family-services,interagency-family-preservation,services-to-family-and-children',
      },
    },
    {
      id: 'cps',
      when: [{ eq: 'child-protection' }],
      then: { subProgramAreas: 'cps-ir,cps-ar,cps-roh,ongoing-cps,sen' },
    },
    {
      id: 'kinship',
      when: [{ eq: 'kinship-navigation' }],
      then: { subProgramAreas: 'formal,informal,none' },
    },
    { id: 'adoption', when: [{ eq: 'adoption' }], then: { subProgramAreas: 'post-adoption' } },
    { id: 'icpc', when: [{ eq: 'icpc-courtesy' }], then: { subProgramAreas: 'icpc-incoming' } },
    { id: 'out-of-home', when: [{ eq: 'out-of-home' }], then: { subProgramAreas: 'none' } },
    { id: 'other', when: [{ any: true }], then: { subProgramAreas: '' } },
  ],
};

export const SERVICE_PLAN_CJAMS_RULES = [
  PLAN_ITEM_REQUIRED,
  CANDIDACY_REQUIRED,
  SUB_PROGRAM_MAP,
  PROGRAM_SUB_AREAS,
  // Increment 236 (B12): the automatic age reason and the plan documents.
  ...SERVICE_PLAN_B12_RULES,
] as const;
