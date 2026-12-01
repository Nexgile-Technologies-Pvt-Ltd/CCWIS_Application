import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { initiatedNow, prefilled } from './assessments-common.js';
import {
  DANGERS,
  SAFE_C_DECISION_SECTION,
  SAFE_C_FACTS,
  SAFE_C_PLAN_SECTION,
} from './assessments-safe-c-plan.js';

/**
 * Increment 211c: the in-home safety assessment for every child, as the reference video shows it
 * (docs/briefs/instruments/211.md): header with the children and caregivers (Person ID from the
 * person), I other children, II time-frame (investigation and out-of-home placement services
 * groups), III vulnerability, IV the 18 danger influences, V the child's, caregivers' and community
 * protective capacities with a comments box per group, VI the safety decision, VII comments, and
 * sign-off. It replaces the increment 147 form (`cps-ir.safe-c`) for new instances of the `safe-c`
 * template; that form keeps shipping, so instances given on it still view with it.
 *
 * Rules are data and unchanged from increment 146 (`assessment.safe-c-decision`): Safe only when
 * every influence is No; Conditionally Safe for influences 1–16 needs the safety plan signed by all
 * parties (the plan and signatures are recorded with the decision, and the signed plan document on
 * the case is linked); for 17–18 the multidisciplinary team meeting date (the staffing); otherwise,
 * or with a reason ticked, Unsafe. A Yes on influence 11 suggests the DV lethality screen.
 */

const yesNo = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
});
const check = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });
const heading = (key: string, label: string): FieldDefinition => ({ key, label, type: 'guidance' });
const comments = (key: string, label = 'Comments'): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 2000,
});

/** Section II, the investigation group (video wording). */
const INVESTIGATION: readonly FieldDefinition[] = [
  heading('tfInvestigationHeading', 'Investigation'),
  check(
    'tfInitial',
    'At the initial face-to-face contact with the alleged victim and contact or attempted contact with the caregiver',
  ),
  check(
    'tfClosure',
    'At the completion/closure of the investigation if the case has been open longer than 3 months',
  ),
  check('tfPlanReview', 'When the safety plan is re-evaluated (Date of last safety plan)'),
  {
    key: 'tfPlanReviewOn',
    label: 'Date of last safety plan',
    type: 'date',
    visibleWhen: { field: 'tfPlanReview', equals: true },
  },
  check(
    'tfComposition',
    'When the case assessor discovers there is a significant change in the composition of the individuals in the home',
  ),
  check('tfJeopardy', "When circumstances suggest that the child's safety may be jeopardized"),
  check('tfServices', 'Within 7 working days of case acceptance in Services'),
  check('tfReconsideration', 'Before completing a case reconsideration'),
];

/** Section II, the out-of-home placement services group (video wording). */
export const OUT_OF_HOME_TIMEFRAME: readonly FieldDefinition[] = [
  heading('ohpHeading', 'Out-of-Home Placement Services'),
  check('tfTrialVisit', 'At time of trial home visit with caregiver'),
  check(
    'tfAssignment',
    'Within ten (10) working days of the assignment or transfer of the case to the assessor',
  ),
  check(
    'tfOhpComposition',
    'When the case assessor discovers a significant change in the composition of the individuals in the home',
  ),
  check('tfOhpServices', 'Within 7 working days of case acceptance in Services'),
  check('tfUnsupervised', 'Within 7 working days prior to beginning unsupervised visitation'),
  check('tfReturnHome', 'Within 7 working days prior to returning a child home'),
  check('tfOhpJeopardy', "When circumstances suggest that the child's safety may be jeopardized"),
];

/** Section V: the protective capacities by group, each group with one comments box. */
const CAPACITIES: readonly FieldDefinition[] = [
  heading('pcChildGroup', 'Child'),
  check(
    'pcChild',
    'Child has the cognitive, physical and emotional capacity to participate in safety interventions.',
  ),
  comments('pcChildComments', 'Child comments'),
  heading('pcCaregiverGroup', 'Caregiver'),
  check(
    'pcParticipate',
    'Caregiver is able and willing to participate in creating and carrying out safety interventions to protect the child',
  ),
  check(
    'pcResources',
    'Caregiver is able and willing to use resources that are necessary to protect the child',
  ),
  check(
    'pcSupport',
    'Caregiver has supportive relationships with one or more persons who may be willing to participate in safety planning AND caregiver is willing and able to accept their assistance',
  ),
  check(
    'pcSelfControl',
    "Caregiver exhibits self-control and puts the child's safety ahead of his/her own needs and/or wants",
  ),
  check('pcRelationship', 'There is evidence of a healthy relationship between caregiver and child'),
  check('pcProblemSolving', 'Caregiver has demonstrated effective problem solving'),
  comments('pcCaregiverComments', 'Caregiver comments'),
  heading('pcCommunityGroup', 'Community'),
  check('pcCommunity', 'Relevant community services or resources are immediately available.'),
  comments('pcCommunityComments', 'Community comments'),
];

const DANGER_KEYS = DANGERS.map((_, i) => `d${i + 1}`);

/** Section IV: the 18 danger influences, a comment for each Yes, the DV suggestion and the MDT date. */
const DANGER_FIELDS: readonly FieldDefinition[] = [
  ...DANGERS.flatMap((label, i) => [
    yesNo(`d${i + 1}`, `${i + 1}. ${label}`),
    {
      key: `d${i + 1}Comment`,
      label: 'Comments',
      type: 'textarea',
      required: true,
      maxLength: 2000,
      visibleWhen: { field: `d${i + 1}`, equals: 'yes' },
    } satisfies FieldDefinition,
    ...(i === 10
      ? [
          {
            key: 'lethalitySuggestion',
            label: 'Domestic violence lethality screen suggested',
            type: 'guidance',
            text: 'Influence 11 is Yes: complete the domestic violence lethality screen to protect other persons in the home.',
            visibleWhen: { field: 'd11', equals: 'yes' },
          } satisfies FieldDefinition,
        ]
      : []),
  ]),
  {
    key: 'mdtMeetingOn',
    label: 'Date of Multidisciplinary Team Meeting',
    type: 'date',
    visibleWhen: { anyOf: ['d17', 'd18'], equals: 'yes' },
  },
];

const CHILD_INFO = 'Please enter valid child info';

export const SAFETY_IN_HOME: FormDefinition = {
  key: 'assessment.safety-in-home',
  version: 1,
  facts: SAFE_C_FACTS,
  sections: [
    {
      key: 'header',
      label: 'Safety Assessment for Every Child',
      fields: [
        check('unableToLocate', 'The agency is unable to locate the family/child'),
        {
          key: 'children',
          label: 'Children assessed',
          type: 'grid',
          addLabel: 'ADD ANOTHER',
          minRows: 1,
          requiredMessage: CHILD_INFO,
          columns: [
            {
              key: 'child',
              label: 'Child Name',
              type: 'select',
              optionsFrom: 'case.children',
              subject: true,
              required: true,
              requiredMessage: CHILD_INFO,
            },
            {
              key: 'age',
              label: 'Age',
              type: 'text',
              maxLength: 20,
              fillFrom: { column: 'child', attribute: 'age' },
            },
            {
              key: 'clientId',
              label: 'Person ID',
              type: 'text',
              maxLength: 40,
              fillFrom: { column: 'child', attribute: 'clientId' },
            },
          ],
        },
        initiatedNow('initiatedOn', 'Date Time Assessment Initiated'),
        { key: 'lastSafetyPlanOn', label: 'Date Time of Last Safety Plan', type: 'datetime' },
        { key: 'legalGuardian', label: 'Legal Guardian Name', type: 'text', maxLength: 200 },
        prefilled('caseId', 'Case ID', 'case.number'),
        prefilled('headOfHousehold', 'Head of Household', 'case.headOfHousehold'),
        prefilled('relationship', 'Relationship', 'case.headOfHouseholdRelationship'),
        {
          key: 'caregivers',
          label: 'Caregiver(s)',
          type: 'grid',
          addLabel: 'ADD CAREGIVER',
          columns: [
            {
              key: 'caregiver',
              label: 'Caregiver',
              type: 'select',
              optionsFrom: 'case.persons',
              required: true,
            },
            {
              key: 'personId',
              label: 'Person ID',
              type: 'text',
              maxLength: 40,
              fillFrom: { column: 'caregiver', attribute: 'clientId' },
            },
          ],
        },
      ],
    },
    {
      key: 'otherChildren',
      label: 'Section I: Other Children in Household',
      fields: [
        {
          key: 'otherChildren',
          label: 'Other Children in Household',
          type: 'grid',
          addLabel: 'ADD ANOTHER',
          columns: [
            { key: 'name', label: 'Child Name', type: 'text', required: true, maxLength: 200 },
            { key: 'age', label: 'Age', type: 'text', maxLength: 20 },
          ],
        },
      ],
    },
    {
      key: 'timeframe',
      label: 'Section II: Time-frame for Completion',
      fields: [...INVESTIGATION, ...OUT_OF_HOME_TIMEFRAME],
    },
    {
      key: 'factors',
      label: 'Section III: Factors Influencing Child Vulnerability',
      fields: [
        check('fYoung', 'Age 0–5 years old'),
        check('fPhysical', 'Diminished physical capacity (e.g. non-ambulatory, limited use of limbs)'),
        check('fMedical', 'Significant diagnosed medical or mental disorder'),
        check('fAnxiety', "Child's extreme anxiety or fear about the current placement or home environment"),
        check('fMental', 'Diminished mental capacity (e.g. developmental delay, non-verbal)'),
        check('fSchool', 'School age, but not attending school'),
      ],
    },
    { key: 'dangers', label: 'Section IV: Danger Influences', fields: DANGER_FIELDS },
    { key: 'capacities', label: 'Section V: Protective Capacity', fields: CAPACITIES },
    {
      key: 'decision',
      label: 'Section VI: Safety Decision',
      fields: [
        ...SAFE_C_DECISION_SECTION.fields,
        // The plan the conditionally safe decision needs, signed by all parties (shown for any Yes).
        ...SAFE_C_PLAN_SECTION.fields.map((f) =>
          f.key === 'responses' || f.key === 'plan'
            ? { ...f, visibleWhen: { anyOf: DANGER_KEYS, equals: 'yes' } }
            : f,
        ),
        {
          key: 'safetyPlanDocument',
          label: 'Signed safety plan on the case',
          type: 'select',
          optionsFrom: 'case.documents',
          visibleWhen: { anyOf: DANGER_KEYS.slice(0, 16), equals: 'yes' },
        },
      ],
    },
    {
      key: 'comments',
      label: 'Section VII: Comments',
      fields: [comments('comments')],
    },
    {
      key: 'signoff',
      label: 'Sign-off',
      fields: [
        prefilled('office', 'Office', 'case.ldss'),
        prefilled('workerName', 'Workers Name', 'user.name'),
        prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
        { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
        { key: 'caseworkerComments', label: 'Caseworker Comments', type: 'textarea', maxLength: 4000 },
        {
          key: 'completedOn',
          label: 'Safety Assessment Completion Date Time',
          type: 'datetime',
          required: true,
          requiredMessage: 'Please select Safety Assessment Completion Date Time.',
        },
      ],
    },
  ],
};
