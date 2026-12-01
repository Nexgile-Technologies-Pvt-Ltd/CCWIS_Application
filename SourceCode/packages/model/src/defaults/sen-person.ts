import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 173 (CJAMS "SEN - Substance Exposed New Born Case" document; regression suites, sheet
 * "Risk of Harm" TC_001 r11, r15, r72-73): the person's substance-exposed newborn flag.
 *
 * - `eligible-under-days`: the "Substance exposed newborn" checkbox can be ticked only for a child
 *   younger than this many days ("less than 65 days").
 * - `historic-after-days`: the flag becomes "Historic Substance Exposed" this many days after it
 *   was added ("90 days have passed since the SEN flag was initially added").
 * - `historic-age-days`: ... or once the child is older than this many days ("exceeds 120 days").
 * - `historic-sub-area`: ... or once the person's program assignment with this sub program area has
 *   ended ("Services to Families with Children - Intake").
 * Otherwise a flagged person is an "Active Substance Exposed Newborn".
 */
export const SEN_PERSON_SETTINGS: DecisionTable = {
  key: 'person.sen-settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'eligible-under-days', when: [{ eq: 'eligible-under-days' }], then: { value: 65 } },
    { id: 'historic-after-days', when: [{ eq: 'historic-after-days' }], then: { value: 90 } },
    { id: 'historic-age-days', when: [{ eq: 'historic-age-days' }], then: { value: 120 } },
    {
      id: 'historic-sub-area',
      when: [{ eq: 'historic-sub-area' }],
      then: { value: 'services-to-family-and-children' },
    },
  ],
};

export const SEN_PERSON_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // TC_001 r11 "Select Substance Class": the sources do not print the list. SYN placeholders the
    // agency replaces (open question; the Person Profile document's "Mother's use while pregnant"
    // list may be it).
    key: 'sen-substance-class',
    label: 'Substance class',
    values: [
      { key: 'syn-substance-class-a', label: 'SYN substance class A (placeholder)' },
      { key: 'syn-substance-class-b', label: 'SYN substance class B (placeholder)' },
      { key: 'syn-substance-class-c', label: 'SYN substance class C (placeholder)' },
    ],
  },
  {
    // Increment 190 (SEN-44; CJAMS Person Profile document, Health / Birth / Neonatal Information,
    // "Medical Conditions for Children"): the medical condition of a health record.
    key: 'child-medical-condition',
    label: 'Medical condition for children',
    values: [
      { key: 'prematurity', label: 'Prematurity' },
      { key: 'sen-fasd-signs', label: 'SEN/Fetal Alcohol Spectrum Signs/Symptoms' },
      { key: 'sen-positive-substance-screen', label: 'SEN/Positive Substance Screen' },
      { key: 'sen-substance-withdrawal', label: 'SEN/Substance Withdrawal Symptoms' },
    ],
  },
];

export const SEN_PERSON_RULES = [SEN_PERSON_SETTINGS] as const;
