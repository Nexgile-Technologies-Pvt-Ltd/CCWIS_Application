import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { initiatedNow, prefilled } from './assessments-common.js';
import {
  DANGERS,
  SAFE_C_DECISION_SECTION,
  SAFE_C_FACTS,
  SAFE_C_PLAN_SECTION,
} from './assessments-safe-c-plan.js';

/**
 * SAFE-C, the safety assessment for every child (increment 91; split from assessments-cjams.ts in
 * increment 147). Increment 147 (CPS-IR video v1 @43m38s–48m00s, @50m46s–51m02s): one SAFE-C covers
 * several children (child grid with age and client id shown from the person); date-times for
 * initiated, last safety plan and completed (initiated starts at now); case id, head of household and
 * relationship prefilled read-only; caregivers chosen from the case's people; Section I other children
 * as a grid; the Out-of-Home Placement Services time frame box on the SAFE-C too; the CJAMS wording
 * of the time frame items and the eight protective capacities; capacity comments optional; and the
 * worker's part of Section VIII.
 */

const yesNo = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
});
const check = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });
const comment = (
  key: string,
  when: string,
  equals: string | boolean,
  required: boolean,
): FieldDefinition => ({
  key: `${key}Comment`,
  label: 'Comments',
  type: 'textarea',
  required,
  maxLength: 2000,
  visibleWhen: { field: when, equals },
});
const heading = (key: string, label: string): FieldDefinition => ({ key, label, type: 'guidance' });

/** Section V in the CJAMS wording (v1 @47m30s; "and for wants" and ".." corrected). */
const CAPACITIES: readonly [string, string, string?][] = [
  [
    'pcChild',
    'Child Has The Cognitive, Physical And Emotional Capacity To Participate In Safety Interventions',
    'Child',
  ],
  [
    'pcParticipate',
    'Caregiver is able and willing to participate in creating and carrying out safety interventions to protect the child.',
    'Caregiver',
  ],
  ['pcResources', 'Caregiver is able and willing to use resources that are necessary to protect child.'],
  [
    'pcSupport',
    'Caregiver has supportive relationships with one or more persons who may be willing to participate in safety planning AND caregiver is willing and able to accept their assistance.',
  ],
  [
    'pcSelfControl',
    "Caregiver exhibits self control and puts the child's safety ahead of his/her own needs and/or wants.",
  ],
  ['pcRelationship', 'There is evidence of a healthy relationship between caregiver and child'],
  ['pcProblemSolving', 'Caregiver has demonstrated effective problem solving.'],
  ['pcCommunity', 'Relevant community services or resources are immediately available.', 'Community'],
];

/** Section II, in-home list (v1 @44m08s; CJAMS wording). */
const IN_HOME: readonly FieldDefinition[] = [
  check(
    'tfInitial',
    'At the initial face to face contact with the alleged victim and contact or attempted contact with the caregiver',
  ),
  check(
    'tfClosure',
    'At the completion/closure of the investigation if the case has been opened longer than 3 months',
  ),
  check('tfPlanReview', 'When the Safety Plan is re-evaluated. Date of last Safety Plan:'),
  {
    key: 'tfPlanReviewOn',
    label: 'Date',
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

/** Section II, "Out-of-Home Placement Services" box (v1 @44m16s; "ten(10)" spaced). */
const OUT_OF_HOME: readonly FieldDefinition[] = [
  heading('ohpHeading', 'Out-of-Home Placement Services'),
  check('tfTrialVisit', 'At time of trial home visit with caregiver'),
  check(
    'tfAssignment',
    'Within ten (10) working days of the assignment or transfer of the case to the assessor',
  ),
  check('tfOhpReconsideration', 'Before completing a case reconsideration'),
  check('tfUnsupervised', 'Within 7 working days prior to beginning unsupervised visitation'),
  check('tfReturnHome', 'Within 7 working days prior to returning a child home'),
  check(
    'tfOhpComposition',
    'When the case assessor discovers there is a significant change in the composition of the individuals in the home',
  ),
  check('tfOhpJeopardy', "When circumstances suggest that the child's safety may be jeopardized"),
];

const CHILD_INFO = 'Please enter valid child info';

export const SAFE_C: FormDefinition = {
  key: 'cps-ir.safe-c',
  version: 2,
  facts: SAFE_C_FACTS,
  sections: [
    {
      key: 'header',
      label: 'SAFETY ASSESSMENT',
      fields: [
        check('onlyChildDeceased', 'The only child in the household is deceased'),
        check('unableToLocate', 'The Department is unable to locate the family/child'),
        {
          key: 'children',
          label: 'Children assessed',
          type: 'grid',
          addLabel: '+ ADD ANOTHER',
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
              label: 'Client ID',
              type: 'text',
              maxLength: 40,
              fillFrom: { column: 'child', attribute: 'clientId' },
            },
          ],
        },
        initiatedNow('initiatedOn', 'Date Time Assessment Initiated'),
        { key: 'lastSafetyPlanOn', label: 'Date Time Of Last Safety Plan', type: 'datetime' },
        { key: 'legalGuardian', label: 'Legal Guardian Name', type: 'text', maxLength: 200 },
        prefilled('caseId', 'CPS/Case ID', 'case.number'),
        prefilled('headOfHousehold', 'Head Of Household', 'case.headOfHousehold'),
        prefilled('relationship', 'Relationship', 'case.headOfHouseholdRelationship'),
        { key: 'caregivers', label: 'Caregiver(S)', type: 'multiselect', optionsFrom: 'case.persons' },
      ],
    },
    {
      key: 'otherChildren',
      label: 'Section I : Other Children in Household',
      fields: [
        {
          key: 'otherChildren',
          label: 'Other Children in Household',
          type: 'grid',
          addLabel: '+ ADD ANOTHER',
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
      fields: [...IN_HOME, ...OUT_OF_HOME],
    },
    {
      key: 'factors',
      label: 'Section III. Factors Influencing Child',
      fields: [
        check('fYoung', 'Age 0–5 years old'),
        check('fMedical', 'Significant diagnosed medical or mental disorder'),
        check('fMental', 'Diminished mental capacity (for example developmental delay, non-verbal)'),
        check('fPhysical', 'Diminished physical capacity (for example non-ambulatory, limited use of limbs)'),
        check('fAnxiety', "Child's extreme anxiety or fear about the current placement or home environment"),
        check('fSchool', 'School age, but not attending school'),
      ],
    },
    {
      key: 'dangers',
      label: 'Section IV: Danger Influences',
      fields: [
        ...DANGERS.flatMap((label, i) => [
          yesNo(`d${i + 1}`, `${i + 1}. ${label}`),
          comment(`d${i + 1}`, `d${i + 1}`, 'yes', true),
        ]),
        { key: 'mdtMeetingOn', label: 'Date Of Multidisciplinary Team Meeting', type: 'date' },
      ],
    },
    {
      key: 'capacities',
      label: 'Section V: Protective Capacity of the Child',
      fields: CAPACITIES.flatMap(([key, label, group]) => [
        ...(group ? [heading(`${key}Group`, group)] : []),
        check(key, label),
        comment(key, key, true, false),
      ]),
    },
    SAFE_C_DECISION_SECTION,
    SAFE_C_PLAN_SECTION,
    {
      key: 'comments',
      label: 'Section VIII: Comments',
      fields: [
        prefilled('ldss', 'Local Agency', 'case.ldss'),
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

/**
 * SAFE-C OHP (increment 107; CJAMS assessment template "SAFE-C OHP"): the SAFE-C completed for a
 * child in out-of-home placement services. It keeps the SAFE-C sections, danger influences and safety
 * decision; its time frame for completion is the "Out-of-Home Placement Services" list only.
 */
export const SAFE_C_OHP: FormDefinition = {
  ...SAFE_C,
  key: 'cps-ir.safe-c-ohp',
  sections: SAFE_C.sections.map((s) => {
    if (s.key === 'header')
      return {
        ...s,
        label: 'SAFETY ASSESSMENT: OUT-OF-HOME PLACEMENT SERVICES',
      };
    return s.key === 'timeframe' ? { ...s, fields: OUT_OF_HOME } : s;
  }),
};
