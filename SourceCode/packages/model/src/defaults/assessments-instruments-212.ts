import { CANS_CODE_TABLES } from './assessments-cans-common.js';
import { CANS_QI_RULE } from './assessments-cans-ohp.js';
import {
  DV_LETHALITY_CODE_TABLES,
  DV_LETHALITY_LEVEL,
  DV_LETHALITY_POINTS,
  DV_LETHALITY_RESULT,
} from './assessments-dv-lethality.js';

/**
 * Increment 212: the decision tables and code tables of the CANS out-of-home, CANS-F and domestic
 * violence lethality forms (the forms themselves are in the form registry).
 */
export const INSTRUMENTS_212_RULES = [
  DV_LETHALITY_POINTS,
  DV_LETHALITY_LEVEL,
  DV_LETHALITY_RESULT,
  CANS_QI_RULE,
] as const;

export const INSTRUMENTS_212_CODE_TABLES = [...CANS_CODE_TABLES, ...DV_LETHALITY_CODE_TABLES] as const;
