import type { DecisionTable } from '@ccwis/engine-rules';
import type { FormDefinition } from '@ccwis/engine-forms';
import { APPROVAL_FIELDS, prefilled } from './assessments-common.js';
import { registeredFormKey } from './assessments-forms.index.js';

/**
 * Increment 154: the assessment template catalogue, as the "Assessment Template" grid shows it on
 * the CPS case (video v1 @40m38s–40m40s, @43m22s, @51m46s) and on the in-home service case (video v3
 * @37m42s–39m06s, @44m42s): every TITLE in the reference order, the DUE DAYS where the grid shows
 * them, and the rows with no launch icon (read-only legacy templates).
 *
 * Increment 201 (catalogue v4): a template's form comes from the form registry
 * (`assessments-forms.index.ts`); a template with no registered form gets the PLACEHOLDER form the
 * agency replaces with its own (when it was completed, by whom, a summary, the completed form
 * attached from the case's Documents, and the approval section). Nothing of the instruments' content
 * is invented. v4 adds `noApproval` (completed on save), `programAreas` (program-assignment gating),
 * `reassessEveryMonths` (recurring reassessment) and `group` (code table `assessment-group`).
 *
 * Licensed instruments (CANS-F, CANS out-of-home, LAP, NCFAS) are catalogue entries an agency enables
 * once it has the licence and its form (product-owner decision 2026-10-19: CANS-F is agency-added).
 * The product ships them off (`enabled: false`). Increment 212 (owner decision Q5, 2026-11-04):
 * CANS out-of-home, CANS-F and LAP (the lethality screen) are on, with the reference videos' wording
 * as swappable form definitions; NCFAS, the legacy family functioning tool, stays read-only.
 */
export interface CjamsTemplate {
  /** The code (assessment-type, inhome-assessment-type) and the catalogue key. */
  readonly key: string;
  /** The reference TITLE. */
  readonly title: string;
  /** What it counts as for completion: safety, risk, or '' (nothing). */
  readonly category?: string;
  /** DUE DAYS on the CPS grid (0 = blank). */
  readonly dueDays?: number;
  readonly perChild?: boolean;
  readonly result?: string;
  readonly reviewedDate?: boolean;
  /** No launch icon in the reference: listed only where prior instances exist, never started. */
  readonly legacy?: boolean;
  /** A licensed instrument: off until the agency enables it with its form. */
  readonly licensed?: boolean;
  /** Increment 201 (A-4): no supervisor approval; Completed on save. */
  readonly noApproval?: boolean;
  /** Increment 201 (A-3): offered only where the case has one of these program areas ([] = every case). */
  readonly programAreas?: readonly string[];
  /** Increment 201 (A-6): due again N months after the last approved instance (0 = never). */
  readonly reassessEveryMonths?: number;
  /** Increment 201: the purpose group (code table `assessment-group`). */
  readonly group: AssessmentGroup;
  /** Offered on the CPS case (assessment-type) and on the in-home case (inhome-assessment-type). */
  readonly cps: boolean;
  readonly inHome: boolean;
}

export type AssessmentGroup =
  'safety-risk' | 'needs-strengths' | 'placement-education' | 'transition' | 'screening' | 'legacy';

/** Increment 201 (A-3): the program areas the in-home and out-of-home versions are offered to. */
const IN_HOME = ['in-home-services', 'child-protection'] as const;
const OUT_OF_HOME = ['out-of-home'] as const;

const T = (t: CjamsTemplate) => t;

/** The reference order (alphabetical by title, as both grids list them). */
export const CJAMS_TEMPLATES: readonly CjamsTemplate[] = [
  T({ key: 'pads', title: 'Caregiver Substance Use Screening', group: 'screening', cps: true, inHome: true }),
  T({
    key: 'bid-educational-placement',
    title: 'Best Interest Determination for Educational Placement',
    programAreas: OUT_OF_HOME,
    group: 'placement-education',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'cans-ohp',
    title: 'CANS-Out of Home Placement Service',
    // Increment 212 (Q5): on, with the reference videos' wording; actionable needs as the result.
    result: 'cans',
    programAreas: OUT_OF_HOME,
    reassessEveryMonths: 6,
    group: 'needs-strengths',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'cans-f',
    title: 'CANS-F',
    dueDays: 60,
    // Increment 212 (Q5): on, with the reference videos' wording; actionable needs as the result.
    result: 'cans',
    programAreas: IN_HOME,
    reassessEveryMonths: 6,
    group: 'needs-strengths',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'facilitated-meeting-referral',
    title: 'Facilitated Meeting Referral Form',
    group: 'placement-education',
    cps: false,
    inHome: true,
  }),
  T({
    key: 'home-health-report',
    title: 'Home Health Report',
    group: 'safety-risk',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'lap',
    title: 'LAP (Lethality Assessment Program)',
    // Increment 212 (Q5): the domestic violence lethality screen, on both case types; the result is
    // "Check one" (High-Danger based on score or on first responder belief, or not High-Danger).
    result: 'dv-lethality',
    group: 'screening',
    cps: true,
    inHome: true,
  }),
  // Increment 208: youth aged 14 and over in out-of-home care (the ages: rule assessment.youth-ages).
  T({
    key: 'life-skills',
    title: 'Life Skills Assessment',
    programAreas: OUT_OF_HOME,
    group: 'transition',
    cps: false,
    inHome: true,
  }),
  T({
    key: 'dv-lethality-legacy',
    title: 'Domestic Violence Lethality Screen (Legacy)',
    legacy: true,
    group: 'legacy',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'md-family-risk-reassessment',
    title: 'Family Risk Reassessment',
    dueDays: 60,
    // Increment 211b: the final risk level from the form's decision field.
    result: 'decision',
    group: 'safety-risk',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'mfira',
    title: 'Family Risk Assessment',
    category: 'risk',
    dueDays: 60,
    result: 'mfira',
    reviewedDate: true,
    group: 'safety-risk',
    cps: true,
    inHome: true,
  }),
  T({ key: 'ncfas', title: 'NCFAS', legacy: true, licensed: true, group: 'legacy', cps: true, inHome: true }),
  T({
    key: 'placement-entry-exit-notification',
    title: 'Notification of Placement-Entry and Exit Receipt',
    group: 'placement-education',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'placement-request-attachment-a',
    title: 'Placement Request Form - Attachment A',
    group: 'placement-education',
    cps: false,
    inHome: true,
  }),
  T({
    key: 'qi-assessment-attachment-b',
    title: 'Qualified Individual (QI) Assessment - Attachment B',
    legacy: true,
    group: 'legacy',
    cps: false,
    inHome: true,
  }),
  T({
    key: 'qyit',
    title: 'Quick Youth Indicators for Trafficking (QYIT)',
    group: 'screening',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'cst-screening-interview',
    title: 'Sex Trafficking(CST) Screening Interview',
    legacy: true,
    group: 'legacy',
    cps: true,
    inHome: true,
  }),
  // Increment 201 (owner decision Q1, 2026-11-04): also an assessment type (the court module keeps
  // its own shelter care form); a placeholder form until an instrument batch fills it in.
  T({
    key: 'shelter-care-authorization',
    title: 'Shelter Care Authorization and Date of Hearing',
    group: 'placement-education',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'ready-by-21-exit-survey',
    title: 'Transition to Adulthood Exit Survey',
    noApproval: true,
    group: 'transition',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'risk-assessment-legacy',
    title: 'Risk Assessment Legacy',
    legacy: true,
    group: 'legacy',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'safe-c',
    title: 'Safety Assessment',
    category: 'safety',
    dueDays: 10,
    perChild: true,
    result: 'safe-c',
    programAreas: IN_HOME,
    group: 'safety-risk',
    cps: true,
    inHome: true,
  }),
  // Increment 154: no DUE DAYS on either grid (v1 @40m40s, v3 @44m42s); was 10.
  T({
    key: 'safe-c-ohp',
    title: 'Safety Assessment: Out-of-Home Placement',
    category: 'safety',
    perChild: true,
    // Increment 211d: safe or unsafe from the form's decision field (labelled as a safety decision).
    result: 'decision',
    programAreas: OUT_OF_HOME,
    group: 'safety-risk',
    cps: true,
    inHome: true,
  }),
  T({
    key: 'sila',
    // Increment 208: the generic label of the application (youth aged 16–21; the key is kept).
    title: 'Supervised Independent Living Arrangement Application',
    group: 'transition',
    cps: false,
    inHome: true,
  }),
  T({
    key: 'transportation-plan-school-of-origin',
    title: 'Transportation Plan Form Attending School of Origin from Out-of-Home Placement',
    programAreas: OUT_OF_HOME,
    group: 'placement-education',
    cps: false,
    inHome: true,
  }),
];

/** The form of a template: its registered form, else its placeholder `assessment.<key>`. */
export const formOf = (t: Pick<CjamsTemplate, 'key'>) => registeredFormKey(t.key) ?? `assessment.${t.key}`;

const outputsOf = (t: CjamsTemplate) => ({
  form: formOf(t),
  category: t.category ?? '',
  dueDays: t.dueDays ?? 0,
  perChild: t.perChild ?? false,
  result: t.result ?? '',
  reviewedDate: t.reviewedDate ?? false,
  legacy: t.legacy ?? false,
  enabled: !t.licensed,
  noApproval: t.noApproval ?? false,
  // A comma-separated list (decision-table outputs are scalars); '' = offered on every case.
  programAreas: (t.programAreas ?? []).join(','),
  reassessEveryMonths: t.reassessEveryMonths ?? 0,
  group: t.group,
});

/**
 * The catalogue (assessment.catalogue v4): each template's form, what it counts as, due days, per
 * child, how its result is worked out ('' = the answer named "decision" or "riskLevel"), the
 * supervisor's reviewed date (increment 147), `legacy` and `enabled` (increment 154), and
 * (increment 201) `noApproval`, `programAreas`, `reassessEveryMonths` and `group`. The product's own
 * generic safety and risk assessments keep their rows (CPS-AR and CPS risk of harm).
 */
const row = (t: CjamsTemplate) => ({ id: t.key, when: [{ eq: t.key }], then: outputsOf(t) });
const generic = (key: string, form: string, category: string, dueDays: number, perChild: boolean) => ({
  id: key,
  when: [{ eq: key }],
  then: {
    ...outputsOf({
      key,
      title: key,
      category,
      dueDays,
      perChild,
      group: 'safety-risk',
      cps: true,
      inHome: false,
    }),
    form,
  },
});
export const ASSESSMENT_CATALOGUE: DecisionTable = {
  key: 'assessment.catalogue',
  version: 4,
  hitPolicy: 'FIRST',
  inputs: ['template'],
  outputs: [
    'form',
    'category',
    'dueDays',
    'perChild',
    'result',
    'reviewedDate',
    'legacy',
    'enabled',
    'noApproval',
    'programAreas',
    'reassessEveryMonths',
    'group',
  ],
  rules: [
    ...CJAMS_TEMPLATES.map(row),
    generic('safety', 'cps-ir.safety-assessment', 'safety', 10, true),
    generic('risk', 'cps-ir.risk-assessment', 'risk', 60, false),
  ],
};

/**
 * The placeholder form of a template with no registered form: a generic header the agency replaces
 * with its own form (configuration). "Attachment" picks a document already uploaded to the case's
 * Documents (`case.documents`). Increment 201 (A-10): it ends with the Approval section (the worker's
 * name, comments and signature; the supervisor's name unless the template needs no approval).
 */
export const placeholderForm = (t: CjamsTemplate): FormDefinition => ({
  key: formOf(t),
  version: 2,
  sections: [
    {
      key: 'form',
      label: t.title,
      fields: [
        {
          key: 'about',
          label: 'Agency form',
          type: 'guidance',
          text:
            'Your agency supplies this form. Upload the completed form to the case Documents and ' +
            'attach it here, with the date it was completed and a summary.',
        },
        {
          key: 'completedOn',
          label: 'Date Completed',
          type: 'date',
          required: true,
          requiredMessage: 'Please select Date Completed',
        },
        prefilled('completedBy', 'Completed By', 'user.name'),
        {
          key: 'summary',
          label: 'Summary',
          type: 'textarea',
          required: true,
          maxLength: 4000,
          requiredMessage: 'Please enter Summary',
        },
        { key: 'attachment', label: 'Attachment', type: 'select', optionsFrom: 'case.documents' },
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      fields: APPROVAL_FIELDS.filter((f) => !t.noApproval || f.key !== 'supervisorName'),
    },
  ],
});

/** Placeholder forms for every template without a registered form (legacy ones too: read-only view). */
export const TEMPLATE_PLACEHOLDER_FORMS: readonly FormDefinition[] = CJAMS_TEMPLATES.filter(
  (t) => !registeredFormKey(t.key),
).map(placeholderForm);

/** The templates each case kind offers, in the reference order, labelled with the reference titles. */
export const cpsTemplateValues = () =>
  CJAMS_TEMPLATES.filter((t) => t.cps).map((t) => ({ key: t.key, label: t.title }));
export const inHomeTemplateValues = () =>
  CJAMS_TEMPLATES.filter((t) => t.inHome).map((t) => ({ key: t.key, label: t.title }));
