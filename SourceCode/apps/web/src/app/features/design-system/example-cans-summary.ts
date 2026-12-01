import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';

/**
 * Increment 212: a compact SYNTHETIC rated form for the CANS Summary Sheet example on the
 * design-system page (generic item names; the product's CANS form is served by the API).
 */
const SCALE = {
  showValues: true,
  anchors: [0, 1, 2, 3].map((value) => ({ value, label: `Point ${value}` })),
};
const rating = (key: string, label: string) => ({ key, label, type: 'rating' as const, scale: SCALE });
const NEEDS = 'Actionable Needs';
const youth = [{ fields: ['need1', 'need2', 'need3'] }];
const caregiver = [
  { section: 'plan', fields: ['cgNeed'], suffix: ' - PP{n}' },
  { section: 'current', fields: ['cgNeed'], suffix: ' - CCG' },
];

export const EXAMPLE_CANS_FORM: FormDefinition = {
  key: 'example.cans-summary',
  version: 1,
  sections: [
    {
      key: 'items',
      label: 'Items',
      fields: [
        rating('need1', 'Example need one'),
        rating('need2', 'Example need two'),
        rating('need3', 'Example need three'),
        rating('strength1', 'Example strength one'),
        rating('strength2', 'Example strength two'),
        {
          ...rating('trauma1', 'Example experience'),
          scale: { anchors: [0, 1].map((value) => ({ value, label: `${value}` })) },
        },
        { key: 'qiLevel', label: 'Level (QI entry)', type: 'select', codeTable: 'example-level' },
      ],
    },
    {
      key: 'current',
      label: 'Current caregivers',
      repeat: { persons: 'case.persons', personLabel: 'Caregiver', addLabel: 'Add caregiver' },
      fields: [rating('cgNeed', 'Example caregiver need')],
    },
    {
      key: 'plan',
      label: 'Permanency plan',
      repeat: { persons: 'case.persons', personLabel: 'Caregiver', addLabel: 'Add caregiver' },
      fields: [rating('cgNeed', 'Example caregiver need')],
    },
  ],
  ratingSummary: {
    rows: [
      {
        key: 'centerpiece',
        label: 'Centerpiece of the Plan',
        group: 'USEFUL STRENGTH',
        values: [0],
        sources: [{ fields: ['strength1', 'strength2'] }],
      },
      {
        key: 'used',
        label: 'Strength used in the Plan',
        group: 'USEFUL STRENGTH',
        values: [1],
        sources: [{ fields: ['strength1', 'strength2'] }],
      },
      {
        key: 'trauma',
        label: 'Trauma experiences',
        group: 'TRAUMA EXPERIENCES (OVER LIFETIME)',
        values: [1],
        sources: [{ fields: ['trauma1'] }],
      },
      {
        key: 'youthAction',
        label: 'Action Needed (Youth)',
        group: NEEDS,
        values: [2],
        actionable: 'action',
        sources: youth,
      },
      {
        key: 'youthImmediate',
        label: 'Immediate/Intensive Action Needed (Youth)',
        group: NEEDS,
        values: [3],
        actionable: 'immediate',
        sources: youth,
      },
      {
        key: 'caregiverAction',
        label: 'Action Needed (Caregiver)',
        group: NEEDS,
        values: [2],
        actionable: 'action',
        sources: caregiver,
      },
      {
        key: 'caregiverImmediate',
        label: 'Immediate/Intensive Action Needed (Caregiver)',
        group: NEEDS,
        values: [3],
        actionable: 'immediate',
        sources: caregiver,
      },
    ],
    rule: {
      label: 'For Use By Qualified Individual (QI) Only',
      table: 'example.qi',
      outputs: [
        {
          key: 'level',
          label: 'Service Intensity Need Level',
          codeTable: 'example-level',
          manual: 'qiLevel',
        },
      ],
      resolved: {
        key: 'example.qi',
        version: 1,
        hitPolicy: 'FIRST',
        inputs: ['youthImmediate'],
        outputs: ['level'],
        rules: [
          { id: 'high', when: [{ gte: 1 }], then: { level: 'high' } },
          { id: 'low', when: [{ any: true }], then: { level: 'low' } },
        ],
      },
    },
  },
};

export const EXAMPLE_CANS_ANSWERS: FormResponse = {
  need1: 2,
  need2: 3,
  need3: 0,
  strength1: 0,
  strength2: 1,
  trauma1: 1,
  current: [{ person: 'SYN-P2', cgNeed: 2 }],
  plan: [{ person: 'SYN-P2', cgNeed: 3 }],
};

const LEVELS: Readonly<Record<string, string>> = { high: 'High', low: 'Low' };
export const exampleCansLabel = (_table: string, key: string): string => LEVELS[key] ?? key;
