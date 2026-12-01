import type { DecisionConfig, FormDefinition } from '@ccwis/engine-forms';
import {
  PADS,
  PADS_REFERRAL,
  SCREENING_PADS_CODE_TABLES,
} from '../../../packages/model/src/defaults/assessments-screening';
import {
  EXIT_SURVEY,
  QYIT,
  QYIT_REFERRAL,
  SCREENING_YOUTH_CODE_TABLES,
} from '../../../packages/model/src/defaults/assessments-screening-youth';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { CASE, PERSONS } from './fixtures-cps-ir';

/**
 * Increment 206: the screening instruments as the server serves them (the product-default
 * definitions themselves, with their decision tables attached), on a synthetic service case and CPS
 * case, and the pre-fill context with staff phones, the people's address and phone and the
 * agency's jurisdictions. Synthetic data only.
 */
type Table = NonNullable<DecisionConfig['resolved']>;
const served = (def: FormDefinition, table?: Table) => ({
  version: def.version,
  definition: {
    ...def,
    sections: def.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) =>
        f.type === 'decision' && f.decision && table
          ? { ...f, decision: { ...f.decision, resolved: table } }
          : f,
      ),
    })),
  },
});

export const SCREENING_FORMS: Record<string, unknown> = {
  'casework.pads': served(PADS, PADS_REFERRAL),
  'assessment.qyit': served(QYIT, QYIT_REFERRAL),
  'assessment.ready-by-21-exit-survey': served(EXIT_SURVEY),
};

const LABELS = [
  { key: 'pads', label: 'Caregiver Substance Use Screening' },
  { key: 'qyit', label: 'Quick Youth Indicators for Trafficking (QYIT)' },
  { key: 'ready-by-21-exit-survey', label: 'Transition to Adulthood Exit Survey' },
];
export const SCREENING_CODES: Record<string, { key: string; label: string }[]> = {
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'inhome-assessment-type': LABELS,
  'assessment-type': LABELS,
  ...Object.fromEntries(
    [...SCREENING_PADS_CODE_TABLES, ...SCREENING_YOUTH_CODE_TABLES].map((t) => [t.key, [...t.values]]),
  ),
};

const entry = (template: string, form: string, extra: object = {}) => ({
  template,
  form,
  category: '',
  perChild: false,
  dueDays: 0,
  legacy: false,
  offered: true,
  count: 0,
  lastStatus: null,
  documents: [],
  ...extra,
});
const ENTRIES = [
  entry('pads', 'casework.pads'),
  entry('qyit', 'assessment.qyit'),
  entry('ready-by-21-exit-survey', 'assessment.ready-by-21-exit-survey', { noApproval: true }),
];

export const SCREENING_SERVICE_CASE = {
  ...SERVICE_CASE_OPEN,
  assessments: { templates: ENTRIES, items: [], due: [] },
};
export const SCREENING_CPS_CASE = { ...CASE, assessmentCatalogue: ENTRIES, assessments: [] };

type Person = { id: string; personNumber: string; givenName: string; familyName: string; birthDate: string };
const person = (p: Person, roles: string[], extra: object = {}) => ({
  personId: p.id,
  givenName: p.givenName,
  familyName: p.familyName,
  birthDate: p.birthDate,
  clientId: p.personNumber,
  roles,
  personRole: 'in-household',
  relationshipToHoh: null,
  address: { line1: '1 Example Street', line2: null, city: 'Sampletown', state: null, postalCode: '00000' },
  addressConfidential: false,
  phone: { kind: 'cell', value: '555-0142' },
  school: null,
  health: null,
  program: null,
  permanencyPlan: null,
  custody: null,
  placement: null,
  ...extra,
});

export const screeningContext = (caseId: string, recordType: string) => ({
  recordType,
  caseId,
  caseNumber: 'SYN-CASE-0206',
  worker: { id: 'syn-user-0001', name: 'SYN Case Worker', email: null, phone: '555-0100' },
  supervisor: { id: 'syn-user-0002', name: 'SYN Case Supervisor', email: null, phone: '555-0101' },
  headOfHouseholdPersonId: PERSONS.parent.id,
  program: null,
  persons: [person(PERSONS.child, ['child']), person(PERSONS.parent, ['parent'])],
  healthIncluded: false,
  jurisdictions: [
    { id: 'syn-county-1', name: 'Demo County 1' },
    { id: 'syn-county-2', name: 'Demo County 2' },
  ],
});
