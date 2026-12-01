import type { Condition, DecisionTable } from '@ccwis/engine-rules';

const ANY: Condition = { any: true };

/**
 * The CJAMS "18-21" person tab (increment 97; CJAMS screen-to-column mapping P549–P553): for a youth
 * aged 18 to 21, whether each extended foster care condition of 42 U.S.C. 675(8)(B)(iv) is met, shown
 * Yes or No from the person's Education, Employment and Health records. Which record counts for which
 * condition is configuration; the five conditions are federal (CORE).
 */

/** The ages the tab shows for (CJAMS: 18 to 21). */
export const EXTENDED_CARE_SETTINGS: DecisionTable = {
  key: 'person.extended-care-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'from-age', when: [{ eq: 'from-age' }], then: { value: 18 } },
    { id: 'to-age', when: [{ eq: 'to-age' }], then: { value: 21 } },
  ],
};

/**
 * Which current record meets which condition. Facts: the record kind (education, income, health),
 * its code (enrollment, income source, record type) and, for income, the hours worked a month.
 */
export const EXTENDED_CARE_CONDITIONS: DecisionTable = {
  key: 'person.extended-care-conditions',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['kind', 'code', 'hours'],
  outputs: ['condition'],
  rules: [
    {
      id: 'secondary',
      when: [{ eq: 'education' }, { eq: 'secondary' }, ANY],
      then: { condition: 'secondary' },
    },
    {
      id: 'post-secondary',
      when: [{ eq: 'education' }, { in: ['post-secondary', 'college'] }, ANY],
      then: { condition: 'post-secondary' },
    },
    {
      id: 'employment-program',
      when: [{ eq: 'income' }, { eq: 'employment-program' }, ANY],
      then: { condition: 'employment-program' },
    },
    {
      id: 'employed-80',
      when: [{ eq: 'income' }, { in: ['employment', 'self-employment'] }, { gte: 80 }],
      then: { condition: 'employed-80' },
    },
    {
      id: 'medical-condition',
      when: [{ eq: 'health' }, { eq: 'condition' }, ANY],
      then: { condition: 'medical-condition' },
    },
  ],
};

export const EXTENDED_CARE_RULES = [EXTENDED_CARE_SETTINGS, EXTENDED_CARE_CONDITIONS] as const;

export const EXTENDED_CARE_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    // CJAMS wording (mapping sheet P549–P553), in the federal order.
    key: 'extended-care-condition',
    label: 'Extended foster care condition',
    values: [
      { key: 'secondary', label: 'Youth completing secondary school or equivalent' },
      { key: 'post-secondary', label: 'Youth enrolled in post-secondary or vocational school' },
      {
        key: 'employment-program',
        label: 'Youth participating in a program or activity that promotes or removes barriers to employment',
      },
      { key: 'employed-80', label: 'Youth employed at least 80 hours per month' },
      {
        key: 'medical-condition',
        label: 'Youth incapable of any of the above due to a documented medical condition',
      },
    ],
  },
];
