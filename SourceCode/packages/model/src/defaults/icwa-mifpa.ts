import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * MIFPA early notice to tribes (increment 80; product owner Q22-3, "check the MN requirements and
 * build it accordingly"). Beyond ICWA's notices of court proceedings, Minnesota requires notice to
 * every possible tribe, by telephone and by email or fax:
 * - within 24 hours of a family assessment or investigation (Minn. Stat. 260.761 subd. 2(a); 260E.18);
 * - within 7 days when the child receives services (260.761 subd. 2(b));
 * - within 7 days, excluding weekends and holidays, of a voluntary foster care placement (260.765 subd. 2);
 * - within 24 hours of a report that the child is missing (260.761 subd. 8, 2024).
 * Another state sets its own events off (`enabled` no) or changes the times. Holidays are not yet
 * modelled: business days count weekdays.
 */
export const ICWA_NOTICE_TIMEFRAMES: DecisionTable = {
  key: 'icwa.notice-timeframes',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['event'],
  outputs: ['enabled', 'hours', 'businessDays', 'ruleRef'],
  rules: [
    {
      id: 'assessment',
      when: [{ eq: 'assessment' }],
      then: { enabled: 'yes', hours: 24, businessDays: 0, ruleRef: 'Minn. Stat. 260.761 subd. 2(a)' },
    },
    {
      id: 'services',
      when: [{ eq: 'services' }],
      then: { enabled: 'yes', hours: 168, businessDays: 0, ruleRef: 'Minn. Stat. 260.761 subd. 2(b)' },
    },
    {
      id: 'voluntary-placement',
      when: [{ eq: 'voluntary-placement' }],
      then: { enabled: 'yes', hours: 0, businessDays: 7, ruleRef: 'Minn. Stat. 260.765 subd. 2' },
    },
    {
      id: 'missing-child',
      when: [{ eq: 'missing-child' }],
      then: { enabled: 'yes', hours: 24, businessDays: 0, ruleRef: 'Minn. Stat. 260.761 subd. 8' },
    },
  ],
};

export const ICWA_MIFPA_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'early-notice-event',
    label: 'Why the tribe is notified (MIFPA)',
    values: [
      { key: 'assessment', label: 'Family assessment or investigation' },
      { key: 'services', label: 'The child receives services' },
      { key: 'voluntary-placement', label: 'Voluntary foster care placement' },
      { key: 'missing-child', label: 'The child is missing' },
    ],
  },
  {
    key: 'early-notice-written',
    label: 'Written notice sent by',
    values: [
      { key: 'email', label: 'Email' },
      { key: 'fax', label: 'Fax' },
    ],
  },
];

export const ICWA_MIFPA_RULES = [ICWA_NOTICE_TIMEFRAMES] as const;
