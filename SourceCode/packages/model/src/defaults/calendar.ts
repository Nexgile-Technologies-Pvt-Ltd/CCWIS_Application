import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 130: the agency's holidays, skipped when timers count business days (for example the
 * SAFE-C due date and ICWA notice deadlines, "excluding weekends and holidays"). The key is the date
 * the office is closed (yyyy-mm-dd, the observed day when the holiday falls on a weekend).
 *
 * PRODUCT DEFAULT: the US federal holidays for 2026 and 2027. State holidays differ (for example
 * Lincoln's Birthday or Truman Day); each agency replaces or extends this list every year through
 * a change package.
 */
export const CALENDAR_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'agency-holiday',
    label: 'Agency holidays (office closed)',
    values: [
      { key: '2026-01-01', label: "New Year's Day" },
      { key: '2026-01-19', label: 'Martin Luther King Jr. Day' },
      { key: '2026-02-16', label: "Washington's Birthday" },
      { key: '2026-05-25', label: 'Memorial Day' },
      { key: '2026-06-19', label: 'Juneteenth' },
      { key: '2026-07-03', label: 'Independence Day (observed)' },
      { key: '2026-09-07', label: 'Labor Day' },
      { key: '2026-10-12', label: 'Columbus Day' },
      { key: '2026-11-11', label: 'Veterans Day' },
      { key: '2026-11-26', label: 'Thanksgiving Day' },
      { key: '2026-12-25', label: 'Christmas Day' },
      { key: '2027-01-01', label: "New Year's Day" },
      { key: '2027-01-18', label: 'Martin Luther King Jr. Day' },
      { key: '2027-02-15', label: "Washington's Birthday" },
      { key: '2027-05-31', label: 'Memorial Day' },
      { key: '2027-06-18', label: 'Juneteenth (observed)' },
      { key: '2027-07-05', label: 'Independence Day (observed)' },
      { key: '2027-09-06', label: 'Labor Day' },
      { key: '2027-10-11', label: 'Columbus Day' },
      { key: '2027-11-11', label: 'Veterans Day' },
      { key: '2027-11-25', label: 'Thanksgiving Day' },
      { key: '2027-12-24', label: 'Christmas Day (observed)' },
      { key: '2027-12-31', label: "New Year's Day 2028 (observed)" },
    ],
  },
];
