import type { FormDefinition } from '@ccwis/engine-forms';
// Increment 211: the real product-default definitions (type-only package imports, so they load here).
import {
  ASSESSMENT_CJAMS_CODE_TABLES,
  FAMILY_RISK,
  FAMILY_RISK_FINAL,
  FAMILY_RISK_LEVEL,
  FAMILY_RISK_POINTS,
  FAMILY_RISK_REASSESSMENT,
  FAMILY_RISK_REASSESSMENT_FINAL,
  FAMILY_RISK_REASSESSMENT_FOLLOW_UP,
  FAMILY_RISK_REASSESSMENT_LEVEL,
  FAMILY_RISK_REASSESSMENT_POINTS,
  SAFE_C_DECISION,
  SAFETY_IN_HOME,
  SAFETY_OUT_OF_HOME,
  SAFETY_OUT_OF_HOME_DECISION,
} from '../../../packages/model/src/defaults/assessments-cjams';
import { ASSESSMENT_CASE, ASSESSMENT_CODES } from './fixtures-assessments';
import { CASE, PERSONS } from './fixtures-cps-ir';

const iso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/**
 * Increment 211: the four safety and risk instruments as the server serves them (decision, points
 * and level tables attached, as `resolveForm` does), a CPS case offering them, and the pre-fill
 * context with the child's current placement. Synthetic data only.
 */
const TABLES: Record<string, typeof SAFE_C_DECISION> = Object.fromEntries(
  [
    FAMILY_RISK_POINTS,
    FAMILY_RISK_LEVEL,
    FAMILY_RISK_FINAL,
    FAMILY_RISK_REASSESSMENT_POINTS,
    FAMILY_RISK_REASSESSMENT_LEVEL,
    FAMILY_RISK_REASSESSMENT_FINAL,
    FAMILY_RISK_REASSESSMENT_FOLLOW_UP,
    SAFE_C_DECISION,
    SAFETY_OUT_OF_HOME_DECISION,
  ].map((t) => [t.key, t]),
);

const served = (def: FormDefinition) => ({
  version: 1,
  definition: {
    ...def,
    sections: def.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) =>
        f.decision ? { ...f, decision: { ...f.decision, resolved: TABLES[f.decision.table] } } : f,
      ),
    })),
    ...(def.scoring
      ? {
          scoring: {
            ...def.scoring,
            resolved: { points: TABLES[def.scoring.points], level: TABLES[def.scoring.level] },
          },
        }
      : {}),
  },
});

export const SAFETY_RISK_FORMS: Record<string, ReturnType<typeof served>> = Object.fromEntries(
  [FAMILY_RISK, FAMILY_RISK_REASSESSMENT, SAFETY_IN_HOME, SAFETY_OUT_OF_HOME].map((d) => [d.key, served(d)]),
);

const entry = (template: string, form: string, extra: object) => ({
  template,
  form,
  dueDays: 0,
  dueOn: iso(240),
  perChild: false,
  offered: true,
  ...extra,
});

/** A CPS case offering the four rebuilt instruments; nothing recorded yet. */
export const SAFETY_RISK_CASE = {
  ...ASSESSMENT_CASE,
  assessments: [],
  assessmentCatalogue: [
    entry('mfira', FAMILY_RISK.key, { category: 'risk', result: 'mfira', reviewedDate: true }),
    entry('md-family-risk-reassessment', FAMILY_RISK_REASSESSMENT.key, { category: '', result: 'decision' }),
    entry('safe-c', SAFETY_IN_HOME.key, { category: 'safety', result: 'safe-c', perChild: true }),
    entry('safe-c-ohp', SAFETY_OUT_OF_HOME.key, { category: 'safety', result: 'decision', perChild: true }),
  ],
};

export const SAFETY_RISK_CODES: Record<string, { key: string; label: string }[]> = {
  ...Object.fromEntries(
    ASSESSMENT_CJAMS_CODE_TABLES.map((t) => [t.key, t.values.map((v) => ({ key: v.key, label: v.label }))]),
  ),
  'yes-no': ASSESSMENT_CODES['yes-no']!,
  'risk-level': ASSESSMENT_CODES['risk-level']!,
  'assessment-type': [
    { key: 'mfira', label: 'Family Risk Assessment' },
    { key: 'md-family-risk-reassessment', label: 'Family Risk Reassessment' },
    { key: 'safe-c', label: 'Safety Assessment' },
    { key: 'safe-c-ohp', label: 'Safety Assessment: Out-of-Home Placement' },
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

/** The increment 204 pre-fill: the child is placed with a synthetic resource home. */
export const SAFETY_RISK_CONTEXT = {
  recordType: 'investigation.case',
  caseId: CASE.id,
  caseNumber: 'CPS-26-00001',
  worker: null,
  supervisor: null,
  headOfHouseholdPersonId: PERSONS.parent.id,
  program: null,
  healthIncluded: false,
  persons: [
    person(PERSONS.child, {
      relationshipToHoh: 'Child',
      placement: {
        resource: 'SYN Resource Home',
        address: '1 Synthetic Way, Testville',
        setting: 'foster-home',
        startOn: '2026-10-01',
      },
    }),
    person(PERSONS.parent, { relationshipToHoh: 'Self' }),
  ],
};
