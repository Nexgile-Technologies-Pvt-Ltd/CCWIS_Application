import type { DecisionRule, DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 233 (out-of-home spec OOH-2, OOH-3, OOH-4; part B: B6 next steps, B12 six-month service
 * plan review, B15 ongoing requirements): what a child in out-of-home care needs, when, and where it
 * is recorded. One row per checklist item. The evaluator (`ooh-requirements.ts` in the casework
 * module) reads the rows of one phase at a time (`phase` input, COLLECT) and ticks each item from
 * the facts the registered fact sources report; a fact no source reports yet is shown as "not
 * tracked yet", never done or overdue.
 *
 * Outputs:
 * - `item`, `label`, `order`: the item and its place in the widget.
 * - `fact`: the fact key that meets it. `a|b` means either; a key also matches its sub-keys
 *   (`court.hearing-held` matches `court.hearing-held.adjudicatory`).
 * - `anchor`: what the due date counts from: `removal` (the removal date) or `placement` (the start
 *   of the current placement or living arrangement). With `minAge`, the anchor moves to the birthday
 *   at that age when it is later (the youth transition plan from 14).
 * - `offsetDays`: days from the anchor to the first due date; null = no due date (recorded at
 *   entry or throughout, never overdue).
 * - `recurrenceMonths`: 0 = once; n = again n months after the last one.
 * - `countFrom`: `ever` (a record from before the anchor counts, such as a petition filed before the
 *   removal) or `anchor` (only records on or after the anchor count).
 * - `minAge`, `maxAge`: the item applies only at these ages (null = any); otherwise "not applicable".
 * - `dueSoonDays`: how many days before the due date the item shows as due soon.
 * - `link`: where the item is recorded: `case/<tab>` (a service case tab) or `person/<section>`
 *   (the child's person profile).
 *
 * The offsets and anchors are the product defaults from OOH-2..4 (gap brief Q-A1, still open): the
 * walkthrough gives the 5-day physical, the first 60 days, adjudication after 30 days, monthly
 * face-to-face visits and the 6-month reviews; where it gives no time frame, the item has no due
 * date (entry items) or recurs monthly (contacts), for the agency to confirm. School age is 5.
 */
type Row = {
  readonly item: string;
  readonly label: string;
  readonly fact: string;
  readonly link: string;
  readonly anchor?: 'removal' | 'placement';
  readonly offsetDays?: number | null;
  readonly recurrenceMonths?: number;
  readonly countFrom?: 'ever' | 'anchor';
  readonly minAge?: number | null;
  readonly maxAge?: number | null;
  readonly dueSoonDays?: number;
};

export const OOH_PHASES = ['entry', 'first-60', 'ongoing', 'next-step'] as const;
export type OohPhase = (typeof OOH_PHASES)[number];

const SCHOOL_AGE = 5;

const ENTRY: readonly Row[] = [
  {
    item: 'facilitated-meeting-referral',
    label: 'Facilitated meeting referral',
    fact: 'assessment.facilitated-meeting-referral',
    link: 'case/assessments',
  },
  {
    item: 'placement-request',
    label: 'Placement request form',
    fact: 'assessment.placement-request-attachment-a',
    link: 'case/assessments',
  },
  { item: 'citizenship', label: 'Citizenship', fact: 'person.citizenship', link: 'person/profile' },
  { item: 'petition', label: 'Court petition', fact: 'court.petition', link: 'case/court' },
  { item: 'hearing', label: 'Hearing details', fact: 'court.hearing-held', link: 'case/court' },
  { item: 'court-order', label: 'Court order', fact: 'court.order', link: 'case/court' },
  { item: 'legal-custody', label: 'Legal custody', fact: 'court.custody', link: 'case/court' },
  { item: 'removal', label: 'Child removal', fact: 'removal.removal', link: 'case/removal' },
  {
    item: 'placement',
    label: 'Placement or living arrangement',
    fact: 'removal.placement|removal.living-arrangement',
    link: 'case/removal',
  },
  {
    item: 'safety-assessment',
    label: 'Out-of-home safety assessment for the new placement',
    fact: 'assessment.safe-c-ohp',
    link: 'case/assessments',
    anchor: 'placement',
    countFrom: 'anchor',
  },
  { item: 'health-information', label: 'Health information', fact: 'person.health', link: 'person/health' },
  {
    item: 'physical-5-day',
    label: '5-day physical',
    fact: 'health.exam-5-day',
    link: 'person/health',
    offsetDays: 5,
    countFrom: 'anchor',
  },
  {
    item: 'health-passport',
    label: 'Health passport given to the caregiver',
    fact: 'health.passport',
    link: 'person/health',
    anchor: 'placement',
    countFrom: 'anchor',
  },
  {
    item: 'new-school',
    label: 'Education: the new school',
    fact: 'person.education',
    link: 'person/education',
    countFrom: 'anchor',
    minAge: SCHOOL_AGE,
  },
  {
    item: 'best-interest',
    label: 'Best interest determination for the educational placement',
    fact: 'assessment.bid-educational-placement',
    link: 'case/assessments',
    countFrom: 'anchor',
    minAge: SCHOOL_AGE,
  },
];

const FIRST_60: readonly Row[] = [
  { item: 'cans', label: 'CANS out-of-home', fact: 'assessment.cans-ohp', link: 'case/assessments' },
  {
    item: 'permanency-plan',
    label: 'Permanency plan',
    fact: 'casework.permanency-plan',
    link: 'case/permanency',
  },
  {
    item: 'social-history',
    label: 'Social history',
    fact: 'casework.social-history',
    link: 'case/social-history',
  },
  {
    item: 'adjudication',
    label: 'Adjudication hearing',
    fact: 'court.hearing-held.adjudicatory',
    link: 'case/court',
    offsetDays: 30,
  },
  {
    item: 'disposition',
    label: 'Disposition hearing',
    fact: 'court.hearing-held.disposition',
    link: 'case/court',
    offsetDays: 30,
  },
  { item: 'custody-change', label: 'Legal custody change', fact: 'court.custody', link: 'case/court' },
  {
    item: 'service-plan',
    label: 'Service plan',
    fact: 'casework.service-plan-approved',
    link: 'case/plan',
  },
  {
    item: 'visitation-plan',
    label: 'Visitation plan',
    fact: 'casework.visitation-plan',
    link: 'case/plan',
  },
  { item: 'case-plan', label: 'Case plan (0–60 days)', fact: 'case-plan.approved', link: 'case/case-plan' },
  {
    item: 'medical-exam',
    label: 'Comprehensive medical exam',
    fact: 'health.exam-medical',
    link: 'person/health',
  },
  { item: 'dental-exam', label: 'Dental exam', fact: 'health.exam-dental', link: 'person/health' },
  { item: 'vision-exam', label: 'Vision exam', fact: 'health.exam-vision', link: 'person/health' },
];

const ONGOING: readonly Row[] = [
  {
    item: 'caseworker-visit',
    label: 'Face-to-face visit with the child (monthly)',
    fact: 'contact.caseworker-visit',
    link: 'case/contacts',
    recurrenceMonths: 1,
  },
  {
    item: 'contact-parents',
    label: 'Contact with the parents',
    fact: 'contact.parent',
    link: 'case/contacts',
    recurrenceMonths: 1,
  },
  {
    item: 'contact-caregivers',
    label: 'Contact with the caregivers',
    fact: 'contact.caregiver',
    link: 'case/contacts',
    recurrenceMonths: 1,
  },
  {
    item: 'contact-providers',
    label: 'Contact with the providers',
    fact: 'contact.provider',
    link: 'case/contacts',
    recurrenceMonths: 1,
  },
  { item: 'documents', label: 'Documents', fact: 'documents.case', link: 'case/signatures' },
  { item: 'health-update', label: 'Health updates', fact: 'person.health', link: 'person/health' },
  { item: 'exams', label: 'Exams', fact: 'health.exam-periodic', link: 'person/health' },
  { item: 'medications', label: 'Medications', fact: 'health.medication', link: 'person/health' },
  // Video 10 validation (C-2.5 "OOH schedule: an annual physical, dental twice a year, eyes yearly"):
  // recurring from the removal, then from the latest exam (person.health-ooh-facts gives the facts).
  {
    item: 'physical-yearly',
    label: 'Physical exam (yearly)',
    fact: 'health.exam-physical',
    link: 'person/health',
    recurrenceMonths: 12,
  },
  {
    item: 'dental-6-months',
    label: 'Dental exam (twice a year)',
    fact: 'health.exam-dental',
    link: 'person/health',
    recurrenceMonths: 6,
  },
  {
    item: 'vision-yearly',
    label: 'Vision exam (yearly)',
    fact: 'health.exam-vision',
    link: 'person/health',
    recurrenceMonths: 12,
  },
  {
    item: 'education-update',
    label: 'Education updates',
    fact: 'person.education',
    link: 'person/education',
    minAge: SCHOOL_AGE,
  },
  {
    item: 'safety-assessment-6-month',
    label: 'Out-of-home safety assessment (every 6 months)',
    fact: 'assessment.safe-c-ohp',
    link: 'case/assessments',
    recurrenceMonths: 6,
  },
  {
    item: 'cans-6-month',
    label: 'CANS out-of-home (every 6 months)',
    fact: 'assessment.cans-ohp',
    link: 'case/assessments',
    recurrenceMonths: 6,
  },
  {
    item: 'service-log',
    label: 'Service log (payments)',
    fact: 'casework.service-log',
    link: 'case/services',
  },
  {
    item: 'service-plan-review',
    label: 'Service plan review (every 6 months)',
    fact: 'casework.service-plan-approved',
    link: 'case/plan',
    recurrenceMonths: 6,
  },
  {
    item: 'transition-plan',
    label: 'Youth transition plan (14 and over)',
    fact: 'transition-plan.approved',
    link: 'case/services',
    minAge: 14,
  },
  {
    item: 'court-update',
    label: 'Court and legal status updates',
    fact: 'court.hearing-held',
    link: 'case/court',
    recurrenceMonths: 6,
  },
  {
    item: 'case-plan-review',
    label: 'Case plan review (every 6 months)',
    fact: 'case-plan.approved',
    link: 'case/case-plan',
    recurrenceMonths: 6,
  },
];

/** B6: the placement success dialog's next steps, counted from the start of the current placement. */
const NEXT_STEPS: readonly Row[] = [
  { item: 'court-order-upload', label: 'Court order upload', fact: 'court.order', link: 'case/court' },
  {
    item: 'family-meeting-notes',
    label: 'Family involvement meeting notes',
    fact: 'casework.meeting',
    link: 'case/contacts',
  },
  {
    item: 'health-history',
    label: 'Health history updates for the child',
    fact: 'person.health',
    link: 'person/health',
  },
  {
    item: 'safety-checks',
    label: 'Physical safety checks and reports upload',
    fact: 'assessment.safe-c-ohp',
    link: 'case/assessments',
  },
  {
    item: 'best-interest',
    label: 'Best interest determination assessment',
    fact: 'assessment.bid-educational-placement',
    link: 'case/assessments',
    minAge: SCHOOL_AGE,
  },
  {
    item: 'transportation-plan',
    label: 'Transportation plan',
    fact: 'assessment.transportation-plan-school-of-origin',
    link: 'case/assessments',
    minAge: SCHOOL_AGE,
  },
];

const PHASE_DEFAULTS: Record<
  OohPhase,
  Required<Pick<Row, 'anchor' | 'countFrom' | 'dueSoonDays'>> & {
    offsetDays: number | null;
  }
> = {
  entry: { anchor: 'removal', countFrom: 'ever', offsetDays: null, dueSoonDays: 2 },
  'first-60': { anchor: 'removal', countFrom: 'anchor', offsetDays: 60, dueSoonDays: 14 },
  ongoing: { anchor: 'removal', countFrom: 'anchor', offsetDays: null, dueSoonDays: 7 },
  'next-step': { anchor: 'placement', countFrom: 'anchor', offsetDays: null, dueSoonDays: 0 },
};

function rules(phase: OohPhase, rows: readonly Row[]): DecisionRule[] {
  const d = PHASE_DEFAULTS[phase];
  return rows.map((r, i) => ({
    id: `${phase}-${r.item}`,
    when: [{ eq: phase }],
    then: {
      item: r.item,
      label: r.label,
      order: i + 1,
      fact: r.fact,
      anchor: r.anchor ?? d.anchor,
      offsetDays: r.offsetDays === undefined ? d.offsetDays : r.offsetDays,
      recurrenceMonths: r.recurrenceMonths ?? 0,
      countFrom: r.countFrom ?? d.countFrom,
      minAge: r.minAge ?? null,
      maxAge: r.maxAge ?? null,
      dueSoonDays: r.dueSoonDays ?? d.dueSoonDays,
      link: r.link,
    },
  }));
}

export const OOH_REQUIREMENTS: DecisionTable = {
  key: 'casework.ooh-requirements',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['phase'],
  outputs: [
    'item',
    'label',
    'order',
    'fact',
    'anchor',
    'offsetDays',
    'recurrenceMonths',
    'countFrom',
    'minAge',
    'maxAge',
    'dueSoonDays',
    'link',
  ],
  rules: [
    ...rules('entry', ENTRY),
    ...rules('first-60', FIRST_60),
    ...rules('ongoing', ONGOING),
    ...rules('next-step', NEXT_STEPS),
  ],
};

export const OOH_REQUIREMENTS_RULES: readonly DecisionTable[] = [OOH_REQUIREMENTS];
