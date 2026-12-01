import type { DecisionTable } from '@ccwis/engine-rules';
import { CJAMS_TEMPLATES } from './assessments-templates.js';
import { registeredFormKey } from './assessments-forms.index.js';

/**
 * Increment 201 (A-6): timeframes per template AND program area. A row overrides the catalogue's
 * `dueDays` (calendar days from the case start) and `reassessEveryMonths` for cases with that program
 * area; `null` keeps the catalogue's value. The first row whose program area the case has wins (the
 * case's areas are tried in the order the server lists them). The needs-and-strengths reassessment
 * is every 6 months under the program it belongs to (Q11, recommended default); the catalogue keeps
 * 6 as its default too, so an agency changes either.
 */
export const ASSESSMENT_TIMEFRAMES: DecisionTable = {
  key: 'assessment.timeframes',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['template', 'programArea'],
  outputs: ['dueDays', 'reassessEveryMonths'],
  rules: [
    {
      id: 'cans-ohp-out-of-home',
      when: [{ eq: 'cans-ohp' }, { eq: 'out-of-home' }],
      then: { dueDays: null, reassessEveryMonths: 6 },
    },
    {
      id: 'cans-f-in-home',
      when: [{ eq: 'cans-f' }, { in: ['in-home-services', 'child-protection'] }],
      then: { dueDays: null, reassessEveryMonths: 6 },
    },
  ],
};

/**
 * Increment 201 (A-18): the documents each template's form asks for (COLLECT: one row per document).
 * `category` is a `document-category` key (the upload's default category); `required` refuses a
 * submission without an attached document of that category. The placeholder forms ask for the
 * completed agency form (not required: the attachment field already carries it). Instrument batches
 * add their own checklists (best interest, trafficking indicators, exit survey) as rows here.
 */
export const ASSESSMENT_REQUIRED_DOCUMENTS: DecisionTable = {
  key: 'assessment.required-documents',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['template'],
  outputs: ['document', 'label', 'category', 'required'],
  rules: CJAMS_TEMPLATES.filter((t) => !t.legacy && !registeredFormKey(t.key)).map((t) => ({
    id: `${t.key}-completed-form`,
    when: [{ eq: t.key }],
    then: {
      document: 'completed-form',
      label: 'Completed agency form',
      category: 'case-records',
      required: false,
    },
  })),
};

/**
 * Increment 201 (A-7): the one status vocabulary of an assessment on both cases. The stored statuses
 * stay (draft, submitted, approved, returned; completed is new); these are the labels both case pages
 * show. Increment 201 (catalogue v4): the purpose groups of the catalogue.
 */
export const ASSESSMENT_LIFECYCLE_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    key: 'assessment-status',
    label: 'Assessment status',
    values: [
      { key: 'draft', label: 'Draft' },
      { key: 'submitted', label: 'Review' },
      { key: 'approved', label: 'Approved' },
      { key: 'returned', label: 'Rejected' },
      { key: 'completed', label: 'Completed' },
    ],
  },
  {
    key: 'assessment-group',
    label: 'Assessment group',
    values: [
      { key: 'safety-risk', label: 'Safety and risk' },
      { key: 'needs-strengths', label: 'Needs and strengths' },
      { key: 'placement-education', label: 'Placement and education' },
      { key: 'transition', label: 'Transition' },
      { key: 'screening', label: 'Screening' },
      { key: 'legacy', label: 'Legacy' },
    ],
  },
];

export const ASSESSMENT_LIFECYCLE_RULES = [ASSESSMENT_TIMEFRAMES, ASSESSMENT_REQUIRED_DOCUMENTS] as const;
