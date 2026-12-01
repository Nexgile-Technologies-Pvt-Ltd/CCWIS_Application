import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Organisation unit level names (increment 111). Since increment 133 (F1) each agency defines its
 * own levels, labels, area level and case level in platform.org_level (Organisation units page); this
 * code table is kept for existing references and will be retired.
 */
export const ORG_UNIT_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'org-unit-level',
    label: 'Organisation unit level',
    values: [
      { key: 'state', label: 'State' },
      { key: 'region', label: 'Region' },
      { key: 'county', label: 'County' },
      { key: 'office', label: 'Office' },
      { key: 'unit', label: 'Team (unit)' },
    ],
  },
  // Increment 120 (CJAMS ASSIGNMENTS; Responsibility in the assign modal).
  {
    key: 'assignment-responsibility',
    label: 'Assignment responsibility',
    values: [
      { key: 'primary', label: 'Primary worker' },
      { key: 'family', label: 'Family worker' },
      { key: 'child', label: 'Child worker' },
      { key: 'administrative', label: 'Administrative worker' },
      { key: 'supervisor', label: 'Supervisor' },
      // Increment 209 (Q3): the facilitator a supervisor assigns on accepting a meeting referral.
      { key: 'meeting-facilitator', label: 'Meeting facilitator' },
    ],
  },
  {
    key: 'assignment-end-reason',
    label: 'Why an assignment ended',
    values: [
      { key: 'reassigned', label: 'Reassigned' },
      { key: 'case-closed', label: 'Case closed' },
      { key: 'case-cancelled', label: 'Case cancelled' },
    ],
  },
];
