import { CODES } from './fixtures-cps-ir';
import { RECORD_CODES } from './fixtures-records';
import { CASEWORK_CODES } from './fixtures-casework';
import { PURPOSE_CODES } from './fixtures-info-referral';
import { REMOVAL_CODES } from './fixtures-removal';
import { PERSON_CODES } from './fixtures-person';
import { COURT_CODES } from './fixtures-court';
import { IVE_CODES } from './fixtures-ive';
import { ICWA_CODES } from './fixtures-icwa';
import { SEN_CODES } from './fixtures-sen';
import { CONTACT_CODES } from './fixtures-contacts';
import { KIN_CODES } from './fixtures-kinship';
import { ADOPTION_CODES } from './fixtures-adoption';
import { PLACEMENT_PLAN_CODES } from './fixtures-placement-plan';
import { ANCILLARY_CODES } from './fixtures-purchases';
import { FINANCE_CONTROL_CODES } from './fixtures-finance-controls';
import { RECEIVABLE_CJAMS_CODES } from './fixtures-receivable-accounts';
import { CALCULATOR_CODES } from './fixtures-calculators';
import { ICPC_CODES } from './fixtures-icpc';
import { CREDIT_CODES } from './fixtures-credit';
import { QA_CODES } from './fixtures-qa';
import { ESIGN_CODES } from './fixtures-esign';
import { SDM_CODES } from './fixtures-sdm';
import { SERVICE_PLAN_CODES } from './fixtures-service-plan';
import { FINDINGS_CODES } from './fixtures-findings';
import { PAYABLES_CODES } from './fixtures-payables';
import { HISTORY_CODES } from './fixtures-history';

/** Code tables of the fixtures, looked up in this order (the first fixture that has the table answers). */
export const CODE_SOURCES: readonly Record<string, unknown>[] = [
  CODES,
  PAYABLES_CODES,
  HISTORY_CODES,
  RECORD_CODES,
  CASEWORK_CODES,
  PURPOSE_CODES,
  REMOVAL_CODES,
  PERSON_CODES,
  COURT_CODES,
  IVE_CODES,
  ICWA_CODES,
  SEN_CODES,
  CONTACT_CODES,
  KIN_CODES,
  ADOPTION_CODES,
  PLACEMENT_PLAN_CODES,
  ANCILLARY_CODES,
  FINANCE_CONTROL_CODES,
  RECEIVABLE_CJAMS_CODES,
  CALCULATOR_CODES,
  ICPC_CODES,
  CREDIT_CODES,
  QA_CODES,
  ESIGN_CODES,
  SDM_CODES,
  SERVICE_PLAN_CODES,
  FINDINGS_CODES,
];
