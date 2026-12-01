import type { FormDefinition } from '@ccwis/engine-forms';
import { BEST_INTEREST, BID_FOLLOW_UP } from '../../../packages/model/src/defaults/assessments-education';
import { TRANSPORTATION_PLAN } from '../../../packages/model/src/defaults/assessments-education-transport';
import { INSTRUMENTS_207_208_CODE_TABLES } from '../../../packages/model/src/defaults/assessments-instruments-207-208';
import {
  LIFE_SKILLS,
  LIFE_SKILLS_LEVEL,
  LIFE_SKILLS_POINTS,
} from '../../../packages/model/src/defaults/assessments-transition';
import { SILA_APPLICATION } from '../../../packages/model/src/defaults/assessments-transition-sila';
import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { screeningContext } from './fixtures-screening';

/**
 * Increments 207 and 208: the education and transition instruments as the server serves them (the
 * product-default definitions themselves, with the follow-up table and the life skills scoring
 * tables attached), on a synthetic out-of-home service case whose child has a school and grade in
 * the pre-fill context. Synthetic data only.
 */
const served = (def: FormDefinition) => ({ version: def.version, definition: def });

const BID: FormDefinition = {
  ...BEST_INTEREST,
  sections: BEST_INTEREST.sections.map((s) => ({
    ...s,
    fields: s.fields.map((f) =>
      f.type === 'decision' && f.decision
        ? { ...f, decision: { ...f.decision, resolved: BID_FOLLOW_UP } }
        : f,
    ),
  })),
};
const SKILLS: FormDefinition = {
  ...LIFE_SKILLS,
  scoring: { ...LIFE_SKILLS.scoring!, resolved: { points: LIFE_SKILLS_POINTS, level: LIFE_SKILLS_LEVEL } },
};

export const EDUCATION_FORMS: Record<string, unknown> = {
  [BID.key]: served(BID),
  [TRANSPORTATION_PLAN.key]: served(TRANSPORTATION_PLAN),
  [SKILLS.key]: served(SKILLS),
  [SILA_APPLICATION.key]: served(SILA_APPLICATION),
};

const LABELS = [
  { key: 'bid-educational-placement', label: 'Best Interest Determination for Educational Placement' },
  { key: 'life-skills', label: 'Life Skills Assessment' },
  { key: 'sila', label: 'Supervised Independent Living Arrangement Application' },
  {
    key: 'transportation-plan-school-of-origin',
    label: 'Transportation Plan Form Attending School of Origin from Out-of-Home Placement',
  },
];
export const EDUCATION_CODES: Record<string, { key: string; label: string }[]> = {
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'assessment-follow-up': [
    { key: 'none', label: 'No follow-up' },
    { key: 'in-home-safety-assessment', label: 'In-home safety assessment required' },
    {
      key: 'transportation-plan-school-of-origin',
      label: 'Transportation plan for attending the school of origin suggested',
    },
  ],
  'inhome-assessment-type': LABELS,
  ...Object.fromEntries(INSTRUMENTS_207_208_CODE_TABLES.map((t) => [t.key, [...t.values]])),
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
  programAreas: template === 'sila' ? [] : ['out-of-home'],
});

export const EDUCATION_SERVICE_CASE = {
  ...SERVICE_CASE_OPEN,
  assessments: {
    templates: [
      entry('bid-educational-placement', BID.key),
      entry('life-skills', SKILLS.key),
      entry('sila', SILA_APPLICATION.key),
      entry('transportation-plan-school-of-origin', TRANSPORTATION_PLAN.key),
    ],
    items: [],
    due: [],
  },
};

/** The screening pre-fill, with the child's current school and grade (Education). */
export const educationContext = (caseId: string) => {
  const base = screeningContext(caseId, 'casework.service-case');
  return {
    ...base,
    persons: base.persons.map((p, i) =>
      i === 0 ? { ...p, school: { name: 'SYN Middle School', grade: null } } : p,
    ),
  };
};
