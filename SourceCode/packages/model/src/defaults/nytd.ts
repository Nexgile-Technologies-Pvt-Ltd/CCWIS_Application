import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { NYTD_VALIDATION } from './nytd-validation.js';

/**
 * NYTD, the National Youth in Transition Database (45 CFR 1356.80–1356.86; increment 159). The
 * served population is the youth who received an independent living service the agency paid for or
 * provided during the report period (1356.81(a)); the outcomes populations are the baseline youth
 * (17 in foster care, 1356.81(b)) and the follow-up youth (19 and 21, 1356.81(c)). The element
 * list is in `nytd-elements.ts` (product-owned, ADR-012); what an agency configures is below.
 */
const m = (element: string, code: string, value: string) => ({
  id: `${element}:${code}`,
  when: [{ eq: element }, { eq: code }],
  then: { value },
});

/** Product codes to the federal values (ADR-012). A code without a row is reported as invalid. */
export const NYTD_MAPPING: DecisionTable = {
  key: 'reporting.nytd-mapping',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['element', 'code'],
  outputs: ['value'],
  rules: [
    // (g)(5) Sex: the person record's sex.
    m('5', 'f', 'female'),
    m('5', 'm', 'male'),
    // (g)(6)–(12) Race: the element number each product race code answers yes.
    m('race', 'american-indian-alaska-native', '6'),
    m('race', 'asian', '7'),
    m('race', 'black', '8'),
    m('race', 'native-hawaiian-pacific-islander', '9'),
    m('race', 'white', '10'),
    m('race', 'unable-to-determine', '11'),
    m('race', 'declined', '12'),
    // (g)(13) Hispanic or Latino ethnicity. CJAMS "Abandoned" has no NYTD value (Q159-4).
    m('13', 'hispanic', 'yes'),
    m('13', 'not-hispanic', 'no'),
    m('13', 'unable-to-determine', 'unknown'),
    m('13', 'unknown', 'unknown'),
    m('13', 'declined', 'declined'),
    // (g)(18) Educational level: the highest grade completed, from the education record's level
    // (the AFCARS 1355.44(b)(12) codes). GED is reported as grade 12 (Q159-5).
    ...['not-school-age', 'grade-k', 'grade-1', 'grade-2', 'grade-3', 'grade-4', 'grade-5'].map((c) =>
      m('18', c, 'under 6'),
    ),
    ...[6, 7, 8, 9, 10, 11, 12].map((g) => m('18', `grade-${g}`, String(g))),
    m('18', 'ged', '12'),
    m('18', 'post-secondary', 'post secondary'),
    m('18', 'college', 'college'),
    // (g)(20)–(33): the element number of each independent living service category.
    ...(
      [
        ['il-needs-assessment', 20],
        ['academic-support', 21],
        ['post-secondary-support', 22],
        ['career-preparation', 23],
        ['employment-training', 24],
        ['budget-financial', 25],
        ['housing-education', 26],
        ['health-education', 27],
        ['family-support', 28],
        ['mentoring', 29],
        ['supervised-independent-living', 30],
        ['room-and-board', 31],
        ['education-financial', 32],
        ['other-financial', 33],
      ] as const
    ).map(([c, n]) => m('service', c, String(n))),
    // 1356.81(a): only services the agency paid for or provided count for the served population.
    m('source', 'agency-provided', 'yes'),
    m('source', 'agency-paid', 'yes'),
    m('source', 'other', 'no'),
    // (g)(34) Outcomes reporting status (code table nytd-reporting-status).
    m('34', 'participated', 'youth participated'),
    m('34', 'declined', 'youth declined'),
    m('34', 'parent-declined', 'parent declines'),
    m('34', 'incapacitated', 'youth incapacitated'),
    m('34', 'incarcerated', 'youth incarcerated'),
    m('34', 'runaway', 'youth runaway or missing'),
    m('34', 'not-located', 'unable to locate youth'),
    m('34', 'deceased', 'youth deceased'),
    // (g)(37)–(58) answers (code tables nytd-answer, -na, -dk, -dk-na).
    m('answer', 'yes', 'yes'),
    m('answer', 'no', 'no'),
    m('answer', 'declined', 'declined'),
    m('answer', 'dont-know', "don't know"),
    m('answer', 'na', 'not applicable'),
    // (g)(46) Highest educational certification received (code table nytd-degree).
    m('46', 'hs-ged', 'high school diploma or GED'),
    m('46', 'vocational-certificate', 'vocational certificate'),
    m('46', 'vocational-license', 'vocational license'),
    m('46', 'associate', "associate's degree"),
    m('46', 'bachelor', "bachelor's degree"),
    m('46', 'higher', 'higher degree'),
    m('46', 'none', 'none of the above'),
    m('46', 'declined', 'declined'),
  ],
};

const setting = (id: string, value: number) => ({ id, when: [{ eq: id }], then: { value } });

/** Ages, windows, cohorts and the compliance standards (1356.81, 1356.82, 1356.85). */
export const NYTD_PARAMETERS: DecisionTable = {
  key: 'reporting.nytd-parameters',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    // 1356.81(b): the baseline population reaches this age while in foster care.
    setting('baseline-age', 17),
    // 1356.82(a)(2): the baseline survey within this many days after the 17th birthday.
    setting('survey-window-days', 45),
    // 1356.81(c): the follow-up surveys at these ages.
    setting('followup-age-first', 19),
    setting('followup-age-second', 21),
    // 1356.81(b): a baseline cohort in federal fiscal year 2011 and every third year after.
    setting('baseline-first-fy', 2011),
    setting('cohort-interval-years', 3),
    // 1356.85(b): each element error-free in at least this percentage of applicable records.
    setting('error-free-percent', 90),
    // 1356.85(b): outcomes participation of youth in foster care, and of discharged youth.
    setting('participation-in-care-percent', 80),
    setting('participation-discharged-percent', 60),
    // 1356.85(a): the file is due this many days after the report period ends.
    setting('due-days', 45),
  ],
};

/** The data lead generates and sends the file; the configured approver releases it (as AFCARS). */
export const NYTD_RUN: WorkflowDefinition = {
  key: 'reporting.nytd-run',
  version: 1,
  initial: 'generated',
  states: [
    { key: 'generated', label: 'Generated' },
    { key: 'submitted', label: 'Waiting for approval' },
    { key: 'returned', label: 'Returned' },
    { key: 'approved', label: 'Approved for transmission' },
    { key: 'superseded', label: 'Replaced by a newer run', terminal: true },
  ],
  transitions: [
    { action: 'submit', from: ['generated', 'returned'], to: 'submitted', roles: ['reporting.nytd.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['reporting.nytd.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['reporting.nytd.approve'] },
    {
      action: 'supersede',
      from: ['generated', 'returned', 'approved'],
      to: 'superseded',
      roles: ['reporting.nytd.use'],
    },
  ],
};

/**
 * Independent living services (increment 159; 1356.81(a), (g)(14)–(33)). The product had no coded
 * record of these services (the case service log is free text), so the minimal one is a person
 * record kind `nytd-service` on the NYTD tab: one service, its category, its date and who paid for
 * or provided it. (g)(17) is asked on the same record.
 */
export const PERSON_NYTD_SERVICE_FORM: FormDefinition = {
  key: 'person.nytd-service',
  version: 1,
  sections: [
    {
      key: 'service',
      label: 'Independent living service',
      fields: [
        { key: 'providedOn', label: 'Date provided', type: 'date', required: true },
        {
          key: 'category',
          label: 'Service category',
          type: 'select',
          codeTable: 'nytd-service-category',
          required: true,
        },
        {
          key: 'source',
          label: 'Paid for or provided by',
          type: 'select',
          codeTable: 'nytd-service-source',
          required: true,
        },
        { key: 'provider', label: 'Provider', type: 'text', maxLength: 200 },
        {
          key: 'adjudicatedDelinquent',
          label: 'In this report period, has a court adjudicated the youth delinquent?',
          type: 'radio',
          codeTable: 'yes-no',
        },
        { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 4000 },
      ],
    },
  ],
};

const list = (key: string, label: string, values: [string, string][]): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

export const NYTD_CODE_TABLES: readonly CodeTableDefault[] = [
  list('nytd-service-category', 'Independent living service category', [
    ['il-needs-assessment', 'Independent living needs assessment'],
    ['academic-support', 'Academic support'],
    ['post-secondary-support', 'Post-secondary educational support'],
    ['career-preparation', 'Career preparation'],
    ['employment-training', 'Employment programs or vocational training'],
    ['budget-financial', 'Budget and financial management'],
    ['housing-education', 'Housing education and home management training'],
    ['health-education', 'Health education and risk prevention'],
    ['family-support', 'Family support and healthy marriage education'],
    ['mentoring', 'Mentoring'],
    ['supervised-independent-living', 'Supervised independent living'],
    ['room-and-board', 'Room and board financial assistance'],
    ['education-financial', 'Education financial assistance'],
    ['other-financial', 'Other financial assistance'],
  ]),
  list('nytd-service-source', 'Independent living service paid for or provided by', [
    ['agency-provided', 'Provided by the agency'],
    ['agency-paid', 'Paid for by the agency'],
    ['other', 'Another source'],
  ]),
  list('nytd-answer-dk-na', 'NYTD answer (with don’t know and not applicable)', [
    ['yes', 'Yes'],
    ['no', 'No'],
    ['dont-know', 'Don’t know'],
    ['declined', 'Decline to answer'],
    ['na', 'Not applicable'],
  ]),
];

export const NYTD_RULES = [NYTD_MAPPING, NYTD_PARAMETERS, NYTD_VALIDATION] as const;
export const NYTD_WORKFLOWS = [NYTD_RUN] as const;
export const NYTD_FORMS = [PERSON_NYTD_SERVICE_FORM] as const;
export { NYTD_VALIDATION };
