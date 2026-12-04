import { CPS_AR_FORMS, CPS_AR_RULES, CPS_AR_WORKFLOWS } from './cps-ar.js';
import { CPS_ROH_FORMS, CPS_ROH_RULES, CPS_ROH_WORKFLOWS } from './cps-roh.js';
import { CPS_IR_CODE_TABLES, type CodeTableDefault } from './cps-ir.code-tables.js';
import { CPS_IR_FORMS, INSTRUMENT_CODE_TABLES } from './cps-ir.forms.js';
import { CPS_IR_RULES } from './cps-ir.rules.js';
import { APPEAL_CODE_TABLES, APPEAL_FORMS, APPEAL_RULES } from './cps-appeals.js';
import { SDM_CODE_TABLES, SDM_FORMS, SDM_RULES } from './cps-ir.sdm.js';
import { PERSON_CJAMS_CODE_TABLES, PERSON_CJAMS_RULES } from './person-cjams.js';
import { CPS_COMPLETION_CODE_TABLES, CPS_COMPLETION_FORMS, CPS_COMPLETION_RULES } from './cps-completion.js';
import {
  ASSESSMENT_CJAMS_CODE_TABLES,
  ASSESSMENT_CJAMS_FORMS,
  ASSESSMENT_CJAMS_RULES,
} from './assessments-cjams.js';
import { SERVICE_PLAN_CJAMS_CODE_TABLES, SERVICE_PLAN_CJAMS_RULES } from './service-plan-cjams.js';
import { CASEWORK_CLOSURE_CODE_TABLES, CASEWORK_CLOSURE_RULES } from './casework-closure-cjams.js';
import { WORK_INBOX_CODE_TABLES, WORK_INBOX_RULES } from './work-inbox.js';
import { NOTIFY_CODE_TABLES, NOTIFY_RULES } from './notify.js';
import { WORKLOAD_RULES } from './workload.js';
import { EXTENDED_CARE_CODE_TABLES, EXTENDED_CARE_RULES } from './extended-care.js';
import { FINDING_NOTICE_CODE_TABLES, FINDING_NOTICE_RULES } from './finding-notices.js';
import { CASE_RECORD_CODE_TABLES, CASE_RECORD_FORMS, CASE_RECORD_RULES } from './case-records.js';
import { PERSON_RECORD_CODE_TABLES, PERSON_RECORD_FORMS, PERSON_RECORD_RULES } from './person-records.js';
import { ORG_UNIT_CODE_TABLES } from './org-units.js';
import { CPS_IR_WORKFLOWS } from './cps-ir.workflows.js';
import {
  INFO_REFERRAL_CODE_TABLES,
  INFO_REFERRAL_FORMS,
  INFO_REFERRAL_RULES,
  INFO_REFERRAL_WORKFLOWS,
} from './info-referral.js';
import { CONTACT_CODE_TABLES, CONTACT_RULES } from './contacts.js';
import { MOBILE_RULES } from './mobile.js';
import { PERSON_MATCHING_RULES } from './person-matching.js';
import { CALENDAR_CODE_TABLES } from './calendar.js';
import { AUDIT_RULES } from './audit.js';
import { COURT_CODE_TABLES, COURT_RULES } from './court.js';
import { FINANCE_CODE_TABLES, FINANCE_RULES, FINANCE_WORKFLOWS } from './finance.js';
import { ADOPTION_CODE_TABLES, ADOPTION_FORMS, ADOPTION_RULES, ADOPTION_WORKFLOWS } from './adoption.js';
import {
  PLACEMENT_MATCHING_FORMS,
  PLACEMENT_MATCHING_RULES,
  PLACEMENT_SEARCH_CODE_TABLES,
} from './placement-matching.js';
import { SWITCH_RULES } from './switches.js';
import { PROGRAM_ASSIGNMENT_RULES } from './program-assignments.js';
import { AFCARS_RULES, AFCARS_WORKFLOWS } from './afcars.js';
import { NYTD_CODE_TABLES, NYTD_FORMS, NYTD_RULES, NYTD_WORKFLOWS } from './nytd.js';
import { GUARDIANSHIP_FORMS, GUARDIANSHIP_RULES, GUARDIANSHIP_WORKFLOWS } from './guardianship.js';
import {
  PURCHASE_AUTHORIZATION_CODE_TABLES,
  PURCHASE_AUTHORIZATION_RULES,
  PURCHASE_AUTHORIZATION_WORKFLOWS,
} from './purchase-authorization.js';
import {
  FINANCE_CONTROL_CODE_TABLES,
  FINANCE_CONTROL_RULES,
  FINANCE_CONTROL_WORKFLOWS,
} from './finance-controls.js';
import { FINANCE_PAYABLES_CODE_TABLES, FINANCE_PAYABLES_RULES } from './finance-payables.js';
import { RECEIVABLE_CJAMS_CODE_TABLES, RECEIVABLE_CJAMS_RULES } from './receivables-cjams.js';
import { ANCILLARY_CODE_TABLES, ANCILLARY_RULES, ANCILLARY_WORKFLOWS } from './ancillary.js';
import { RECEIVABLE_CODE_TABLES, RECEIVABLE_RULES, RECEIVABLE_WORKFLOWS } from './receivables.js';
import { PROVIDER_CODE_TABLES, PROVIDER_RULES } from './provider.js';
import { ESIGN_CODE_TABLES, ESIGN_RULES, ESIGN_WORKFLOWS } from './esign.js';
import { DOCUMENT_CODE_TABLES, DOCUMENT_RULES } from './documents.js';
import { VENDOR_CODE_TABLES, VENDOR_RULES, VENDOR_WORKFLOWS } from './vendor.js';
import { ICPC_CODE_TABLES, ICPC_RULES, ICPC_WORKFLOWS } from './icpc.js';
import { CREDIT_CHECK_CODE_TABLES, CREDIT_CHECK_RULES, CREDIT_CHECK_WORKFLOWS } from './credit-check.js';
import { QA_CODE_TABLES, QA_FORMS, QA_RULES, QA_WORKFLOWS } from './qa-review.js';
import {
  QA_INSTRUMENT_CODE_TABLES,
  QA_INSTRUMENT_FORMS,
  QA_INSTRUMENT_RULES,
  QA_INSTRUMENT_WORKFLOWS,
} from './qa-instruments.js';
import {
  PLACEMENT_PLAN_CODE_TABLES,
  PLACEMENT_PLAN_FORMS,
  PLACEMENT_PLAN_RULES,
  PLACEMENT_PLAN_WORKFLOWS,
} from './placement-plan.js';
import {
  COURT_PERMANENCY_CODE_TABLES,
  COURT_PERMANENCY_FORMS,
  COURT_PERMANENCY_RULES,
} from './court-permanency.js';
import { KIN_CODE_TABLES, KIN_FORMS, KIN_RULES, KIN_WORKFLOWS } from './kinship.js';
import { ICWA_CODE_TABLES, ICWA_RULES, ICWA_WORKFLOWS } from './icwa.js';
import { ICWA_RECORDS_CODE_TABLES, ICWA_RECORDS_RULES, ICWA_RECORDS_WORKFLOWS } from './icwa-records.js';
import { ICWA_MIFPA_CODE_TABLES, ICWA_MIFPA_RULES } from './icwa-mifpa.js';
import { ICWA_COURT_CODE_TABLES, ICWA_COURT_RULES } from './icwa-mifpa-court.js';
import { IVE_CODE_TABLES, IVE_FORMS, IVE_RULES, IVE_WORKFLOWS } from './ive.js';
import {
  IVE_ASSISTANCE_CODE_TABLES,
  IVE_ASSISTANCE_RULES,
  IVE_ASSISTANCE_WORKFLOWS,
} from './ive-assistance.js';
import { IVE_ASSISTANCE_FORMS } from './ive-assistance-forms.js';
import { DEEMING_CODE_TABLES, DEEMING_RULES } from './ive-deeming.js';
import { CHILD_CARE_CODE_TABLES, CHILD_CARE_RULES } from './child-care.js';
import {
  PERMANENCY_CODE_TABLES,
  PERMANENCY_FORMS,
  PERMANENCY_RULES,
  PERMANENCY_WORKFLOWS,
} from './permanency.js';
import { PERSON_CODE_TABLES, PERSON_RULES } from './person.js';
import { PERSON_HEALTH_CODE_TABLES, PERSON_HEALTH_RULES } from './person-health.js';
import { PERSON_PROFILE_CODE_TABLES, PERSON_PROFILE_RULES } from './person-profile.js';
import {
  PERSON_EDUCATION_CODE_TABLES,
  PERSON_EDUCATION_FORMS,
  PERSON_EDUCATION_RULES,
} from './person-education.js';
import { REMOVAL_CODE_TABLES, REMOVAL_RULES, REMOVAL_WORKFLOWS } from './removal.js';
import { SEN_CODE_TABLES, SEN_FORMS, SEN_RULES, SEN_WORKFLOWS } from './sen.js';
import { RFS_CODE_TABLES, RFS_FORMS, RFS_RULES, RFS_WORKFLOWS } from './rfs.js';
import { ROA_CODE_TABLES, ROA_CPS_FORMS, ROA_CPS_RULES, ROA_CPS_WORKFLOWS } from './roa-cps.js';
import { INTAKE_FIELDS_CODE_TABLES, INTAKE_FIELDS_RULES } from './intake-fields.js';
import { INTAKE_LIST_CODE_TABLES } from './intake-lists.js';
import { SEN_PERSON_CODE_TABLES, SEN_PERSON_RULES } from './sen-person.js';
import { ROH_SERVICE_RULES, ROH_SERVICE_WORKFLOWS } from './roh-service-case.js';
import { ASSIGNMENT_RULES_RULES } from './assignment-rules.js';
import { CASE_QUICK_PERSON_WORKFLOWS } from './case-quick-persons.js';
import { OOH_REQUIREMENTS_RULES } from './ooh-requirements.js';
import { VISITATION_CODE_TABLES, VISITATION_RULES } from './visitation.js';
import { SERVICE_LOG_CODE_TABLES, SERVICE_LOG_RULES } from './service-log.js';
import { PLAN_TIME_FRAME_RULES } from './plan-time-frames.js';
import { CASE_PLAN_CODE_TABLES, CASE_PLAN_FORMS, CASE_PLAN_RULES, CASE_PLAN_WORKFLOWS } from './case-plan.js';
import {
  TRANSITION_PLAN_CODE_TABLES,
  TRANSITION_PLAN_FORMS,
  TRANSITION_PLAN_RULES,
  TRANSITION_PLAN_WORKFLOWS,
} from './transition-plan.js';
import { PLACEMENT_CATEGORY_CODE_TABLES, PLACEMENT_CATEGORY_RULES } from './placement-categories.js';
// Increment 271 (ADR-014): the guardianship and adoption subsidy model.
import { SUBSIDY_CODE_TABLES, SUBSIDY_RULES, SUBSIDY_WORKFLOWS } from './subsidy.js';
// Increment 274: the guardianship agreement's finalization checklist.
import { SUBSIDY_274_FORMS } from './subsidy-274.js';
// Increment 277 (Q7): the annual review forms of both programs.
import { SUBSIDY_277_FORMS } from './subsidy-277.js';

export * from './exports.js';

/**
 * The product-default configuration release: everything an agency gets before its own change
 * packages. Provisioning loads it as one promoted package authored by the product release.
 */
export const PRODUCT_DEFAULTS = {
  // Demo validation step 1 (videos 1, 9, 10) and step 2: video 15a (placement structures Agency Foster Home,
  // Emergency Foster Care), video 3 and video 15b.
  // CPS intake and CW-ASMT casework client defects (2026-11): relationship types, assessment labels and
  // the safety assessment's required fields.
  // CCWIS Field mobile app (2026-12): mobile.settings and mobile.conflict-rules; the worker-safety
  // notification types safety-overdue and safety-emergency (notify.templates, notify.type-settings).
  release: '2026.11-increment-289-mobile-field-app',
  workflows: [
    ...CPS_IR_WORKFLOWS,
    ...CPS_AR_WORKFLOWS,
    ...CPS_ROH_WORKFLOWS,
    ...ROH_SERVICE_WORKFLOWS,
    ...CASE_QUICK_PERSON_WORKFLOWS,
    ...INFO_REFERRAL_WORKFLOWS,
    ...ROA_CPS_WORKFLOWS,
    ...RFS_WORKFLOWS,
    ...REMOVAL_WORKFLOWS,
    ...PERMANENCY_WORKFLOWS,
    ...IVE_WORKFLOWS,
    ...IVE_ASSISTANCE_WORKFLOWS,
    ...FINANCE_WORKFLOWS,
    ...ICWA_WORKFLOWS,
    ...ICWA_RECORDS_WORKFLOWS,
    ...SEN_WORKFLOWS,
    ...KIN_WORKFLOWS,
    ...ADOPTION_WORKFLOWS,
    ...PLACEMENT_PLAN_WORKFLOWS,
    ...AFCARS_WORKFLOWS,
    ...NYTD_WORKFLOWS,
    ...GUARDIANSHIP_WORKFLOWS,
    ...PURCHASE_AUTHORIZATION_WORKFLOWS,
    ...ANCILLARY_WORKFLOWS,
    ...RECEIVABLE_WORKFLOWS,
    ...FINANCE_CONTROL_WORKFLOWS,
    ...ESIGN_WORKFLOWS,
    ...VENDOR_WORKFLOWS,
    ...ICPC_WORKFLOWS,
    ...CREDIT_CHECK_WORKFLOWS,
    ...QA_WORKFLOWS,
    ...QA_INSTRUMENT_WORKFLOWS,
    ...CASE_PLAN_WORKFLOWS,
    ...TRANSITION_PLAN_WORKFLOWS,
    ...SUBSIDY_WORKFLOWS,
  ],
  rules: [
    ...CPS_IR_RULES,
    ...APPEAL_RULES,
    ...SDM_RULES,
    ...PERSON_CJAMS_RULES,
    ...CPS_COMPLETION_RULES,
    ...ASSESSMENT_CJAMS_RULES,
    ...CASEWORK_CLOSURE_RULES,
    ...WORK_INBOX_RULES,
    ...NOTIFY_RULES,
    ...WORKLOAD_RULES,
    ...EXTENDED_CARE_RULES,
    ...FINDING_NOTICE_RULES,
    ...CASE_RECORD_RULES,
    ...PERSON_RECORD_RULES,
    ...CPS_AR_RULES,
    ...CPS_ROH_RULES,
    ...ROH_SERVICE_RULES,
    ...ASSIGNMENT_RULES_RULES,
    ...INFO_REFERRAL_RULES,
    ...INTAKE_FIELDS_RULES,
    ...ROA_CPS_RULES,
    ...RFS_RULES,
    ...SERVICE_PLAN_CJAMS_RULES,
    ...REMOVAL_RULES,
    ...COURT_RULES,
    ...PERMANENCY_RULES,
    ...IVE_RULES,
    ...IVE_ASSISTANCE_RULES,
    ...DEEMING_RULES,
    ...FINANCE_RULES,
    ...ICWA_RULES,
    ...ICWA_RECORDS_RULES,
    ...ICWA_MIFPA_RULES,
    ...ICWA_COURT_RULES,
    ...CONTACT_RULES,
    // CCWIS Field mobile app: mobile.settings and mobile.conflict-rules (technical documentation C3, C17).
    ...MOBILE_RULES,
    ...PERSON_MATCHING_RULES,
    ...AUDIT_RULES,
    ...KIN_RULES,
    ...ADOPTION_RULES,
    ...PLACEMENT_MATCHING_RULES,
    ...SWITCH_RULES,
    ...PROGRAM_ASSIGNMENT_RULES,
    ...COURT_PERMANENCY_RULES,
    ...SEN_RULES,
    ...PLACEMENT_PLAN_RULES,
    ...AFCARS_RULES,
    ...NYTD_RULES,
    ...GUARDIANSHIP_RULES,
    ...PURCHASE_AUTHORIZATION_RULES,
    ...ANCILLARY_RULES,
    ...CHILD_CARE_RULES,
    ...RECEIVABLE_RULES,
    ...FINANCE_CONTROL_RULES,
    ...FINANCE_PAYABLES_RULES,
    ...RECEIVABLE_CJAMS_RULES,
    ...PROVIDER_RULES,
    ...ESIGN_RULES,
    ...VENDOR_RULES,
    ...ICPC_RULES,
    ...CREDIT_CHECK_RULES,
    ...QA_RULES,
    ...QA_INSTRUMENT_RULES,
    ...PERSON_RULES,
    ...PERSON_PROFILE_RULES,
    ...SEN_PERSON_RULES,
    ...PERSON_EDUCATION_RULES,
    ...DOCUMENT_RULES,
    ...OOH_REQUIREMENTS_RULES,
    ...VISITATION_RULES,
    ...SERVICE_LOG_RULES,
    ...PLAN_TIME_FRAME_RULES,
    ...CASE_PLAN_RULES,
    ...TRANSITION_PLAN_RULES,
    ...PLACEMENT_CATEGORY_RULES,
    ...PERSON_HEALTH_RULES,
    ...SUBSIDY_RULES,
  ],
  forms: [
    ...GUARDIANSHIP_FORMS,
    ...PERMANENCY_FORMS,
    ...CPS_IR_FORMS,
    ...APPEAL_FORMS,
    ...SDM_FORMS,
    ...CPS_COMPLETION_FORMS,
    ...CASE_RECORD_FORMS,
    ...PERSON_RECORD_FORMS,
    ...NYTD_FORMS,
    ...PERSON_EDUCATION_FORMS,
    ...ASSESSMENT_CJAMS_FORMS,
    ...QA_FORMS,
    ...QA_INSTRUMENT_FORMS,
    ...CPS_AR_FORMS,
    ...CPS_ROH_FORMS,
    ...INFO_REFERRAL_FORMS,
    ...ROA_CPS_FORMS,
    ...RFS_FORMS,
    ...IVE_FORMS,
    ...IVE_ASSISTANCE_FORMS,
    ...SEN_FORMS,
    ...KIN_FORMS,
    ...ADOPTION_FORMS,
    ...PLACEMENT_MATCHING_FORMS,
    ...COURT_PERMANENCY_FORMS,
    ...PLACEMENT_PLAN_FORMS,
    ...CASE_PLAN_FORMS,
    ...TRANSITION_PLAN_FORMS,
    ...SUBSIDY_274_FORMS,
    ...SUBSIDY_277_FORMS,
  ],
  codeTables: [
    ...CPS_IR_CODE_TABLES,
    ...APPEAL_CODE_TABLES,
    ...ORG_UNIT_CODE_TABLES,
    ...SDM_CODE_TABLES,
    ...PERSON_CJAMS_CODE_TABLES,
    ...CPS_COMPLETION_CODE_TABLES,
    ...ASSESSMENT_CJAMS_CODE_TABLES,
    ...SERVICE_PLAN_CJAMS_CODE_TABLES,
    ...CASEWORK_CLOSURE_CODE_TABLES,
    ...WORK_INBOX_CODE_TABLES,
    ...NOTIFY_CODE_TABLES,
    ...EXTENDED_CARE_CODE_TABLES,
    ...FINDING_NOTICE_CODE_TABLES,
    ...CASE_RECORD_CODE_TABLES,
    ...PERSON_RECORD_CODE_TABLES,
    ...NYTD_CODE_TABLES,
    ...INSTRUMENT_CODE_TABLES,
    ...INFO_REFERRAL_CODE_TABLES,
    ...INTAKE_FIELDS_CODE_TABLES,
    ...INTAKE_LIST_CODE_TABLES,
    ...SEN_PERSON_CODE_TABLES,
    ...ROA_CODE_TABLES,
    ...RFS_CODE_TABLES,
    ...REMOVAL_CODE_TABLES,
    ...PERSON_CODE_TABLES,
    ...PERSON_PROFILE_CODE_TABLES,
    ...PERSON_EDUCATION_CODE_TABLES,
    ...COURT_CODE_TABLES,
    ...PERMANENCY_CODE_TABLES,
    ...IVE_CODE_TABLES,
    ...IVE_ASSISTANCE_CODE_TABLES,
    ...DEEMING_CODE_TABLES,
    ...FINANCE_CODE_TABLES,
    ...ICWA_CODE_TABLES,
    ...ICWA_RECORDS_CODE_TABLES,
    ...ICWA_MIFPA_CODE_TABLES,
    ...ICWA_COURT_CODE_TABLES,
    ...SEN_CODE_TABLES,
    ...CONTACT_CODE_TABLES,
    ...PLACEMENT_SEARCH_CODE_TABLES,
    ...PROVIDER_CODE_TABLES,
    ...CALENDAR_CODE_TABLES,
    ...KIN_CODE_TABLES,
    ...ADOPTION_CODE_TABLES,
    ...COURT_PERMANENCY_CODE_TABLES,
    ...PLACEMENT_PLAN_CODE_TABLES,
    ...ANCILLARY_CODE_TABLES,
    ...CHILD_CARE_CODE_TABLES,
    ...RECEIVABLE_CODE_TABLES,
    ...FINANCE_CONTROL_CODE_TABLES,
    ...FINANCE_PAYABLES_CODE_TABLES,
    ...RECEIVABLE_CJAMS_CODE_TABLES,
    ...PURCHASE_AUTHORIZATION_CODE_TABLES,
    ...ESIGN_CODE_TABLES,
    ...DOCUMENT_CODE_TABLES,
    ...VENDOR_CODE_TABLES,
    ...ICPC_CODE_TABLES,
    ...CREDIT_CHECK_CODE_TABLES,
    ...QA_CODE_TABLES,
    ...QA_INSTRUMENT_CODE_TABLES,
    ...VISITATION_CODE_TABLES,
    ...SERVICE_LOG_CODE_TABLES,
    ...CASE_PLAN_CODE_TABLES,
    ...TRANSITION_PLAN_CODE_TABLES,
    ...PLACEMENT_CATEGORY_CODE_TABLES,
    ...PERSON_HEALTH_CODE_TABLES,
    ...SUBSIDY_CODE_TABLES,
  ] as readonly CodeTableDefault[],
} as const;

export { ROLE_GRANTS } from './role-grants.js';
