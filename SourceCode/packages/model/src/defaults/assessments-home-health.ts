import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import {
  ANY,
  area,
  filledFrom,
  fromPerson,
  note,
  onYes,
  personColumn,
  radio,
  REQUIRED,
  submitForApproval,
  text,
  YES,
  yesNoReq,
} from './assessments-placement-common.js';

/**
 * Increment 210 A (docs/briefs/instruments/210.md): the Home Health and Safety Report (catalogue
 * template `home-health-report`): the caretaker and home, the basic health and sanitation inventory
 * (Yes/No per item), the findings with the inventory result, and sign-off. "No. of Days For
 * Reassess = N" raises the follow-up `home-health-reassessment` on approval, due N days later
 * (rules are data: `assessment.home-health-follow-up`, its `dueDaysAnswer` names the answer).
 */

const room = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'number',
  min: 0,
  max: 50,
});

/** BASIC HEALTH/SANITATION: the left column, then the right column (video order). */
export const SANITATION_ITEMS: readonly [string, string][] = [
  ['hotColdWater', 'Hot and Cold Running Water'],
  ['heating', 'Operable Services For Heating'],
  ['cooking', 'Operable Services For Cooking'],
  ['lighting', 'Operable Services For Lighting'],
  ['refrigeration', 'Operable Services For Refrigeration'],
  ['toilet', 'Operable Toilet Facilities'],
  ['exposedWiring', 'Exposed Electrical Wiring'],
  ['smokeDetectors', 'Working Smoke Detectors'],
  ['peelingPaint', 'Peeling or Flaking Paint'],
  ['peelingPlaster', 'Peeling or Flaking Plaster'],
  ['electricalWorking', 'Electrical (Working)'],
  ['peelingWallPaper', 'Peeling or Flaking Wall Paper'],
  ['brokenWindows', 'Broken Windows'],
  ['brokenDoors', 'Broken Doors'],
  ['brokenSteps', 'Broken Steps'],
  ['holesWalls', 'Holes in Walls'],
  ['holesFloors', 'Holes in Floors'],
  ['holesCeilings', 'Holes in Ceilings'],
  ['rodents', 'Rodent Infestation'],
  ['insects', 'Insect Infestation'],
  ['sanitationOther', 'Other (Specify)'],
];

const CARETAKER: readonly FieldDefinition[] = [
  personColumn('caretaker', 'NAME OF CARETAKER', 'case.persons', {
    required: true,
    requiredMessage: 'Please select NAME OF CARETAKER',
  }),
  filledFrom('caretakerAge', 'AGE', 'hoh.age', { maxLength: 10 }),
  prefilled('caseNumber', 'CASE NUMBER', 'case.number'),
  filledFrom('address', 'ADDRESS', 'hoh.address', { maxLength: 300 }),
  text('city', 'CITY'),
  text('state', 'STATE', { maxLength: 40 }),
  text('zip', 'ZIP', { maxLength: 10 }),
  {
    key: 'children',
    label: 'CHILDREN',
    type: 'grid',
    addLabel: '+ Add Another',
    prefillRows: 'children',
    columns: [
      personColumn('personId', 'Name', 'case.children', { required: true, subject: true }),
      fromPerson('dob', 'DOB', 'personId', 'dob'),
    ],
  },
  radio('neighborhood', 'TYPE OF NEIGHBORHOOD', 'home-neighborhood-type'),
  radio('homeType', 'TYPE OF HOME', 'home-type'),
  text('homeTypeOther', 'Other type of home', { visibleWhen: { field: 'homeType', equals: 'other' } }),
  room('bedrooms', 'BEDROOMS'),
  room('bathrooms', 'BATHROOMS'),
  room('livingRooms', 'LIVING ROOM'),
  room('diningRooms', 'DINING ROOM'),
  room('kitchens', 'KITCHEN'),
  room('basements', 'BASEMENT'),
  {
    key: 'sleeping',
    label: 'SLEEPING ARRANGEMENTS FOR CHILDREN (Specify Where And With Whom Sharing Bedroom/Bed)',
    type: 'grid',
    addLabel: 'Add Another',
    columns: [
      personColumn('child', 'Children Name', 'case.children', { required: true }),
      text('arrangement', 'Sleeping Arrangement', { maxLength: 300 }),
      text('location', 'Sleeping Location / Address', { maxLength: 300 }),
    ],
  },
  {
    key: 'householdMembers',
    label: 'HOUSEHOLD MEMBERS',
    type: 'grid',
    addLabel: 'Add Another',
    columns: [
      personColumn('person', 'Name', 'case.persons', { required: true }),
      fromPerson('age', 'Age', 'person', 'age', true),
      fromPerson('relationship', 'Relationship', 'person', 'relationship', true),
    ],
  },
];

const FINDINGS: readonly FieldDefinition[] = [
  area('summary', 'SUMMARY OF FINDINGS (include problems identified)'),
  area('remedyPlan', 'PLAN FOR REMEDYING PROBLEMS (include follow-up needed)'),
  note('inventoryHeading', 'INVENTORY RESULTS'),
  radio('inventoryResult', 'Inventory Setting', 'home-inventory-result', {
    required: true,
    requiredMessage: 'Please select Inventory Setting',
  }),
  { key: 'reassessDays', label: 'No. of Days For Reassess', type: 'number', min: 1, max: 365 },
  {
    key: 'followUp',
    label: 'Follow-up',
    type: 'decision',
    codeTable: 'assessment-follow-up',
    decision: { table: 'assessment.home-health-follow-up', output: 'followUp', manual: [] },
  },
  note(
    'inspectionNote',
    'Note:',
    'THIS ASSESSMENT IS NOT A FORMAL HOUSING INSPECTION. IT IS BASED ON A VISUAL APPRAISAL TO DETERMINE READILY APPARENT PROBLEMS.',
  ),
];

const SIGN_OFF: readonly FieldDefinition[] = [
  prefilled('workerName', 'WORKER NAME', 'user.name'),
  {
    key: 'completedAt',
    label: 'Assessment Completed Date Time',
    type: 'datetime',
    required: true,
    requiredMessage: 'Please select Assessment Completed Date Time',
  },
  { key: 'signedAt', label: 'Signed Date / Time', type: 'datetime' },
  { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
  submitForApproval({ required: true, requiredMessage: 'Please select Submit for Approval' }),
  area('caseworkerComments', 'Caseworker Comments'),
];

export const HOME_HEALTH_REPORT: FormDefinition = {
  key: 'assessment.home-health',
  version: 1,
  facts: { reassessGiven: { filled: 'reassessDays' } },
  sections: [
    { key: 'caretakerHome', label: 'Caretaker and home', fields: CARETAKER },
    {
      key: 'sanitation',
      label: 'BASIC HEALTH/SANITATION',
      fields: [
        ...SANITATION_ITEMS.map(([key, label]) => yesNoReq(key, label, { requiredMessage: REQUIRED })),
        text('sanitationOtherSpecify', 'Other (Specify)', { visibleWhen: onYes('sanitationOther') }),
      ],
    },
    { key: 'findings', label: 'Findings', fields: FINDINGS },
    { key: 'signOff', label: 'Sign-off', approval: true, fields: SIGN_OFF },
  ],
};

/**
 * A reassessment interval raises "Home health reassessment due" on approval; `dueDaysAnswer` names
 * the answer that holds the number of days (the follow-up's due date is the approval day plus N).
 */
export const HOME_HEALTH_FOLLOW_UP: DecisionTable = {
  key: 'assessment.home-health-follow-up',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['reassessGiven'],
  outputs: ['followUp', 'dueDaysAnswer'],
  rules: [
    {
      id: 'reassess',
      when: [YES],
      then: { followUp: 'home-health-reassessment', dueDaysAnswer: 'reassessDays' },
    },
    { id: 'none', when: [ANY], then: { followUp: 'none', dueDaysAnswer: '' } },
  ],
};
