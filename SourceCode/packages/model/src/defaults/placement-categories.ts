import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 243 (spec part A OOH-27; spec part B, B6): the information panel above the placement
 * search. Each value is one line of the panel, in order: the placement categories, then the rule
 * that a placement is the least restrictive and close to the home community. An agency changes the
 * wording, adds a line or removes one through a change package; the screen shows the table as it is.
 */
export const PLACEMENT_CATEGORY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'placement-category-info',
    label: 'Placement categories (information panel)',
    values: [
      {
        key: 'kinship-care',
        label: 'Kinship care: the child lives with a relative or a close family friend.',
      },
      {
        key: 'resource-home',
        label: 'Regular or traditional foster care: a licensed resource home.',
      },
      {
        key: 'treatment-foster-care',
        label: 'Treatment foster care: a resource home with added therapeutic support.',
      },
      {
        key: 'group-residential',
        label: 'Group home or residential treatment centre.',
      },
      {
        key: 'least-restrictive',
        label:
          'Choose the least restrictive placement that meets the child’s needs, as close as possible to the home community.',
      },
    ],
  },
];

// Where living arrangements are entered is casework.living-arrangement-entry (increment 229).
export const PLACEMENT_CATEGORY_RULES: readonly DecisionTable[] = [];
