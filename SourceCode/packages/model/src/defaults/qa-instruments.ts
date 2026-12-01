import type { FieldDefinition, FormDefinition, SectionDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * QA case review instruments (increment 163; Minnesota RFP flow `mn-wf-qa-case-review`, model2
 * `mn-qa-case-review` "Instrument (CFSR OSRI / state)", "Item", "Rating"). An instrument is a form
 * definition, versioned per agency like every form: each section with rated items is an outcome,
 * each item is a field on the `qa-rating` scale, and an item rated "Area needing improvement" asks
 * for its rationale. Which items apply to a case, and how item ratings roll up to the outcome
 * rating, are decision tables.
 *
 * The product default follows the structure of the federal Child and Family Services Review (45 CFR
 * 1355.31–1355.37): seven outcomes, items 1–18. The item text is the product's own short wording, not
 * the federal instrument's; an agency loads its own instrument text through configuration.
 */
const item = (n: number, label: string): FieldDefinition[] => [
  { key: `item-${n}`, label: `Item ${n}. ${label}`, type: 'radio', required: true, codeTable: 'qa-rating' },
  {
    key: `item-${n}-rationale`,
    label: `Why item ${n} needs improvement`,
    type: 'textarea',
    required: true,
    maxLength: 4000,
    requiredMessage: `Say why item ${n} needs improvement`,
    visibleWhen: { field: `item-${n}`, equals: 'needs-improvement' },
  },
];

const outcome = (key: string, label: string, items: [number, string][]): SectionDefinition => ({
  key,
  label,
  fields: items.flatMap(([n, text]) => item(n, text)),
});

export const QA_INSTRUMENT_CFSR: FormDefinition = {
  key: 'reporting.qa-instrument-cfsr',
  version: 1,
  sections: [
    outcome('safety-1', 'Safety outcome 1: children are protected from maltreatment', [
      [1, 'Reports of maltreatment in the period were responded to within the required time'],
    ]),
    outcome('safety-2', 'Safety outcome 2: children stay safely at home when possible', [
      [2, 'Services were offered to keep the child safe at home and avoid removal or re-entry'],
      [3, 'Risk and safety were assessed and managed throughout the period'],
    ]),
    outcome('permanency-1', 'Permanency outcome 1: children have stable, permanent homes', [
      [4, "The placement was stable, and any move served the child's needs"],
      [5, 'An appropriate permanency goal was set in time'],
      [6, 'Concerted efforts were made to reach the permanency goal in time'],
    ]),
    outcome('permanency-2', 'Permanency outcome 2: family relationships and connections are kept', [
      [7, 'Siblings in care were placed together unless separation was needed'],
      [8, 'Visits with parents and siblings were frequent enough and of good quality'],
      [9, 'Connections to community, culture, faith, school and tribe were kept'],
      [10, 'Relatives were sought and considered for placement'],
      [11, 'The relationship between the child and the parents was supported'],
    ]),
    outcome('well-being-1', "Well-being outcome 1: families can meet their children's needs", [
      [12, 'The needs of the child, the parents and the caregivers were assessed and met'],
      [13, 'The child and the parents took part in case planning'],
      [14, 'Caseworker visits with the child were frequent enough and of good quality'],
      [15, 'Caseworker visits with the parents were frequent enough and of good quality'],
    ]),
    outcome('well-being-2', 'Well-being outcome 2: children get the education services they need', [
      [16, "The child's educational needs were assessed and met"],
    ]),
    outcome('well-being-3', 'Well-being outcome 3: children get the health services they need', [
      [17, "The child's physical and dental health needs were assessed and met"],
      [18, "The child's mental and behavioural health needs were assessed and met"],
    ]),
    {
      key: 'summary',
      label: 'Findings',
      fields: [
        { key: 'findings', label: 'Summary of findings', type: 'textarea', required: true, maxLength: 4000 },
        { key: 'correctiveAction', label: 'Corrective action', type: 'textarea', maxLength: 4000 },
        { key: 'correctiveActionDue', label: 'Corrective action due', type: 'date' },
      ],
    },
  ],
};

/** CFSR items that apply only to a child in foster care during the period under review. */
const FOSTER_CARE_ITEMS = [4, 5, 6, 7, 8, 9, 10, 11].map((n) => `item-${n}`);

/**
 * Which items apply to a sampled case (FIRST hit). Facts: the instrument, the item, whether a child
 * of the case was in an approved placement during the period (`fosterCare`) and the case type. An
 * item that does not apply is shown as not applicable with the reason, and counts as not applicable.
 */
export const QA_ITEM_APPLICABILITY: DecisionTable = {
  key: 'reporting.qa-item-applicability',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['instrument', 'item', 'fosterCare', 'caseType'],
  outputs: ['applicable', 'reason'],
  rules: [
    {
      id: 'foster-care-only',
      when: [{ eq: QA_INSTRUMENT_CFSR.key }, { in: FOSTER_CARE_ITEMS }, { eq: false }, { any: true }],
      then: { applicable: false, reason: 'Applies only to a child in foster care during the period.' },
    },
    {
      id: 'applies',
      when: [{ any: true }, { any: true }, { any: true }, { any: true }],
      then: { applicable: true, reason: '' },
    },
  ],
};

/**
 * How an outcome is rated from its items (FIRST hit): no applicable item, not applicable; every
 * applicable item a strength, substantially achieved; at least one strength, partially achieved;
 * otherwise not achieved. Facts are counts over the outcome's items that apply to the case and that
 * the reviewer did not rate "not applicable".
 */
export const QA_OUTCOME_ROLLUP: DecisionTable = {
  key: 'reporting.qa-outcome-rollup',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['instrument', 'outcome', 'applicable', 'needsImprovement', 'strengths'],
  outputs: ['rating'],
  rules: [
    {
      id: 'none-applicable',
      when: [{ any: true }, { any: true }, { eq: 0 }, { any: true }, { any: true }],
      then: { rating: 'not-applicable' },
    },
    {
      id: 'all-strengths',
      when: [{ any: true }, { any: true }, { any: true }, { eq: 0 }, { gt: 0 }],
      then: { rating: 'substantially-achieved' },
    },
    {
      id: 'some-strengths',
      when: [{ any: true }, { any: true }, { any: true }, { any: true }, { gt: 0 }],
      then: { rating: 'partially-achieved' },
    },
    {
      id: 'no-strength',
      when: [{ any: true }, { any: true }, { any: true }, { any: true }, { any: true }],
      then: { rating: 'not-achieved' },
    },
  ],
};

/**
 * Review settings: the instrument new cycles use, and whether the case's worker and supervisor see
 * a finished review (`after-approval`, the default, or `never`).
 */
export const QA_REVIEW_SETTINGS: DecisionTable = {
  key: 'reporting.qa-review-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'instrument', when: [{ eq: 'instrument' }], then: { value: QA_INSTRUMENT_CFSR.key } },
    { id: 'share-with-case-team', when: [{ eq: 'share-with-case-team' }], then: { value: 'after-approval' } },
  ],
};

/**
 * One sampled case's review: the QA lead assigns a reviewer, the reviewer saves drafts and submits,
 * a QA supervisor (not the reviewer) approves or returns it (45 CFR 1355.52(d): data quality reviews).
 */
export const QA_REVIEW: WorkflowDefinition = {
  key: 'reporting.qa-review',
  version: 1,
  initial: 'pending',
  states: [
    { key: 'pending', label: 'Not assigned' },
    { key: 'assigned', label: 'Assigned' },
    { key: 'submitted', label: 'Waiting for approval' },
    { key: 'returned', label: 'Returned to the reviewer' },
    { key: 'approved', label: 'Approved', terminal: true },
  ],
  transitions: [
    {
      action: 'assign',
      from: ['pending', 'assigned', 'returned'],
      to: 'assigned',
      roles: ['reporting.qa-review.manage'],
    },
    { action: 'submit', from: ['assigned', 'returned'], to: 'submitted', roles: ['reporting.qa-review.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['reporting.qa-review.manage'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['reporting.qa-review.manage'] },
  ],
};

export const QA_INSTRUMENT_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'qa-outcome-rating',
    label: 'QA review outcome rating',
    values: [
      { key: 'substantially-achieved', label: 'Substantially achieved' },
      { key: 'partially-achieved', label: 'Partially achieved' },
      { key: 'not-achieved', label: 'Not achieved' },
      { key: 'not-applicable', label: 'Not applicable' },
    ],
  },
];

export const QA_INSTRUMENT_RULES = [QA_ITEM_APPLICABILITY, QA_OUTCOME_ROLLUP, QA_REVIEW_SETTINGS] as const;
export const QA_INSTRUMENT_FORMS = [QA_INSTRUMENT_CFSR] as const;
export const QA_INSTRUMENT_WORKFLOWS = [QA_REVIEW] as const;
