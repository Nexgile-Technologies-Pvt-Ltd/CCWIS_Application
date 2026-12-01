import type { FieldDefinition, SectionDefinition } from '@ccwis/engine-forms';

/**
 * Increment 240 (B14): the youth transition plan form's field helpers and its first six pages
 * (SUMMARY to FINANCIAL EMPOWERMENT), every label word for word from B14. The form is put
 * together in transition-plan-form.ts.
 */

export const text = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 500,
  ...extra,
});
export const area = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'textarea',
  maxLength: 4000,
  ...extra,
});
export const day = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'date',
  ...extra,
});
export const radio = (
  key: string,
  label: string,
  codeTable: string,
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({ key, label, type: 'radio', codeTable, ...extra });
export const many = (key: string, label: string, codeTable: string): FieldDefinition => ({
  key,
  label,
  type: 'multiselect',
  codeTable,
});
export const money = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'currency',
  min: 0,
  ...extra,
});
export const col = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'text',
  maxLength: 500,
  ...extra,
});
export const grid = (
  key: string,
  label: string,
  columns: readonly FieldDefinition[],
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({ key, label, type: 'grid', addLabel: '+Add', columns, ...extra });
export const heading = (key: string, label: string): FieldDefinition => ({ key, label, type: 'guidance' });

/** The action table every goal section ends with (B14 Education: "Action table"). */
export const actions = (section: string): FieldDefinition =>
  grid(`${section}Actions`, 'Action items', [
    col('needed', "What's Needed for Me to Meet My Goals?"),
    col('need', 'What Will I Need?'),
    col('support', 'Who will support?'),
  ]);

export const YES_NO = 'ytp-yes-no';
export const YES_NO_UNSURE = 'ytp-yes-no-unsure';

export const SUMMARY: SectionDefinition = {
  key: 'summary',
  label: 'SUMMARY',
  icon: 'topic',
  fields: [
    day('meetingOn', 'Date of Meeting'),
    text('timeFrame', 'YTP Timeframe'),
    text('youthName', "Youth's Name"),
    text('legalName', "Youth's Legal Name"),
    text('pronouns', 'Pronouns', { maxLength: 100 }),
    text('age', 'Age'),
    text('birthDate', 'DOB'),
    text('genderIdentity', 'Gender Identity'),
    radio('pregnant', 'Pregnant?', YES_NO_UNSURE),
    radio('parenting', 'Parenting?', YES_NO_UNSURE),
    area('dreams', "YOUTH'S DREAMS/PASSIONS & GOALS"),
    area('agenda', 'AGENDA ITEMS & TOPICS DISCUSSED'),
    // OOH-48 (part A): the strengths and accomplishments, by the team and by the youth.
    grid('strengths', 'Strengths and accomplishments', [
      { key: 'by', label: 'Identified by', type: 'select', codeTable: 'ytp-strength-by', required: true },
      col('strength', 'Strength or accomplishment', { required: true }),
    ]),
  ],
};

export const EDUCATION: SectionDefinition = {
  key: 'education',
  label: 'EDUCATION',
  icon: 'school',
  fields: [
    area('goal', 'Education Goal', { required: true }),
    radio('status', 'Current Educational Status', 'ytp-education-status'),
    text('lastGrade', 'Last Grade Completed', { maxLength: 50 }),
    text('school', 'Most Recent School Attended'),
    day('anticipatedOn', 'Anticipated completion date'),
    radio('iep', 'IEP or 504 Plan Supports', YES_NO_UNSURE),
    radio('esol', 'ESOL/ESL', YES_NO),
    radio('moreSchool', 'Attending More School After High School?', YES_NO, { required: true }),
    {
      ...many('appliedFor', 'If Yes, I have applied for', 'ytp-applied-for'),
      visibleWhen: { field: 'moreSchool', equals: 'yes' },
    },
    text('gpa', 'Grades/GPA', { maxLength: 50 }),
    day('graduationOn', 'Graduation/Completion Date'),
    day('incentiveOn', 'Education or Career-Based Incentive Payment Date'),
    heading('iepTransition', 'IEP Transition Plan'),
    area('postSecondaryGoals', 'Post-Secondary Goals'),
    area('transitionServices', 'Transition Services Identified'),
    area('communityAgencies', 'Community Agencies to Aid Transition of Youth with Special Needs'),
    grid('contacts', 'Contacts', [
      col('name', 'Name', { required: true }),
      col('phone', 'Phone'),
      col('email', 'Email'),
    ]),
    actions('education'),
    area('progress', 'Progress on Education Goals'),
  ],
};

export const EMPLOYMENT: SectionDefinition = {
  key: 'employment',
  label: 'EMPLOYMENT',
  icon: 'work',
  fields: [
    area('goal', 'Employment & Career Goal'),
    radio('status', 'Current Employment Status', 'ytp-employment-status'),
    text('additionalStatus', 'Additional Employment Status'),
    text('employer', 'Employer'),
    text('address', 'Address'),
    { key: 'phone', label: 'Phone Number', type: 'phone' },
    { key: 'hoursPerWeek', label: 'Hours Per Week', type: 'number', min: 0, max: 168 },
    { key: 'hoursPerMonth', label: 'Hours Worked Per Month', type: 'number', min: 0, max: 744 },
    area('skills', 'Employment Skills'),
    radio('jobReadiness', 'Attending a Job Readiness Program?', YES_NO, { required: true }),
    radio('vocational', 'Attending a Vocational School or Apprenticeship?', YES_NO, { required: true }),
    text('fosteringProgram', 'Fostering Employment Program'),
    { key: 'knowHowToApply', label: 'I know how to apply for these programs', type: 'checkbox' },
    grid('experience', 'EMPLOYMENT EXPERIENCE', [
      col('employer', 'EMPLOYER', { required: true }),
      col('address', 'ADDRESS'),
      col('position', 'POSITION'),
      col('dates', 'DATES OF EMPLOYMENT'),
    ]),
    actions('employment'),
    area('progress', 'Progress on Employment Goals'),
  ],
};

export const TRANSPORTATION: SectionDefinition = {
  key: 'transportation',
  label: 'TRANSPORTATION',
  icon: 'directions_bus',
  fields: [
    area('goal', 'Transportation Goal'),
    many('modes', 'My current mode(s) of transportation', 'ytp-transport-mode'),
    radio('license', "Driver's license status", 'ytp-license-status'),
    { key: 'supervisedHours', label: 'Supervised Driving Hours Logged', type: 'number', min: 0 },
    { key: 'hoursLogged', label: 'Hours Currently Logged', type: 'number', min: 0 },
    day('completedOn', 'Date Completed'),
    area('resources', 'Resources available to access reliable transportation'),
    area('progress', 'Progress on Transportation Goals'),
  ],
};

/** The DOCUMENTATION grid: one row per official document (code table `ytp-official-document`). */
export const OFFICIAL_DOCUMENTS_GRID = 'documents';

export const DOCUMENTATION: SectionDefinition = {
  key: 'documentation',
  label: 'DOCUMENTATION',
  icon: 'folder',
  fields: [
    {
      key: OFFICIAL_DOCUMENTS_GRID,
      label: 'Official documents',
      type: 'grid',
      columns: [
        col('document', 'OFFICIAL DOCUMENTS', { readOnly: true }),
        day('givenOn', 'DATE GIVEN TO YOUTH'),
        col('storedAt', 'WHERE IS IT STORED?'),
        col('notes', 'Notes'),
        { key: 'replacement', label: 'I know how to get an official replacement', type: 'checkbox' },
      ],
    },
    area('additional', 'Additional documents I want/need'),
    radio('filingSystem', 'Safe personal filing system in place', YES_NO),
    text('filingDetails', 'Details', { visibleWhen: { field: 'filingSystem', equals: 'yes' } }),
    {
      key: 'recordCopy',
      label: 'I know I may request a copy of my foster care record and how to do so',
      type: 'checkbox',
    },
    area('recordCopyDescribe', 'Describe', { visibleWhen: { field: 'recordCopy', equals: true } }),
    actions('documentation'),
    area('progress', 'Progress on Documentation Goals'),
  ],
};

export const FINANCIAL: SectionDefinition = {
  key: 'financial',
  label: 'FINANCIAL EMPOWERMENT',
  icon: 'account_balance',
  fields: [
    area('goal', 'Financial & Money Management Goal'),
    grid('incomes', 'Regular Sources of Income', [
      { key: 'source', label: 'Source', type: 'select', codeTable: 'ytp-income-source', required: true },
      col('amount', 'Amount', { maxLength: 30 }),
      col('frequency', 'Frequency', { maxLength: 50 }),
    ]),
    many('moneyIn', 'My money is in', 'ytp-money-location'),
    many('banking', 'Banking Account Status', 'ytp-banking-status'),
    text('bankName', 'Bank Name', { required: true }),
    money('savingsGoal', 'Savings for exiting foster care: Goal $', { required: true }),
    money('savedAmount', 'Amount Currently Saved', { required: true }),
    money('youthSavings', 'Anticipated Foster Youth Savings Program $'),
    radio('budget', 'Monthly Budget Created', YES_NO, { required: true }),
    radio('creditReviewed', 'Credit Reviewed', YES_NO, { required: true }),
    day('creditReviewedOn', 'Date Reviewed', { visibleWhen: { field: 'creditReviewed', equals: 'yes' } }),
    money('debt', '$ Debt Owed'),
    actions('financial'),
    area('progress', 'Progress on Financial Goals'),
  ],
};
