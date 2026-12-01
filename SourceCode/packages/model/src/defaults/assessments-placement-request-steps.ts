import type { FieldDefinition, SectionDefinition } from '@ccwis/engine-forms';
import {
  area,
  areaReq,
  check,
  date,
  filledFrom,
  fromPerson,
  note,
  onYes,
  personColumn,
  radio,
  REQUIRED,
  select,
  text,
  ticked,
  yesNo,
  yesNoCell,
} from './assessments-placement-common.js';

/**
 * Increment 209 Part 2 (docs/briefs/instruments/209.md): the Placement Request, steps 1–4 (Part I:
 * Background and Demographic Information). Fields are pre-filled from the person record through the
 * increment 204 context; the worker may change them.
 */

const SUBTITLE =
  '(To be completed by Caseworker and Approved by Supervisor. If requesting a QRTP placement, submit this COMPLETED DOCUMENT with required supporting documentation to the Qualified Individual/QI)';

const SPECIAL: readonly [string, string][] = [
  ['scHearingImpaired', 'Hearing Impaired'],
  ['scLgbtq', 'LGBTQ'],
  ['scDdIq', 'DD/IQ'],
  ['scSubstanceAbuse', 'Substance Abuse'],
  ['scDv', 'DV'],
  ['scTrafficking', 'Trafficking Victim'],
  ['scSexualAbuseVictim', 'Sexual Abuse Victim'],
  ['scSexualAbuseOffender', 'Sexual Abuse Offender'],
  ['scPregnantParenting', 'Pregnant & Parenting'],
  ['scOther', 'Other issues'],
];

const YOUTH: readonly FieldDefinition[] = [
  note('partOne', 'Part I: Background and Demographic Information'),
  note('subtitle', 'Placement Request', SUBTITLE),
  // The opening "Confirm" (209.md): one required answer, so the form cannot be sent unconfirmed.
  radio(
    'personsVerified',
    'Prior to completion of this form, please verify that all information in the Persons tab has been completed',
    'persons-verified',
    { required: true, requiredMessage: 'Please confirm that the Persons tab has been completed' },
  ),
  {
    key: 'youth',
    label: "Youth's Name",
    type: 'grid',
    addLabel: 'Select Youth name',
    minRows: 1,
    requiredMessage: 'Please Select Youth name',
    columns: [
      personColumn('personId', 'Select Youth name', 'case.children', { required: true, subject: true }),
      fromPerson('clientId', 'Person ID', 'personId', 'clientId'),
      fromPerson('dob', 'DOB', 'personId', 'dob'),
      fromPerson('age', 'Age', 'personId', 'age'),
      select('gender', 'Gender', 'sex'),
    ],
  },
  radio('pronoun', 'Pronoun', 'youth-pronoun'),
  text('pronounOther', 'Other-Please Specify', { visibleWhen: { field: 'pronoun', equals: 'other' } }),
  text('weight', 'Weight', { maxLength: 20 }),
  text('height', 'Height', { maxLength: 20 }),
  select('race', 'Race', 'race'),
  select('ethnicity', 'Ethnicity', 'ethnicity'),
  select('preferredLanguage', 'Preferred Language', 'language'),
  select('legalStatus', 'Legal Status', 'legal-custody'),
  select('permanencyGoal', 'If in care, Permanency goals', 'permanency-goal'),
  yesNo('usCitizen', 'Is a US Citizen'),
  select('primaryCitizenship', 'Primary Citizen of', 'country'),
  select('secondaryCitizenship', 'Secondary Citizen', 'country'),
  text('nationality', 'Nationality'),
  text('alienStatus', 'Alien Status'),
  text('alienRegistration', 'Alien Registration #', { maxLength: 30, sensitivity: 'pii' }),
  radio('icwaStatus', 'ICWA Status', 'yes-no-unknown'),
  select('tribalAffiliation', 'Tribal Affiliation', 'tribe'),
  radio('tribalMembership', 'if yes, current member or eligible for status?', 'tribal-membership-status', {
    visibleWhen: onYes('icwaStatus'),
  }),
  note('specialHeading', 'Special Considerations'),
  ...SPECIAL.map(([key, label]) => check(key, label, { sensitivity: 'health' })),
  text('scOtherIssues', 'Other issues (specify)', { visibleWhen: ticked('scOther') }),
  note('livingHeading', 'YOUTH LIVING SITUATION'),
  radio('livingSituation', 'Where is youth currently living?', 'youth-living-situation'),
  date('currentPlacementOn', 'Current Placement date'),
  date('firstEnteredCareOn', 'Date First Entered Care'),
  {
    key: 'guardians',
    label: 'Parent/Legal Guardian',
    type: 'grid',
    addLabel: 'Add',
    columns: [
      personColumn('person', 'Name of Parent/Legal Guardian', 'case.persons', { required: true }),
      fromPerson('relationship', 'Relationship to Youth', 'person', 'relationship', true),
      fromPerson('address', 'Address', 'person', 'address', true),
      fromPerson('phone', 'Phone #', 'person', 'phone', true),
    ],
  },
  area(
    'priorHistory',
    'Describe any prior agency History/Services (Include dates and reasons for involvement):',
  ),
];

const REQUEST: readonly FieldDefinition[] = [
  date('requestOn', 'Date of Request', { prefill: 'today' }),
  date('neededOn', 'Date Placement Needed'),
  yesNo('emergency', 'Emergency Placement'),
  filledFrom('referringWorker', 'Referring Worker Name', 'worker.name'),
  filledFrom('referringPhone', 'Referring Worker Phone #', 'worker.phone', { maxLength: 30 }),
  filledFrom('referringEmail', 'Referring Worker Email', 'worker.email'),
  filledFrom('requestSupervisorName', 'Supervisor Name', 'supervisor.name'),
  filledFrom('requestSupervisorPhone', 'Supervisor Phone #', 'supervisor.phone', { maxLength: 30 }),
  filledFrom('requestSupervisorEmail', 'Supervisor Email', 'supervisor.email'),
  select('familyTeamMeetingStatus', 'Family Team Meeting Status', 'family-team-meeting-status'),
  date('ftdmScheduledOn', 'Date FTDM scheduled to occur?'),
  select('placementTypeRequested', 'Type of Placement Requested (Level of Care)', 'placement-setting'),
  date('lastTeamMeetingOn', 'Date of Last Family Team Meeting (e.g. FTDM) if applicable'),
  note(
    'nonCommittedNote',
    'Note:',
    'Please attach any applicable identifying information on non-committed youth to the documents tab.',
  ),
  note('reasonHeading', 'REASON FOR PLACEMENT OR CHANGE IN PLACEMENT'),
  areaReq('reason', 'Enter the reason for seeking a placement or placement change at this time:'),
  radio(
    'caregiverInvolved',
    'Is current caregiver able/willing to keep involved with the youth?',
    'yes-no-na',
  ),
  area(
    'caregiverInvolvedHow',
    'IF YES, clarify whether for phone contact, visitation, participation in treatment, and/or as resource for return post congregate care stay.',
    { visibleWhen: onYes('caregiverInvolved') },
  ),
  note('cansHeading', 'Review Youth Functioning - CANS (Section II)'),
  areaReq(
    'cansReview',
    'Discuss the current identified strengths and needs. Is the team in agreement with the scoring? What services or actions are needed?',
  ),
  note('currentPlacementHeading', 'CURRENT PLACEMENT INFORMATION'),
  areaReq('youthFeelings', "Describe the youth's feelings/perceptions about the change in living situation:"),
  areaReq(
    'youthAttitude',
    "Describe the youth's attitude toward, and/or involvement in, the placement being proposed:",
  ),
  areaReq(
    'parentAttitude',
    "Describe the parent's attitude toward the placement being proposed and willingness for continuing involvement:",
  ),
  areaReq('familyInvolvement', "Describe family of origin's involvement with the youth:"),
  areaReq('visitationPlan', 'Describe the current visitation plan:'),
];

/** Step 3: ticking a document shows its status (Completed / Pending / Not Applicable). */
export const REQUIRED_DOCUMENTS: readonly [string, string][] = [
  ['docCans', 'CANS Assessment (most recent)'],
  ['docPsychosocial', 'Psychosocial History'],
  ['docPlacementHistory', "Youth's Placement History, if applicable"],
  ['docPsychEvaluation', 'Psychological Evaluations (most recent) – if one has been done'],
  ['docSchool', 'School records (e.g., IEP, etc.)'],
  ['docTreatment', 'Treatment reports (any treatment plans/reports not indicated above)'],
  ['docCounseling', 'Counseling or therapy report, most recent – if applicable'],
  ['docPsychiatric', 'Psychiatric Assessment with treatment plan (most recent)'],
  ['docHospitalDischarge', 'Hospital Discharge Reports (within last 12 months)'],
  ['docCertificateOfNeed', 'Certificate of Need – include medical (for RTC referrals)'],
  ['docOthers', 'Others (Please Specify)'],
];

const documentRow = ([key, label]: readonly [string, string]): FieldDefinition[] => [
  check(key, label),
  radio(
    `${key}Status`,
    `${label}: status`,
    key === 'docSchool' ? 'school-record-status' : 'placement-document-status',
    {
      visibleWhen: ticked(key),
      requiredWhen: ticked(key),
      requiredMessage: REQUIRED,
      indent: true,
    },
  ),
];

const DOCUMENTS: readonly FieldDefinition[] = [
  note(
    'documentsHeading',
    'REQUIRED DOCUMENTS TO SUPPORT PLACEMENT REQUEST',
    '(Please Attach All Required Documents To The Documents Tab – Clarify If PENDING)',
  ),
  ...REQUIRED_DOCUMENTS.flatMap(documentRow),
  text('docOthersSpecify', 'Others (Please Specify)', { visibleWhen: ticked('docOthers') }),
];

const contactColumns = (invite = true): FieldDefinition[] => [
  text('address', 'Address', { maxLength: 300 }),
  text('phone', 'Phone #', { maxLength: 30 }),
  ...(invite ? [yesNoCell('invite', 'Invite to Team Meeting')] : []),
];

const FAMILY: readonly FieldDefinition[] = [
  {
    key: 'family',
    label: "YOUTH'S FAMILY COMPOSITION",
    type: 'grid',
    addLabel: 'ADD OTHERS (EG: SPOUSE/PARTNER)',
    columns: [
      select('role', 'Family member', 'family-composition-role', { required: true }),
      personColumn('person', 'Name', 'case.persons', { required: true }),
      fromPerson('clientId', 'Person ID', 'person', 'clientId'),
      fromPerson('phone', 'Phone #', 'person', 'phone', true),
      fromPerson('address', 'Address', 'person', 'address', true),
    ],
  },
  {
    key: 'siblings',
    label: "YOUTH'S SIBLING",
    type: 'grid',
    addLabel: 'Add sibling',
    columns: [
      personColumn('sibling', "Sibling's name", 'case.persons', { required: true }),
      fromPerson('dob', 'DOB', 'sibling', 'dob'),
      text('livingWith', 'Who is Sibling Living With Currently?'),
      yesNoCell('considerTogether', 'Consider Placement with Sibling?'),
      yesNoCell('invite', 'Invite to Team Meeting (e.g. FTDM, QRTP Planning Meeting)'),
      fromPerson('address', 'Address', 'sibling', 'address', true),
      fromPerson('phone', 'Phone #', 'sibling', 'phone', true),
    ],
  },
  {
    key: 'naturalSupports',
    label: 'OTHER RELATIVES/FRIENDS/NATURAL SUPPORTS (List Once For All Children)',
    type: 'grid',
    addLabel: 'Add',
    columns: [
      text('name', 'Name', { required: true }),
      text('relationship', 'Relationship to Youth'),
      ...contactColumns(),
      yesNoCell('transport', 'Transport Needed?'),
    ],
  },
  {
    key: 'interestedParties',
    label:
      "OTHER INTERESTED PARTIES (Including But Not Limited To: School, Therapist, Child's Attorney, Juvenile Justice Worker, CASA, Etc.)",
    type: 'grid',
    addLabel: 'Add',
    columns: [
      text('name', 'Name', { required: true }),
      text('relationship', 'Relationship'),
      ...contactColumns(),
    ],
  },
];

export const PLACEMENT_REQUEST_STEPS_1_TO_4: readonly SectionDefinition[] = [
  { key: 'youthInformation', label: 'Youth Information', icon: 'person', fields: YOUTH },
  { key: 'requestInformation', label: 'PLACEMENT REQUEST INFORMATION', icon: 'list', fields: REQUEST },
  {
    key: 'requiredDocuments',
    label: 'REQUIRED DOCUMENTS TO SUPPORT PLACEMENT REQUEST',
    icon: 'folder',
    fields: DOCUMENTS,
  },
  { key: 'familyComposition', label: "YOUTH'S FAMILY COMPOSITION", icon: 'people', fields: FAMILY },
];
