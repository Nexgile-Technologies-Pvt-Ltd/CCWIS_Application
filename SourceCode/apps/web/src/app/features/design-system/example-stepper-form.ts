import type { FormContext, OptionItem, RailApproval, RailFollowUp } from '@ccwis/design/angular';
import type { DecisionConfig, FieldDefinition, FormDefinition, RatingAnchor } from '@ccwis/engine-forms';

type DecisionTable = NonNullable<DecisionConfig['resolved']>;

/**
 * Increment 203: an EXAMPLE stepper form for the design-system page, showing every forms feature
 * the instrument batches use — steps with icons and an Approval step last, per-person entries with
 * pre-fill, 0–3 and 5-point rating scales, comments required when a rating is 1–3, "any yes →
 * referral", a live score, level and decision, and a documents checklist with uploads. Synthetic
 * and generic: no licensed item text.
 */
const NEEDS: RatingAnchor[] = [
  { value: 0, label: 'None', hint: 'no evidence' },
  { value: 1, label: 'Monitor', hint: 'watch' },
  { value: 2, label: 'Act', hint: 'plan needed' },
  { value: 3, label: 'Act now', hint: 'immediate' },
];
const FIVE: RatingAnchor[] = ['No', 'Mostly no', 'Somewhat', 'Mostly yes', 'Yes'].map((label, i) => ({
  value: i + 1,
  label,
}));

function needItem(n: number): FieldDefinition[] {
  return [
    {
      key: `need${n}`,
      label: `Example need ${n}`,
      type: 'rating',
      required: true,
      scale: { anchors: NEEDS, showValues: true },
    },
    {
      key: `need${n}Comment`,
      label: `Example need ${n} comment`,
      type: 'textarea',
      requiredWhen: { field: `need${n}`, between: [1, 3] },
      requiredMessage: `A comment is required when example need ${n} is rated 1 to 3`,
    },
  ];
}

const POINTS: DecisionTable = {
  key: 'syn.example-points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: ['need'],
  rules: ['0', '1', '2', '3'].map((a) => ({
    id: `p${a}`,
    when: [{ any: true }, { eq: a }],
    then: { need: Number(a) },
  })),
};
const LEVEL: DecisionTable = {
  key: 'syn.example-level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['need'],
  outputs: ['level'],
  rules: [
    { id: 'high', when: [{ gte: 5 }], then: { level: 'High' } },
    { id: 'moderate', when: [{ gte: 2 }], then: { level: 'Moderate' } },
    { id: 'low', when: [{ any: true }], then: { level: 'Low' } },
  ],
};
const RECOMMEND: DecisionTable = {
  key: 'syn.example-recommendation',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['anyYes', 'level'],
  outputs: ['recommendation'],
  rules: [
    { id: 'yes', when: [{ eq: true }, { any: true }], then: { recommendation: 'refer' } },
    { id: 'high', when: [{ any: true }, { eq: 'High' }], then: { recommendation: 'refer' } },
    { id: 'mod', when: [{ any: true }, { eq: 'Moderate' }], then: { recommendation: 'monitor' } },
    { id: 'none', when: [{ any: true }, { any: true }], then: { recommendation: 'none' } },
  ],
};
const QUESTIONS = ['q1', 'q2', 'q3'];

export const EXAMPLE_FORM: FormDefinition = {
  key: 'syn.example-stepper',
  version: 1,
  stepper: true,
  facts: { anyYes: { anyOf: QUESTIONS, equals: 'yes' } },
  scoring: {
    points: POINTS.key,
    columns: [{ key: 'need', label: 'Need score' }],
    items: [1, 2, 3].map((n) => ({ key: `need${n}`, fields: [`need${n}`] })),
    level: LEVEL.key,
    fact: 'level',
    resolved: { points: POINTS, level: LEVEL },
  },
  sections: [
    {
      key: 'identifying',
      label: 'Identifying information',
      icon: 'identification',
      fields: [
        { key: 'worker', label: 'Worker', type: 'text', prefill: 'user.name', readOnly: true },
        { key: 'caseNumber', label: 'Case number', type: 'text', prefill: 'case.number', readOnly: true },
        { key: 'completedOn', label: 'Date completed', type: 'date', required: true },
      ],
    },
    {
      key: 'clients',
      label: 'Clients',
      icon: 'people',
      required: true,
      repeat: { persons: 'case.persons', personLabel: 'Client', addLabel: 'Add another client' },
      fields: [
        {
          key: 'dob',
          label: 'Date of birth',
          type: 'date',
          fillFrom: { column: 'person', attribute: 'dob' },
        },
        { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'person', attribute: 'age' } },
        {
          key: 'phone',
          label: 'Phone',
          type: 'phone',
          fillFrom: { column: 'person', attribute: 'phone', editable: true },
        },
        {
          key: 'address',
          label: 'Address',
          type: 'text',
          fillFrom: { column: 'person', attribute: 'address', editable: true },
        },
      ],
    },
    {
      key: 'needs',
      label: 'Needs and strengths',
      icon: 'assessment',
      fields: [
        {
          key: 'needsGuide',
          label: 'Rating guide.',
          type: 'guidance',
          text: '0 none, 1 monitor, 2 act, 3 act now. A comment is required for a rating of 1 to 3.',
        },
        ...needItem(1),
        ...needItem(2),
        ...needItem(3),
        {
          key: 'skill',
          label: 'Example skill item',
          type: 'rating',
          required: true,
          scale: { anchors: FIVE },
        },
      ],
    },
    {
      key: 'screening',
      label: 'Screening questions',
      icon: 'help_outline',
      fields: [
        ...QUESTIONS.map((q, i): FieldDefinition => ({
          key: q,
          label: `Example question ${i + 1}`,
          type: 'radio',
          codeTable: 'syn.yes-no',
          required: true,
        })),
        {
          key: 'referral',
          label: 'Referral made',
          type: 'radio',
          codeTable: 'syn.yes-no',
          visibleWhen: { anyOf: QUESTIONS, equals: 'yes' },
          requiredWhen: { anyOf: QUESTIONS, equals: 'yes' },
        },
        {
          key: 'recommendation',
          label: 'Recommendation',
          type: 'decision',
          codeTable: 'syn.recommendation',
          decision: {
            table: RECOMMEND.key,
            output: 'recommendation',
            manual: ['monitor'],
            resolved: RECOMMEND,
          },
        },
      ],
    },
    {
      key: 'documents',
      label: 'Documents',
      icon: 'folder',
      fields: [
        {
          key: 'documents',
          label: 'Required documents',
          type: 'checklist',
          uploads: true,
          documents: [
            { key: 'reportCard', label: 'Report card', required: true },
            { key: 'plan', label: 'Example plan', required: true },
            { key: 'other', label: 'Other' },
          ],
        },
      ],
    },
    {
      key: 'approval',
      label: 'Approval',
      icon: 'verified_user',
      approval: true,
      fields: [
        {
          key: 'routeTo',
          label: 'Route to supervisor',
          type: 'select',
          codeTable: 'syn.supervisors',
          required: true,
        },
        { key: 'workerComments', label: 'Worker comments', type: 'textarea' },
      ],
    },
  ],
};

export const EXAMPLE_OPTIONS: Readonly<Record<string, readonly OptionItem[]>> = {
  'syn.yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'syn.recommendation': [
    { key: 'refer', label: 'Refer for services' },
    { key: 'monitor', label: 'Monitor' },
    { key: 'none', label: 'No action' },
  ],
  'syn.supervisors': [{ key: 'SYN-U2', label: 'SYN Supervisor One' }],
  'case.persons': [
    { key: 'SYN-P1', label: 'SYN Avery Sample' },
    { key: 'SYN-P2', label: 'SYN Jordan Sample' },
  ],
};

export const EXAMPLE_CONTEXT: FormContext = {
  values: { 'user.name': 'SYN Case Worker', 'case.number': 'SYN-CASE-0001' },
  attributes: {
    'SYN-P1': { dob: '2016-03-04', age: '10', phone: '555-0100', address: '1 Example Street' },
    'SYN-P2': { dob: '1992-07-08', age: '34', phone: '555-0101', address: '1 Example Street' },
  },
};

export const EXAMPLE_FOLLOW_UPS: RailFollowUp[] = [
  { key: 'f1', label: 'Safety assessment', detail: 'Due in 5 days' },
  { key: 'f2', label: 'Placement request', detail: 'Completed Oct 30', done: true },
];

export const EXAMPLE_TRAIL: RailApproval[] = [
  { key: 't1', at: 'Oct 30, 2026 09:10', actor: 'SYN Case Worker', action: 'Submitted' },
  {
    key: 't2',
    at: 'Oct 31, 2026 14:02',
    actor: 'SYN Supervisor One',
    action: 'Returned',
    comment: 'Add the second client.',
  },
];
