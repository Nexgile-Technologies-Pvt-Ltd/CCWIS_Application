import type { FormDefinition } from '@ccwis/engine-forms';
import { MFIRA } from './assessments-mfira.js';
import { SAFE_C, SAFE_C_OHP } from './assessments-safe-c.js';
import { FAMILY_RISK } from './assessments-family-risk.js';
import { FAMILY_RISK_REASSESSMENT } from './assessments-family-risk-reassessment.js';
import { SAFETY_IN_HOME } from './assessments-safety-in-home.js';
import { SAFETY_OUT_OF_HOME } from './assessments-safety-out-of-home.js';
import { CANS_F } from './assessments-cans-f.js';
import { CANS_OHP } from './assessments-cans-ohp.js';
import { DV_LETHALITY } from './assessments-dv-lethality.js';
import { EXIT_SURVEY, QYIT } from './assessments-screening-youth.js';
import { BEST_INTEREST } from './assessments-education.js';
import { TRANSPORTATION_PLAN } from './assessments-education-transport.js';
import { LIFE_SKILLS } from './assessments-transition.js';
import { SILA_APPLICATION } from './assessments-transition-sila.js';
import { FACILITATED_MEETING_REFERRAL } from './assessments-meeting-referral.js';
import { PLACEMENT_REQUEST } from './assessments-placement-request.js';
import { HOME_HEALTH_REPORT } from './assessments-home-health.js';
import { PLACEMENT_NOTICE } from './assessments-placement-notice.js';

/**
 * Increment 201: the assessment form registry. A catalogue template's form comes from here; a template
 * with no entry gets the generic placeholder form (`assessment.<key>`, assessments-templates.ts).
 *
 * How a later instrument batch adds a real form (increments 206–212): put the form in its own file
 * (`assessments-<batch>.ts`) and add ONE line to `ASSESSMENT_FORM_REGISTRY` below, for example
 * `{ template: 'qyit', form: QYIT }`. Never edit the catalogue rows for it: the catalogue reads the
 * registry, the placeholder disappears and the product defaults ship the new form.
 *
 * `form` is either the definition itself (shipped with the assessment forms) or `{ key }` for a form
 * the product already ships elsewhere (the substance use screening is also the plan of safe care's).
 */
export interface AssessmentFormEntry {
  /** The catalogue template key (the assessment-type / inhome-assessment-type code). */
  readonly template: string;
  readonly form: FormDefinition | { readonly key: string };
}

export const ASSESSMENT_FORM_REGISTRY: readonly AssessmentFormEntry[] = [
  { template: 'pads', form: { key: 'casework.pads' } },
  { template: 'mfira', form: MFIRA },
  { template: 'safe-c', form: SAFE_C },
  { template: 'safe-c-ohp', form: SAFE_C_OHP },
  // Increment 211: the safety and risk instruments rebuilt from the reference videos (they supersede
  // the three lines above, whose forms keep shipping for the instances given on them).
  { template: 'mfira', form: FAMILY_RISK },
  { template: 'md-family-risk-reassessment', form: FAMILY_RISK_REASSESSMENT },
  { template: 'safe-c', form: SAFETY_IN_HOME },
  { template: 'safe-c-ohp', form: SAFETY_OUT_OF_HOME },
  { template: 'cans-ohp', form: CANS_OHP },
  { template: 'cans-f', form: CANS_F },
  { template: 'lap', form: DV_LETHALITY },
  { template: 'qyit', form: QYIT },
  { template: 'ready-by-21-exit-survey', form: EXIT_SURVEY },
  // Increments 207 and 208: the education and transition instruments.
  { template: 'bid-educational-placement', form: BEST_INTEREST },
  { template: 'transportation-plan-school-of-origin', form: TRANSPORTATION_PLAN },
  { template: 'life-skills', form: LIFE_SKILLS },
  { template: 'sila', form: SILA_APPLICATION },
  // Increments 209-210: the placement instruments.
  { template: 'facilitated-meeting-referral', form: FACILITATED_MEETING_REFERRAL },
  { template: 'placement-request-attachment-a', form: PLACEMENT_REQUEST },
  { template: 'home-health-report', form: HOME_HEALTH_REPORT },
  { template: 'placement-entry-exit-notification', form: PLACEMENT_NOTICE },
];

const isDefinition = (f: AssessmentFormEntry['form']): f is FormDefinition => 'sections' in f;

/**
 * The registered form key of a template, or null when only the placeholder exists. Increment 211: a
 * later line for the same template supersedes an earlier one (a rebuilt instrument); the earlier form
 * still ships (registeredForms), so instances given on it still view with it.
 */
export function registeredFormKey(template: string): string | null {
  return ASSESSMENT_FORM_REGISTRY.findLast((e) => e.template === template)?.form.key ?? null;
}

/** The registered form definitions the assessment defaults ship (one per key). */
export function registeredForms(): FormDefinition[] {
  const out = new Map<string, FormDefinition>();
  for (const e of ASSESSMENT_FORM_REGISTRY) if (isDefinition(e.form)) out.set(e.form.key, e.form);
  return [...out.values()];
}
