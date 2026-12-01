import { PERSON_PROFILE } from './fixtures-person';

/** NYTD files (increment 159), synthetic. */
const RUN = {
  id: '0199c000-0000-7000-8000-0000000159a1',
  periodStart: '2026-04-01',
  periodEnd: '2026-09-30',
  dueOn: '2026-11-14',
  status: 'generated',
  recordCount: 2,
  populationCounts: { served: 1, baseline: 1, followup: 0 },
  meetsStandard: false,
  createdAt: '2026-10-09T14:00:00.000Z',
};

const summary = (element: number, label: string, applicable: number, inError: number) => ({
  element,
  cite: `1356.83(g)(${element})`,
  label,
  applicable,
  inError,
  percent: applicable ? (inError / applicable) * 100 : 0,
  withinThreshold: !applicable || inError / applicable <= 0.1,
});

export const NYTD_RUN = {
  ...RUN,
  rulesRef: 'reporting.nytd-mapping@v1;reporting.nytd-parameters@v1;reporting.nytd-validation@v1',
  decisionNote: null,
  availableActions: ['submit', 'supersede'],
  participation: [
    {
      population: 'baseline',
      group: 'in-care',
      youth: 1,
      participated: 1,
      percent: 100,
      standard: 80,
      met: true,
    },
  ],
  elementSummary: [
    summary(4, 'Date of birth', 2, 0),
    summary(18, 'Educational level', 1, 1),
    summary(37, 'Current full-time employment', 1, 0),
    summary(40, 'Social Security', 0, 0),
  ],
  records: [
    {
      id: 'syn-nytd-rec-1',
      personId: PERSON_PROFILE.id,
      caseId: null,
      recordNumber: 'SYN0000000000000159',
      populations: ['served'],
      errors: [
        { element: 18, kind: 'missing', message: 'Educational level (1356.83(g)(18)) is not recorded.' },
      ],
    },
    {
      id: 'syn-nytd-rec-2',
      personId: PERSON_PROFILE.id,
      caseId: null,
      recordNumber: 'SYN0000000000000160',
      populations: ['baseline'],
      errors: [],
    },
  ],
};

/** The person's NYTD tab: the survey and the independent living services (increment 159). */
export const NYTD_PERSON_RECORDS = {
  kinds: [
    { kind: 'nytd', form: 'person.nytd', label: 'NYTD survey' },
    { kind: 'nytd-service', form: 'person.nytd-service', label: 'Independent living services' },
  ],
  relatedPersons: [],
  items: [
    {
      id: 'syn-nytd-svc-1',
      kind: 'nytd-service',
      formKey: 'person.nytd-service',
      answers: { providedOn: '2026-05-02', category: 'mentoring', source: 'agency-provided' },
      completedAt: '2026-05-02T15:00:00Z',
    },
  ],
};

const form = (key: string, version: number, label: string, fields: object[]) => ({
  version,
  definition: { key, version, sections: [{ key: 'main', label, fields }] },
});

export const NYTD_MOCKS: Record<string, unknown> = {
  '/reporting/nytd/runs': [RUN],
  [`/reporting/nytd/runs/${RUN.id}`]: NYTD_RUN,
  [`/reporting/nytd/runs/${RUN.id}/xml`]: {
    fileName: 'NYTD_27_202609.xml',
    xml: '<nytd_file state="27" report_period="2026B"></nytd_file>',
    recordsWithErrors: 1,
  },
  '/work/forms/person.nytd-service': form('person.nytd-service', 1, 'Independent living service', [
    { key: 'providedOn', label: 'Date provided', type: 'date', required: true },
    {
      key: 'category',
      label: 'Service category',
      type: 'select',
      codeTable: 'nytd-service-category',
      required: true,
    },
  ]),
  '/work/forms/person.nytd': form('person.nytd', 2, 'NYTD survey', [
    { key: 'surveyedOn', label: 'Survey date', type: 'date', required: true },
  ]),
};
