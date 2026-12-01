import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { initiatedNow, prefilled } from './assessments-common.js';
import {
  area,
  areaReq,
  check,
  date,
  filledFrom,
  note,
  onNo,
  onYes,
  radio,
  REQUIRED,
  select,
  shown,
  text,
  yesNo,
  yesNoCell,
} from './assessments-placement-common.js';
import { PLACEMENT_REQUEST_STEPS_1_TO_4 } from './assessments-placement-request-steps.js';

/**
 * Increment 209 Part 2 (docs/briefs/instruments/209.md): the Placement Request (catalogue template
 * `placement-request-attachment-a`), a 7-step stepper. Steps 1–4 are Part I (steps file), 5–6 Part II
 * "Youth Functioning", 7 the recommendations, the least-restrictive justification, the FTDM
 * certification, the authorised signatures and the documents (filed on the case). The medications
 * grid starts from the person profile's medications (204 context rows `medications`).
 */

const LEGAL_ROWS: readonly [string, string][] = [
  ['legalJuvenileJustice', 'Juvenile Justice Involved'],
  ['legalGang', 'Gang Involved'],
  ['legalMonitoring', 'Electronic monitoring'],
  ['legalCommitted', 'Juvenile Justice Committed/Co-Committed'],
];

const EDUCATION: readonly FieldDefinition[] = [
  note('partTwo', 'Part II: Youth Functioning (Please attach any relevant information)'),
  yesNo('attendingProgram', 'Attending an educational or vocational program?'),
  date('lastAttendedOn', 'If No, the date last attended', { visibleWhen: onNo('attendingProgram') }),
  select('highestGrade', 'Highest Grade Completed', 'education-level'),
  text('schoolName', 'Name of Current School/Alternative School'),
  select('gradeLevel', 'Grade Level', 'education-level'),
  yesNo('iep', 'IEP'),
  date('nextIepOn', 'Date of next IEP meeting', { visibleWhen: onYes('iep') }),
  text('parentSurrogate', 'Name of Parent Surrogate'),
  area('schoolRecommendations', 'School Recommendations, if any'),
  areaReq('schoolLast90Days', 'Describe how youth has been doing in school during last 90 days:'),
  note('employmentHeading', 'Employment'),
  yesNo('employed', 'Currently employed?'),
  text('employer', 'Employer', { visibleWhen: onYes('employed') }),
  {
    key: 'hoursPerWeek',
    label: 'Hours per week',
    type: 'number',
    min: 0,
    max: 80,
    visibleWhen: onYes('employed'),
  },
  area('vocationalTraining', 'Job readiness / vocational training'),
  note('legalHeading', 'Legal', 'Tick each that applies; its row asks for the court dates and charges.'),
  ...LEGAL_ROWS.map(([key, label]) => check(key, label)),
  {
    key: 'legal',
    label: 'Legal involvement',
    type: 'grid',
    rowsFrom: { fields: LEGAL_ROWS.map(([key]) => key), equals: true, label: 'Involvement' },
    columns: [
      text('courtDates', 'Upcoming Court Dates'),
      text('charges', 'Charges', { maxLength: 500 }),
      text('chargeStatus', 'Status of charges'),
    ],
  },
];

const MEDICAL: readonly FieldDefinition[] = [
  note(
    'medicalNote',
    'PHYSICAL – MEDICAL INFORMATION',
    '(e.g., chronic and acute conditions, such as asthma, allergies, diabetes, STDs, medical and physical disabilities, pregnancy, etc.)',
  ),
  {
    key: 'healthVisits',
    label: 'Health',
    type: 'grid',
    addLabel: 'Add',
    prefillRows: 'children',
    columns: [
      shown('name', 'Youth'),
      shown('healthSummary', 'Conditions (person profile)'),
      date('lastSeenOn', 'DATE LAST SEEN'),
      text('specialty', 'SPECIALTY'),
      text('provider', 'PROVIDER INFORMATION', { maxLength: 300 }),
    ],
  },
  note('mentalHeading', 'MENTAL & BEHAVIORAL HEALTH'),
  yesNo('therapist', 'Does the youth have a current therapist or counselor?'),
  text('therapistName', 'Name', { visibleWhen: onYes('therapist') }),
  date('therapistLastSeenOn', 'Date last seen', { visibleWhen: onYes('therapist') }),
  text('therapistPhone', 'Phone #', { maxLength: 30, visibleWhen: onYes('therapist') }),
  yesNo('pharmacyInsurance', 'Private Pharmacy Insurance'),
  area('treatmentReason', 'Reason for Treatment'),
  area('diagnosis', 'Current Diagnosis from Provider', { sensitivity: 'health' }),
  yesNo('cooperative', 'Is the youth cooperative with therapy?'),
  area('cooperativeExplain', 'If No, explain', {
    visibleWhen: onNo('cooperative'),
    requiredWhen: onNo('cooperative'),
    requiredMessage: 'Please explain',
  }),
  yesNo(
    'psychEvaluation',
    'Has the youth had a psychological evaluation within the last two (2) years? (attach it)',
  ),
  yesNo('medicationsPrescribed', 'Is the youth currently prescribed medications?'),
  note(
    'medicationsNote',
    'Note:',
    'The Medication information Autopopulate from the Person Profile/Health/Medication Including Psychotropic',
    { visibleWhen: onYes('medicationsPrescribed') },
  ),
  {
    key: 'medications',
    label: 'Medications',
    type: 'grid',
    addLabel: 'Add medication',
    prefillRows: 'medications',
    visibleWhen: onYes('medicationsPrescribed'),
    columns: [
      shown('youth', 'Youth'),
      text('medicationName', 'Medication Name', { required: true }),
      text('reason', 'Reason'),
      text('prescriber', 'Prescriber'),
      text('dose', 'Dose/Frequency'),
      yesNoCell('available', 'Medication is currently available'),
      yesNoCell('taking', 'Youth is taking'),
    ],
  },
  yesNo('outpatientBefore', 'Has the youth received outpatient therapy before?'),
  text('outpatientOutcome', 'Outcome', { visibleWhen: onYes('outpatientBefore') }),
  area('outpatientDescribe', 'Describe', { visibleWhen: onYes('outpatientBefore') }),
  yesNo('hospitalized', 'Has the youth ever been hospitalized for a mental health or psychiatric condition?'),
  {
    key: 'hospitalizations',
    label: 'Hospitalizations',
    type: 'grid',
    addLabel: 'Add',
    visibleWhen: onYes('hospitalized'),
    columns: [
      text('hospital', 'Hospital Name', { required: true }),
      date('admittedOn', 'Admission Date'),
      date('dischargedOn', 'Discharge Date'),
      text('dischargeDiagnosis', 'Discharge Diagnosis', { maxLength: 500 }),
    ],
  },
];

const RECOMMENDATIONS: readonly FieldDefinition[] = [
  note('recommendationsHeading', 'Recommendations'),
  area('decisions', "Decision(s) Made and why (Consider the youth's strengths and needs):"),
  area(
    'recommendedType',
    'Recommended Placement Type Needed and why. NOTE: If family is not in agreement, why were their preferences not recommended and what is the justification for the recommendation?',
  ),
  area(
    'siblingConsiderations',
    "If the child has a sibling in care, what considerations were made around placing the child with his/her siblings or was there any finding by the court that such placement is contrary to the child's best interest?",
  ),
  area(
    'healthGoals',
    "List Child or youth's specific short- and long-term mental and behavioral health goals:",
  ),
  area('serviceRecommendations', 'List Service Recommendations:'),
  yesNo(
    'agreement',
    'Are the youth, family members and identified caregiver(s) in agreement and willing to support this decision?',
  ),
  area(
    'interimPlan',
    "Describe your INTERIM PLAN for stabilizing the youth's current placement while awaiting the needed level of care:",
  ),
  yesNo('planSupported', 'Are BOTH the youth and current caregiver willing to support this plan?'),
  area('planNotSupported', 'IF NO, please explain:', { visibleWhen: onNo('planSupported') }),
  note(
    'lrpHeading',
    'Justification Of Least Restrictive Placement:',
    'When a non-family based setting placement is recommended (i.e., not kinship, regular foster care or treatment foster care), please provide the following additional information:',
  ),
  area(
    'lrpExploration',
    '1. Exploration of all other resources including kin/relatives, family foster home, and treatment foster home and the specific reasons they each were determined to be inappropriate:',
  ),
  area(
    'lrpNeed',
    '2. Facts that illustrate the child’s need for supervision and therapeutic intervention which cannot be provided in a family setting and why wraparound/support services are not available in the family setting or would not be enough to meet the needs of the child:',
  ),
  area(
    'lrpOptions',
    '3. All other supervision and service options that have been explored and an explanation of why it has been determined that these supervisory supports and services cannot be provided in a family setting:',
  ),
  area(
    'lrpFamilyMeeting',
    '4. Whether the recommendation for a non-family setting emanated from a family meeting and any information that supports that decision',
  ),
];

const CERTIFICATION: readonly FieldDefinition[] = [
  note(
    'certification',
    'Certification:',
    "I certify that a Family Team Decision Meeting was conducted on the date below (date of FTDM), which included the child's family and permanency team, and that I have made the following determination:",
  ),
  {
    key: 'ftdmSignedAt',
    label: 'FTDM Signed Date Time',
    type: 'datetime',
    required: true,
    requiredMessage: 'Please select FTDM Signed Date Time',
  },
  radio('ftdmDetermination', 'Determination', 'ftdm-determination', {
    required: true,
    requiredMessage: REQUIRED,
  }),
];

const SIGNATURES: readonly FieldDefinition[] = [
  note('signaturesHeading', 'AUTHORIZED SIGNATURES'),
  prefilled('localAgency', 'Local agency', 'case.ldss'),
  initiatedNow('initiatedAt', 'Assessment Initiated Date Time'),
  prefilled('workerName', "Worker's Name", 'user.name'),
  filledFrom('workerEmail', 'Workers email', 'worker.email'),
  prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
  filledFrom('supervisorEmail', 'Supervisor email', 'supervisor.email'),
  {
    key: 'caseworkerSignedAt',
    label: 'Caseworker Signed Date Time',
    type: 'datetime',
    required: true,
    requiredMessage: 'Please select Caseworker Signed Date Time',
  },
  { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
  areaReq('caseworkerComments', 'Caseworker Comments'),
  {
    key: 'documents',
    label: 'Documents',
    type: 'checklist',
    uploads: true,
    documents: [
      { key: 'supporting-documentation', label: 'Supporting documentation', required: false },
      {
        key: 'qrtp-documentation',
        label: 'QRTP supporting documentation (for the Qualified Individual)',
        required: false,
      },
    ],
  },
];

export const PLACEMENT_REQUEST: FormDefinition = {
  key: 'assessment.placement-request',
  version: 1,
  stepper: true,
  sections: [
    ...PLACEMENT_REQUEST_STEPS_1_TO_4,
    { key: 'education', label: 'EDUCATION & VOCATION', icon: 'school', fields: EDUCATION },
    { key: 'medical', label: 'PHYSICAL – MEDICAL INFORMATION', icon: 'medical_services', fields: MEDICAL },
    {
      key: 'recommendations',
      label: 'PLACEMENT & SERVICES RECOMMENDATIONS',
      icon: 'verified_user',
      approval: true,
      fields: [...RECOMMENDATIONS, ...CERTIFICATION, ...SIGNATURES],
    },
  ],
};
