import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** AFCARS out-of-home care files (increment 31), synthetic. */
const RUN = {
  id: '0199c000-0000-7000-8000-0000000000a1',
  periodStart: '2026-04-01',
  periodEnd: '2026-09-30',
  status: 'generated',
  recordCount: 2,
  meetsStandard: false,
  createdAt: '2026-10-09T14:00:00.000Z',
};

export const AFCARS_RUNS = [RUN];

export const AFCARS_RUN = {
  ...RUN,
  rulesRef: 'reporting.afcars-mapping@v1;reporting.afcars-parameters@v1',
  decisionNote: null,
  availableActions: ['submit', 'supersede'],
  elementSummary: [
    {
      element: 'b.1',
      cite: '1355.44(b)(1)',
      label: "Child's date of birth",
      applicable: 2,
      inError: 0,
      percent: 0,
      withinThreshold: true,
    },
    {
      element: 'b.2',
      cite: '1355.44(b)(2)',
      label: "Child's sex",
      applicable: 2,
      inError: 1,
      percent: 50,
      withinThreshold: false,
    },
  ],
  elements: [
    { key: 'b.1', cite: '1355.44(b)(1)', label: "Child's date of birth", built: true },
    { key: 'b.9', cite: '1355.44(b)(9)', label: 'Health assessment', built: false },
  ],
  records: [
    {
      id: '0199c000-0000-7000-8000-0000000000a2',
      caseId: SERVICE_CASE_IN_CARE.id,
      recordNumber: 'SYN0000000000000001',
      errors: [{ element: 'b.2', kind: 'missing', message: 'Sex is not recorded.' }],
    },
    {
      id: '0199c000-0000-7000-8000-0000000000a3',
      caseId: SERVICE_CASE_IN_CARE.id,
      recordNumber: 'SYN0000000000000002',
      errors: [],
    },
  ],
};
