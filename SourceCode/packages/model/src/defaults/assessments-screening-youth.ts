import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import { type CodeTableDefault, say, yesNo } from './assessments-screening.js';

/**
 * Increment 206 (docs/briefs/instruments/206.md B and C): the Youth Trafficking Indicators Screen
 * (reference "Quick Youth Indicators for Trafficking") and the Transition to Adulthood Exit Survey,
 * in the reference wording (owner decision Q5). The video's Client ID is shown as "Person ID" (Q8).
 */

/** B-14 items 1–4, answered Yes / No / Skip. */
const QYIT_QUESTIONS: readonly string[] = [
  'It is not uncommon for young people to stay in work situations that are risky or even dangerous, simply because they have no other options. Have you ever worked, or done other things, in a place that made you feel scared or unsafe?',
  'Sometimes people are prevented from leaving an unfair or unsafe work situation by their employers. Have you ever been afraid to leave or quit a work situation due to fears of violence or threats of harm to yourself or your family?',
  'Sometimes young people who are homeless or who have difficulties with their families have very few options to survive or fulfill their basic needs, such as food and shelter. Have you ever received anything in exchange for sex (e.g. a place to stay, gifts, or food)?',
  "Sometimes employers don't want people to know about the kind of work they have young employees doing. To protect themselves, they ask their employees to lie about the kind of work they are involved in. Have you ever worked for someone who asked you to lie while speaking to others about the work you do?",
];
export const QYIT_ITEMS = QYIT_QUESTIONS.map((_, i) => `item${i + 1}`);

/**
 * "As a result of the screening, is a referral for additional services required?": Yes when any of
 * items 1–4 is Yes, else No; the worker may choose either (the rule gives the default).
 */
export const QYIT_REFERRAL: DecisionTable = {
  key: 'assessment.qyit-referral',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['anyYes'],
  outputs: ['referral'],
  rules: [
    { id: 'any-yes', when: [{ eq: true }], then: { referral: 'yes' } },
    { id: 'none', when: [{ any: true }], then: { referral: 'no' } },
  ],
};

/** B-14 Youth Trafficking Indicators Screen; approval follows the shared lifecycle. */
export const QYIT: FormDefinition = {
  key: 'assessment.qyit',
  version: 3,
  stepper: true,
  facts: { anyYes: { anyOf: QYIT_ITEMS, equals: 'yes' } },
  sections: [
    {
      key: 'youth',
      label: 'Youth',
      icon: 'person',
      required: true,
      repeat: {
        persons: 'case.children',
        personLabel: 'Child Name',
        addLabel: 'Add the youth',
        minRows: 1,
      },
      fields: [
        { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'person', attribute: 'age' } },
        {
          key: 'personId',
          label: 'Person ID',
          type: 'text',
          fillFrom: { column: 'person', attribute: 'clientId' },
        },
      ],
    },
    {
      key: 'indicators',
      label: 'Indicators',
      icon: 'flag',
      fields: [
        { key: 'refused', label: 'Youth refused to participate in the assessment', type: 'checkbox' },
        ...QYIT_QUESTIONS.map((label, i): FieldDefinition => ({
          key: QYIT_ITEMS[i]!,
          label: `${i + 1}. ${label}`,
          type: 'radio',
          codeTable: 'yes-no-skip',
          requiredWhen: { field: 'refused', equals: false },
          requiredMessage: `Please answer question ${i + 1}`,
        })),
      ],
    },
    {
      key: 'referral',
      label: 'Referral',
      icon: 'directions',
      fields: [
        {
          key: 'referralRequired',
          label: 'As a result of the screening, is a referral for additional services required?',
          type: 'decision',
          codeTable: 'yes-no',
          decision: { table: QYIT_REFERRAL.key, output: 'referral', manual: ['yes', 'no'] },
        },
        say('documentsNote', 'Documents', 'Upload any applicable documents to the Documents tab.'),
        {
          key: 'documents',
          label: 'Applicable documents',
          type: 'checklist',
          uploads: true,
          documents: [{ key: 'supporting', label: 'Supporting document' }],
        },
        { key: 'referralTo', label: 'Referral', type: 'select', codeTable: 'qyit-referral' },
      ],
    },
    {
      key: 'approval',
      label: 'Sign-off',
      icon: 'verified_user',
      approval: true,
      fields: [
        prefilled('workerName', 'Workers Name', 'user.name'),
        prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
        {
          key: 'completedAt',
          label: 'Assessment completion date',
          type: 'datetime',
          required: true,
          requiredMessage: 'Please select Assessment completion date',
        },
        { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
        { key: 'caseworkerSignedOn', label: 'Case Worker Signature date', type: 'date' },
        { key: 'caseworkerComments', label: 'Case Worker Comments', type: 'textarea', maxLength: 4000 },
      ],
    },
  ],
};

/** B-15: who may take the survey ("Only Yes shows the questions"). */
const ELIGIBLE = { field: 'eligible', equals: 'yes' } as const;
const ask = (key: string, label: string, required = true): FieldDefinition => ({
  ...yesNo(key, label, false),
  visibleWhen: ELIGIBLE,
  ...(required ? { required: true } : {}),
});

/** Item 19, "I have received the following materials": one Yes/No per material. */
const MATERIALS: readonly (readonly [string, string])[] = [
  ['birthCertificate', 'Birth Certificate'],
  ['educationRecords', 'Education Records'],
  ['placementHistory', 'Placement History'],
  ['medicalRecords', 'Medical Records'],
  ['relativeAddress', 'Last Known Address of a Relative(s)'],
  ['benefitsBrochure', 'Annual Notice of Benefits Brochure'],
  ['socialSecurityCard', 'Social Security Card'],
  ['creditReportCopy', 'Credit Report'],
];

/**
 * B-15 Transition to Adulthood Exit Survey: no approval (catalogue `noApproval`: Completed on save).
 * The jurisdiction is chosen from the agency's county-level organisation units (host list
 * `org.counties`, checked on the server too); only an eligible youth answers the questions.
 */
export const EXIT_SURVEY: FormDefinition = {
  key: 'assessment.ready-by-21-exit-survey',
  version: 3,
  stepper: true,
  sections: [
    {
      key: 'survey',
      label: 'Survey details',
      icon: 'info',
      fields: [
        say(
          'intro',
          'Exit survey',
          'Exit survey data is a secure, on-line database that is used to help the agency improve services to youth.',
        ),
        {
          key: 'jurisdiction',
          label: 'Select your Jurisdiction',
          type: 'select',
          optionsFrom: 'org.counties',
        },
      ],
    },
    {
      key: 'youth',
      label: 'Youth',
      icon: 'person',
      required: true,
      repeat: { persons: 'case.persons', personLabel: 'Youth', addLabel: 'Add the youth', minRows: 1 },
      fields: [
        {
          key: 'personId',
          label: "Enter Youth's Person ID",
          type: 'text',
          required: true,
          maxLength: 20,
          fillFrom: { column: 'person', attribute: 'clientId', editable: true },
        },
        {
          key: 'firstInitial',
          label: "Enter the First Initial of the Youth's First Name",
          type: 'text',
          required: true,
          maxLength: 1,
        },
        {
          key: 'lastInitial',
          label: "Enter the First Initial of the Youth's Last Name",
          type: 'text',
          required: true,
          maxLength: 1,
        },
        {
          key: 'dob',
          label: "Enter the Youth's Date of Birth (mm/dd/yyyy)",
          type: 'date',
          fillFrom: { column: 'person', attribute: 'dob', editable: true },
        },
      ],
    },
    {
      key: 'questions',
      label: 'Survey',
      icon: 'list',
      fields: [
        {
          key: 'eligible',
          label:
            'Is the Youth eligible to participate in the survey? (Youth not eligible include those: Placed Out-of-State, On Runaway, or with a Disability that Prevents Participation)',
          type: 'radio',
          codeTable: 'exit-survey-eligibility',
          required: true,
        },
        ask('housing', '1. I have a place to live after I exit foster care at 21.'),
        {
          key: 'housingFor',
          label: 'If so, I can live there for',
          type: 'radio',
          codeTable: 'exit-survey-housing-duration',
          required: true,
          visibleWhen: { all: [ELIGIBLE, { field: 'housing', equals: 'yes' }] },
        },
        ask('photoId', '2. I have a photo ID from the motor vehicle agency.'),
        ask('diploma', '3. I have high school diploma (or G.E.D.).'),
        ask('jobTraining', '4. I am enrolled in a job training or apprentice program.', false),
        ask(
          'jobTrainingDone',
          '5. I have completed a job training or apprentice program and have received a certificate.',
          false,
        ),
        ask('school', '6. I am enrolled in school/college.'),
        ask('collegeDegree', '7. I have a college degree'),
        ask('job', '8. I have a job.'),
        ask('doctor', '9. I have a primary doctor.'),
        ask('substanceServices', '10. I have in the past received substance abuse services'),
        ask('substanceAccess', '11. I know how to access substance abuse services'),
        ask('mentalHealthServices', '12. I have in the past received mental health services'),
        ask('mentalHealthAccess', '13. I know how to access mental health services'),
        ask(
          'supportNetwork',
          '14. I have a stable adult in my life or am part of a support network (church group, fraternity/sorority, family, friends, etc.).',
        ),
        ask('creditReport', '15. I have received and reviewed my credit report and I know my credit score?'),
        {
          key: 'creditScore',
          label: 'My credit score is:',
          type: 'number',
          min: 0,
          visibleWhen: { all: [ELIGIBLE, { field: 'creditReport', equals: 'yes' }] },
        },
        ask('healthcareAgent', '16. I have assigned a healthcare agent'),
        ask(
          'publicAssistance',
          '17. I know how to access public assistance (i.e. food assistance, cash assistance, daycare vouchers)',
        ),
        ask(
          'income',
          '18. I have enough income to meet my basic needs for food & housing after I leave foster care.',
        ),
        {
          ...say('materials', '19. I have received the following materials (Check all that apply):'),
          visibleWhen: ELIGIBLE,
        },
        ...MATERIALS.map(([key, label]) => ask(key, label, false)),
      ],
    },
  ],
};

export const SCREENING_YOUTH_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'yes-no-skip',
    label: 'Yes, no or skip',
    values: [
      { key: 'yes', label: 'Yes' },
      { key: 'no', label: 'No' },
      { key: 'skip', label: 'Skip' },
    ],
  },
  {
    key: 'qyit-referral',
    label: 'Youth trafficking screen referral',
    values: [{ key: 'regional-navigator', label: 'The individual was referred to the regional navigator' }],
  },
  {
    key: 'exit-survey-eligibility',
    label: 'Exit survey eligibility',
    values: [
      { key: 'yes', label: 'Yes' },
      { key: 'yes-declined', label: 'Yes: Youth Declined' },
      { key: 'no-out-of-state', label: 'No: Placed Out-of-State' },
      { key: 'no-runaway', label: 'No: On Runaway' },
      { key: 'no-disability', label: 'No: Disability that Prevents Participation' },
    ],
  },
  {
    key: 'exit-survey-housing-duration',
    label: 'Exit survey housing duration',
    values: [
      { key: '3-months', label: '3 months' },
      { key: '6-months', label: '6 months' },
      { key: '12-months-plus', label: '12 months or more' },
    ],
  },
];
