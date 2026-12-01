import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import {
  ANY,
  area,
  areaReq,
  check,
  date,
  filledFrom,
  fromPerson,
  note,
  onYes,
  personColumn,
  select,
  shown,
  submitForApproval,
  text,
  ticked,
  YES,
  yesNoCell,
  yesNoReq,
} from './assessments-placement-common.js';

/**
 * Increment 209 Part 1 (docs/briefs/instruments/209.md): the FACILITATED MEETING REFERRAL FORM, a
 * stepper: Family and Youth Information, Family Access / Meeting Needs, Approvals / Signatures.
 * Pre-filled from the increment 204 context (the requestor's contact, the children's placement,
 * program assignments, permanency plan and legal custody). Choosing Placement Change/Stability or
 * QRTP shows the alert and decides the save follow-up `placement-request` (rules are data:
 * `assessment.meeting-referral-follow-up`). On the supervisor's Accepted, "Assign to Facilitator"
 * (owner decision Q3) is offered by `assessment.accept-assignment` (assessments-instruments-209-210.ts).
 */

const CHILDREN = 'children';

const REFERRAL: readonly FieldDefinition[] = [
  date('referralOn', 'Date of Referral', {
    prefill: 'today',
    required: true,
    requiredMessage: 'Please select Date of Referral',
  }),
  prefilled('requestor', 'Requestor', 'user.name'),
  filledFrom('requestorPhone', 'Requestor Contact Information: Phone', 'worker.phone', { maxLength: 30 }),
  filledFrom('requestorEmail', 'Requestor Contact Information: Email', 'worker.email'),
  {
    key: 'youth',
    label: 'Address Where Youth is Currently:',
    type: 'grid',
    addLabel: 'Add child',
    minRows: 1,
    prefillRows: CHILDREN,
    requiredMessage: "Please add the child's name",
    columns: [
      personColumn('personId', "Child's Name", 'case.children', { required: true, subject: true }),
      fromPerson('clientId', 'Person ID', 'personId', 'clientId'),
      fromPerson('dob', 'DOB', 'personId', 'dob'),
      fromPerson('address', 'Residing', 'personId', 'address', true),
    ],
  },
  {
    key: 'caregivers',
    label: 'Current Caregiver(s)',
    type: 'grid',
    addLabel: 'Add caregiver',
    columns: [
      personColumn('caregiver', 'Current Caregiver(s)', 'case.persons', { required: true }),
      fromPerson('contact', 'Current Caregiver(s) Contact Information', 'caregiver', 'address', true),
      fromPerson('phone', 'Phone #', 'caregiver', 'phone', true),
    ],
  },
  {
    key: 'currentPlacement',
    label: 'Current Placement',
    type: 'grid',
    prefillRows: CHILDREN,
    columns: [
      shown('name', 'Child'),
      shown('placementSetting', 'Current Placement Type'),
      shown('placement', 'Placement provider name'),
      shown('providerId', 'Provider ID'),
      shown('placementAddress', 'Placement Address'),
      shown('placementStart', 'Start Date'),
      shown('livingArrangement', 'Living Arrangement Type'),
    ],
  },
  {
    key: 'resourceParents',
    label: 'Resource Parent(s)',
    type: 'grid',
    addLabel: 'Add resource parent',
    prefillRows: CHILDREN,
    columns: [
      text('placement', 'Resource Parent(s)', { maxLength: 300 }),
      text('placementAddress', 'Resource Parent(s) Contact Information', { maxLength: 300 }),
    ],
  },
  note('consideredHeading', 'May be Considered at Facilitated Meeting'),
  {
    key: 'consideredPlacementTypes',
    label: 'Placement Type',
    type: 'multiselect',
    codeTable: 'meeting-placement-type',
  },
  select('consideredLivingArrangement', 'Living Arrangement Type', 'living-arrangement-type'),
];

const PARENTS: FieldDefinition = {
  key: 'parents',
  label: 'Parent Information',
  type: 'grid',
  addLabel: 'ADD',
  columns: [
    personColumn('parent', 'Parent(s) Name', 'case.persons', { required: true }),
    fromPerson('address', 'Address', 'parent', 'address', true),
    fromPerson('phone', 'Phone', 'parent', 'phone', true),
    text('email', 'Email'),
    check('contactHome', 'Preferred Contact Method: Home'),
    check('contactCell', 'Preferred Contact Method: Cell'),
    check('contactEmail', 'Preferred Contact Method: Email'),
    check('contactWork', 'Preferred Contact Method: Work'),
    check('contactText', 'Preferred Contact Method: Text'),
  ],
};

/** Read-only grids from the 204 context: one row per child on the case. */
const CARE_GRIDS: readonly FieldDefinition[] = [
  {
    key: 'programAssignments',
    label: 'Program Assignments',
    type: 'grid',
    prefillRows: CHILDREN,
    columns: [
      shown('name', 'Child'),
      shown('program', 'Program Area'),
      shown('programStart', 'Start Date'),
      shown('subProgram', 'Sub Program Area'),
    ],
  },
  {
    key: 'permanencyPlans',
    label: 'PERMANENCY PLAN',
    type: 'grid',
    prefillRows: CHILDREN,
    columns: [
      shown('name', 'Child'),
      shown('permanencyPlan', 'Primary Permanency Plan'),
      shown('permanencyPlanOn', 'Plan Established Date'),
      shown('concurrentGoal', 'Concurrent Permanency Plan'),
    ],
  },
  {
    key: 'legalCustody',
    label: 'LEGAL CUSTODY',
    type: 'grid',
    prefillRows: CHILDREN,
    columns: [shown('name', 'Child'), shown('custody', 'Legal Custody'), shown('custodyStart', 'Start Date')],
  },
];

const SUPPORTS: readonly FieldDefinition[] = [
  yesNoReq('orderControllingConduct', 'Order Controlling Conduct'),
  yesNoReq('orderProtectiveSupervision', 'Order of Protective Supervision'),
  note(
    'supportsNote',
    'Supportive Relationships/Resources',
    'If any needed participants are not listed below, please add them under Person profile / In Household / Other or Collateral.',
  ),
  {
    key: 'supports',
    label: 'Supportive Relationships/Resources',
    type: 'grid',
    addLabel: 'Add',
    columns: [
      personColumn('person', 'Name', 'case.persons', { required: true }),
      fromPerson(
        'relationship',
        'Relationship To Child, Youth, And/Or Family',
        'person',
        'relationship',
        true,
      ),
      fromPerson('address', 'Address', 'person', 'address', true),
      fromPerson('phone', 'Phone #', 'person', 'phone', true),
      text('email', 'E-Mail'),
      yesNoCell('critical', 'Family has indicated that attendance is Critical'),
      yesNoCell('contacted', 'Has Worker Made Contact?'),
    ],
  },
];

/** "Type of Facilitated Meeting:*" — the FTDM key decision points show under their box. */
const FTDM_POINTS: readonly [string, string][] = [
  ['kdEmergentSeparation', 'Emergent separation of child from family'],
  ['kdConsideredSeparation', 'Considered Separation of Child from Family'],
  ['kdPlacementChange', 'Placement Change/Stability'],
  ['kdPermanencyChange', 'Recommendations for Permanency Change'],
];
const MEETING_TYPES: readonly [string, string][] = [
  ['mtQrtp', 'QRTP (Qualified Residential Treatment Placement)'],
  ['mtVoluntaryPlacement', 'Voluntary Placement Assessments'],
  ['mtPermanencyPlanning', 'Permanency Planning'],
  ['mtYtp', 'YTP'],
  ['mtFamilyMeeting', 'Facilitated Family Meeting'],
];
/** The rule's fact: Placement Change/Stability or QRTP chosen. */
export const PLACEMENT_REQUEST_NEEDED = { anyOf: ['kdPlacementChange', 'mtQrtp'], equals: true } as const;

const MEETING_NEEDS: readonly FieldDefinition[] = [
  areaReq(
    'purpose',
    "1. What is the family's understanding of the purpose? (List harm or danger statement here)",
  ),
  yesNoReq(
    'parentsInFacility',
    '2. Please indicate if parent(s) are residing/committed to a facility of any kind: (State hospital or mental health facility; prison; juvenile justice facility; nursing home; etc.)',
  ),
  yesNoReq(
    'writNeeded',
    '3. Is a writ needed or any other specific steps taken in order to have parent(s) participate?',
  ),
  areaReq('preferredLocation', "4. Family's preferred location of meeting:"),
  note('preferredTimesHeading', "5. List Family's preferred dates and times for meeting:"),
  { key: 'option1', label: 'Option-1', type: 'datetime' },
  { key: 'option2', label: 'Option-2', type: 'datetime' },
  { key: 'option3', label: 'Option-3', type: 'datetime' },
  area('preferredTimesComments', 'Comments'),
  {
    key: 'priorMeetings',
    label: '6. Prior Facilitated OR Family Team Decision Meeting(s)',
    type: 'grid',
    // Read-only: no meeting record feeds it yet (open question Q-209-4); empty reads "None".
    columns: [
      shown('meetingType', 'Meeting Type'),
      shown('date', 'Date'),
      shown('time', 'Time'),
      shown('location', 'Location'),
      shown('virtual', 'Virtual'),
      shown('inPerson', 'In Person'),
      shown('participants', 'Participants'),
    ],
  },
  yesNoReq('specialNeeds', '7. Special Needs / Risk Factors (For Facilitated Meeting)'),
  areaReq('specialNeedsDetails', 'Special Needs / Risk Factors details', {
    visibleWhen: onYes('specialNeeds'),
    required: false,
    requiredWhen: onYes('specialNeeds'),
  }),
  note('meetingTypeHeading', '8. Type of Facilitated Meeting: (required)'),
  // Demo validation, video 9 (B-6, the video's star): at least one meeting type, and a key decision
  // point once the Family Team Decision Meeting is ticked (the first box of each group carries it).
  check('mtFtdm', 'Family Team Decision Meeting - Please select key decision point', {
    required: true,
    requiredUnless: MEETING_TYPES.map(([key]) => key),
    requiredMessage: 'Please select at least one Type of Facilitated Meeting',
  }),
  ...FTDM_POINTS.map(([key, label], i) =>
    check(key, label, {
      visibleWhen: ticked('mtFtdm'),
      indent: true,
      ...(i === 0
        ? {
            requiredWhen: ticked('mtFtdm'),
            requiredUnless: FTDM_POINTS.slice(1).map(([k]) => k),
            requiredMessage: 'Please select the key decision point of the Family Team Decision Meeting',
          }
        : {}),
    }),
  ),
  ...MEETING_TYPES.map(([key, label]) => check(key, label)),
  note('placementRequestAlert', 'Alert:', 'The Worker must complete Placement Request if Applicable.', {
    visibleWhen: PLACEMENT_REQUEST_NEEDED,
  }),
  {
    key: 'followUp',
    label: 'Follow-up',
    type: 'decision',
    codeTable: 'assessment-save-follow-up',
    decision: { table: 'assessment.meeting-referral-follow-up', output: 'followUp', manual: [] },
  },
];

const SIGNATURES: readonly FieldDefinition[] = [
  note('workerHeading', 'Worker'),
  prefilled('localAgency', 'Local agency', 'case.ldss'),
  prefilled('workerName', 'Workers Name', 'user.name'),
  prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
  submitForApproval(),
  { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
  area('caseworkerComments', 'Caseworker Comments'),
  {
    key: 'completedAt',
    label: 'Facilitator Meeting Assessment Completion Date Time',
    type: 'datetime',
    required: true,
    requiredMessage: 'Please select Facilitator Meeting Assessment Completion Date Time',
  },
];

export const FACILITATED_MEETING_REFERRAL: FormDefinition = {
  key: 'assessment.meeting-referral',
  // v2 (demo validation, video 9): at least one meeting type and its key decision point are required.
  version: 2,
  stepper: true,
  facts: { placementRequestNeeded: PLACEMENT_REQUEST_NEEDED },
  sections: [
    {
      key: 'familyYouth',
      label: 'Family and Youth Information',
      icon: 'groups',
      fields: [
        note('title', 'FACILITATED MEETING REFERRAL FORM'),
        ...REFERRAL,
        PARENTS,
        ...CARE_GRIDS,
        ...SUPPORTS,
      ],
    },
    { key: 'meetingNeeds', label: 'Family Access / Meeting Needs', icon: 'event', fields: MEETING_NEEDS },
    {
      key: 'approval',
      label: 'Approvals / Signatures',
      icon: 'verified_user',
      approval: true,
      fields: SIGNATURES,
    },
  ],
};

/** Placement Change/Stability or QRTP: the worker must complete a Placement Request (raised on save). */
export const MEETING_REFERRAL_FOLLOW_UP: DecisionTable = {
  key: 'assessment.meeting-referral-follow-up',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['placementRequestNeeded'],
  outputs: ['followUp'],
  rules: [
    { id: 'placement-request', when: [YES], then: { followUp: 'placement-request' } },
    { id: 'none', when: [ANY], then: { followUp: 'none' } },
  ],
};
