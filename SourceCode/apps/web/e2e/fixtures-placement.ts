import type { DecisionConfig, FormDefinition } from '@ccwis/engine-forms';

type DecisionTable = NonNullable<DecisionConfig['resolved']>;
// Increments 209–210: the real product-default definitions (type-only package imports).
import {
  FACILITATED_MEETING_REFERRAL,
  HOME_HEALTH_FOLLOW_UP,
  HOME_HEALTH_REPORT,
  INSTRUMENTS_209_210_CODE_TABLES,
  MEETING_REFERRAL_FOLLOW_UP,
  PLACEMENT_NOTICE,
  PLACEMENT_NOTICE_FOLLOW_UP,
  PLACEMENT_REQUEST,
} from '../../../packages/model/src/defaults/assessments-instruments-209-210';
import { ASSESSMENT_CJAMS_CODE_TABLES } from '../../../packages/model/src/defaults/assessments-cjams';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { PERSONS } from './fixtures-cps-ir';

/**
 * Increments 209–210: the placement instruments as the server serves them (follow-up tables
 * attached), a service case offering them (one meeting referral waiting for the supervisor), and the
 * pre-fill context with the child's placement, program, plan and a medication. Synthetic data only.
 */
const TABLES: Record<string, DecisionTable> = Object.fromEntries(
  [MEETING_REFERRAL_FOLLOW_UP, HOME_HEALTH_FOLLOW_UP, PLACEMENT_NOTICE_FOLLOW_UP].map((t) => [t.key, t]),
);
const served = (def: FormDefinition) => ({
  version: def.version,
  definition: {
    ...def,
    sections: def.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) =>
        f.decision ? { ...f, decision: { ...f.decision, resolved: TABLES[f.decision.table] } } : f,
      ),
    })),
  },
});

export const PLACEMENT_FORMS: Record<string, unknown> = Object.fromEntries(
  [FACILITATED_MEETING_REFERRAL, PLACEMENT_REQUEST, HOME_HEALTH_REPORT, PLACEMENT_NOTICE].map((d) => [
    d.key,
    served(d),
  ]),
);

const LABELS = [
  { key: 'facilitated-meeting-referral', label: 'Facilitated Meeting Referral Form' },
  { key: 'placement-request-attachment-a', label: 'Placement Request Form - Attachment A' },
  { key: 'home-health-report', label: 'Home Health Report' },
  { key: 'placement-entry-exit-notification', label: 'Notification of Placement-Entry and Exit Receipt' },
];
const tables = [...ASSESSMENT_CJAMS_CODE_TABLES, ...INSTRUMENTS_209_210_CODE_TABLES];
export const PLACEMENT_CODES: Record<string, { key: string; label: string }[]> = {
  ...Object.fromEntries(tables.map((t) => [t.key, t.values.map((v) => ({ key: v.key, label: v.label }))])),
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'yes-no-na': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'na', label: 'N/A' },
  ],
  'placement-setting': [{ key: 'foster-home', label: 'Foster home' }],
  'inhome-assessment-type': LABELS,
  'assessment-type': LABELS,
};

const entry = (template: string, form: string) => ({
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
});

export const REFERRAL_ID = '0199c000-0000-7000-8000-000000020901';
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const PLACEMENT_SERVICE_CASE = {
  ...SERVICE_CASE_OPEN,
  assessments: {
    templates: [
      entry('facilitated-meeting-referral', FACILITATED_MEETING_REFERRAL.key),
      entry('placement-request-attachment-a', PLACEMENT_REQUEST.key),
      entry('home-health-report', HOME_HEALTH_REPORT.key),
      entry('placement-entry-exit-notification', PLACEMENT_NOTICE.key),
    ],
    items: [
      {
        id: REFERRAL_ID,
        version: 2,
        template: 'facilitated-meeting-referral',
        childPersonId: null,
        childPersonIds: [],
        result: null,
        status: 'submitted',
        dueOn: null,
        submittedAt: iso(-1),
        decisionNote: null,
        formKey: FACILITATED_MEETING_REFERRAL.key,
        answers: { purpose: 'SYN: placement stability.', mtFtdm: true, kdPlacementChange: true },
        createdAt: iso(-2),
        createdBy: 'syn-user-0009',
        createdByName: 'SYN Other Worker',
        updatedAt: iso(-1),
        updatedByName: 'SYN Other Worker',
        history: [{ at: iso(-1), by: 'SYN Other Worker', status: 'submitted' }],
        documentIds: [],
      },
    ],
    due: [],
  },
};

/** The facilitation units and workers "Assign to Facilitator" offers. */
export const FACILITATOR_OPTIONS = {
  responsibility: 'meeting-facilitator',
  units: [
    { id: 'syn-unit-family', name: 'SYN Family Team' },
    { id: 'syn-unit-facilitation', name: 'SYN Facilitation Unit' },
  ],
  defaultUnitId: 'syn-unit-family',
  workers: [
    { id: 'syn-user-0021', displayName: 'SYN Family Worker', homeUnitId: 'syn-unit-family', caseLoad: 3 },
    { id: 'syn-user-0022', displayName: 'SYN Facilitator', homeUnitId: 'syn-unit-facilitation', caseLoad: 1 },
  ],
};

const person = (p: (typeof PERSONS)['child' | 'parent'], extra: object) => ({
  personId: p.id,
  clientId: p.personNumber,
  givenName: p.givenName,
  familyName: p.familyName,
  birthDate: p.birthDate,
  sex: p.sex,
  roles: [],
  personRole: 'in-household',
  relationshipToHoh: null,
  address: null,
  addressConfidential: false,
  phone: null,
  school: null,
  health: null,
  program: null,
  permanencyPlan: null,
  custody: null,
  placement: null,
  ...extra,
});

export const PLACEMENT_CONTEXT = {
  recordType: 'casework.service-case',
  caseId: SERVICE_CASE_OPEN.id,
  caseNumber: 'SYN-CASE-0209',
  worker: { id: 'syn-user-0001', name: 'SYN Case Worker', email: 'worker@example.test', phone: '555-0100' },
  supervisor: { id: 'syn-user-0002', name: 'SYN Case Supervisor', email: null, phone: '555-0101' },
  headOfHouseholdPersonId: PERSONS.parent.id,
  program: null,
  healthIncluded: true,
  persons: [
    person(PERSONS.child, {
      relationshipToHoh: 'Child',
      health: {
        summary: [{ type: 'allergy', description: 'SYN pollen' }],
        medications: [{ description: 'SYN inhaler', psychotropic: false, provider: 'SYN Clinic' }],
      },
      program: { programArea: 'out-of-home', subProgramArea: null, startOn: '2026-10-01' },
      permanencyPlan: {
        primaryGoal: 'reunification',
        concurrentGoal: null,
        goalSetOn: '2026-10-02',
        targetOn: null,
      },
      custody: 'agency',
      placement: {
        resource: 'SYN Resource Home',
        address: '1 Synthetic Way',
        setting: 'foster-home',
        startOn: '2026-10-01',
      },
    }),
    person(PERSONS.parent, { relationshipToHoh: 'Self' }),
  ],
};
