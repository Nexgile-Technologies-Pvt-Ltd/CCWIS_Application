import { PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { HealthController } from './health/health.controller.js';
import { REQUIRED_PERMISSION } from './modules/authz/authz.api.js';
import { ChangePackageController } from './modules/config/internal/change-package.controller.js';
import { CodeTableController } from './modules/config/internal/code-table.controller.js';
import { DocumentsController } from './modules/documents/internal/documents.controller.js';
import { DocumentVersionsController } from './modules/documents/internal/document-versions.controller.js';
import { LegalHoldsController } from './modules/documents/internal/legal-holds.controller.js';
import { SessionController } from './modules/platform/internal/session.controller.js';
import { IS_PUBLIC } from './modules/platform/platform.api.js';
import { SearchController } from './modules/search/internal/search.controller.js';
import { InboxController } from './modules/notify/internal/inbox.controller.js';
import { MobileController } from './modules/mobile/internal/mobile.controller.js';
import { SafetyController } from './modules/mobile/internal/safety-views.js';
import { UserDirectoryController } from './modules/authz/internal/user-directory.js';
import { UserStatusController } from './modules/authz/internal/user-status.js';
import { UserContactController } from './modules/authz/internal/user-contact.js';
import { OrgUnitsController } from './modules/platform/internal/org-units.js';
import { OrgLevelsController } from './modules/platform/internal/org-levels.js';
import { BrandingController } from './modules/platform/internal/branding.js';
import { AuditController } from './modules/audit/internal/audit.service.js';
import { ReportRestrictedController } from './modules/intake/internal/report-restricted.js';
import { ReportController } from './modules/intake/internal/report.controller.js';
import { PersonDetailsController } from './modules/person/internal/person-details.js';
import { AllegationDetailController } from './modules/investigation/internal/allegation-detail.js';
import { CasePersonsController } from './modules/investigation/internal/case-persons.js';
import { CasePersonCardsController } from './modules/investigation/internal/case-person-cards.js';
import { CaseworkPersonCardsController } from './modules/casework/internal/case-person-cards.js';
import { PersonCardsController } from './modules/person/internal/person-cards.js';
import { PersonPhotoController } from './modules/person/internal/person-photo.js';
import { HealthMedicationController } from './modules/person/internal/health-medication.controller.js';
import { ServicePlanDetailController } from './modules/casework/internal/service-plan-detail.js';
import { ServicePlanVersionController } from './modules/casework/internal/service-plan-version.js';
import { ServicePlansController } from './modules/casework/internal/service-plans.js';
import { ServicePlanCloseController } from './modules/casework/internal/service-plan-close.js';
import { ServiceAgreementController } from './modules/casework/internal/service-agreement.js';
import { CaseRelationshipsController } from './modules/casework/internal/case-relationships.js';
import { CaseClosureExtrasController } from './modules/casework/internal/case-closure-extras.js';
import { PlanSignaturesController } from './modules/casework/internal/plan-signatures.js';
import { VisitationPlanController } from './modules/casework/internal/visitation-plan.js';
import { ServiceLogController } from './modules/casework/internal/service-log.controller.js';
import { CaseAssessmentsController } from './modules/casework/internal/case-assessments.controller.js';
import { CaseAssessmentContextController } from './modules/casework/internal/case-assessment-context.js';
import { CpsAssessmentContextController } from './modules/investigation/internal/cps-assessment-context.js';
import { ReportExtrasController } from './modules/intake/internal/report-extras.js';
import { ReportCommentsController } from './modules/intake/internal/report-comments.js';
import { ReportRelationshipsController } from './modules/intake/internal/report-relationships.js';
import { CaseMembersController } from './modules/casework/internal/case-members.js';
import { CaseQuickPersonsController } from './modules/casework/internal/case-quick-persons.js';
import { ReportOverrideController } from './modules/intake/internal/report-override.js';
import { OverduePromptController } from './modules/investigation/internal/overdue-prompt.js';
import { FindingNoticesController } from './modules/investigation/internal/finding-notices.js';
import { InvestigationRecordsController } from './modules/investigation/internal/case-records.js';
import { CaseworkRecordsController } from './modules/casework/internal/case-records.js';
import { CaseAssigneesController } from './modules/casework/internal/case-assignees.js';
import { AssessmentFacilitatorController } from './modules/casework/internal/assessment-facilitator.js';
import { CaseTeamController } from './modules/casework/internal/case-team.js';
import { InvestigationTeamController } from './modules/investigation/internal/investigation-team.js';
import { FindingFormsController } from './modules/investigation/internal/finding-forms.js';
import { ProgramAssignmentController } from './modules/person/internal/program-assignment.js';
import { ReportSdmController } from './modules/intake/internal/report-sdm.js';
import { CpsIdSearchController } from './modules/intake/internal/report-roa.js';
import { CaseworkController } from './modules/casework/internal/casework.controller.js';
import { PlacementActionsController } from './modules/casework/internal/placement-actions.controller.js';
import { PermanencyController } from './modules/casework/internal/permanency.controller.js';
import { AdoptionController } from './modules/casework/internal/adoption.controller.js';
import { AdoptionStepperController } from './modules/casework/internal/adoption-stepper.js';
import { PlacementPlanController } from './modules/casework/internal/placement-plan.controller.js';
import { PlacementMatchController } from './modules/casework/internal/placement-match.controller.js';
import { ContactController } from './modules/casework/internal/contact.controller.js';
import { ProgramController } from './modules/casework/internal/program.controller.js';
import { SafeCareController } from './modules/casework/internal/safe-care.controller.js';
import { CaseCountyController } from './modules/casework/internal/case-county.controller.js';
import { CourtController } from './modules/court/internal/court.controller.js';
import { IveController } from './modules/eligibility/internal/ive.controller.js';
import { IveHouseholdController } from './modules/eligibility/internal/ive-household.js';
import { IveAssistanceController } from './modules/eligibility/internal/ive-assistance.controller.js';
import { IveRecordsController } from './modules/eligibility/internal/ive-records.controller.js';
import { RemovalTraffickingController } from './modules/casework/internal/removal-trafficking.controller.js';
import { RemovalAuditLogController } from './modules/casework/internal/removal-audit-log.js';
import { GuardianshipController } from './modules/casework/internal/guardianship.controller.js';
import { AfcarsController } from './modules/reporting/internal/afcars.controller.js';
import { NytdController } from './modules/reporting/internal/nytd.controller.js';
import { InterfacesController } from './modules/interfaces/internal/interfaces.controller.js';
import { PurchaseAuthorizationController } from './modules/finance/internal/purchase-authorization.controller.js';
import { PaPaymentController } from './modules/finance/internal/pa-payment.controller.js';
import { AncillaryController } from './modules/finance/internal/ancillary.controller.js';
import { MaintenanceAdjustmentController } from './modules/finance/internal/maintenance-adjustment.controller.js';
import { ReceivableController } from './modules/finance/internal/receivable.controller.js';
import { ReceivableAccountsController } from './modules/finance/internal/receivable-accounts.controller.js';
import { EsignController } from './modules/esign/internal/esign.controller.js';
import { IcwaRecordsController } from './modules/icwa/internal/icwa-records.controller.js';
import { InvestigationAssignmentController } from './modules/investigation/internal/investigation-assignment.js';
import { EsignCertificateController } from './modules/esign/internal/esign-certificate.controller.js';
import { VendorController } from './modules/finance/internal/vendor.controller.js';
import { PayablesController } from './modules/finance/internal/payables.controller.js';
import { FinanceHistoryController } from './modules/finance/internal/finance-history.controller.js';
import { SubsidyPaymentController } from './modules/finance/internal/subsidy-payment.controller.js';
import { SubsidyWorkspaceController } from './modules/finance/internal/subsidy-workspace.controller.js';
import { SubsidyRateController } from './modules/finance/internal/subsidy-rate.controller.js';
import { SubsidyAgreementController } from './modules/finance/internal/subsidy-agreement.controller.js';
import { SubsidyReviewController } from './modules/finance/internal/subsidy-review.controller.js';
import { AdoptionSubsidyController } from './modules/finance/internal/adoption-subsidy.controller.js';
import { SubsidySuspensionController } from './modules/finance/internal/subsidy-suspension.controller.js';
import { SubsidyChangeController } from './modules/finance/internal/subsidy-change.controller.js';
import { IcpcController } from './modules/icpc/internal/icpc.controller.js';
import { IcpcIncomingController } from './modules/icpc/internal/icpc-incoming.controller.js';
import { CreditCheckController } from './modules/casework/internal/credit-check.controller.js';
import { QaReviewController } from './modules/reporting/internal/qa-review.controller.js';
import { QaReviewWorkController } from './modules/reporting/internal/qa-review-work.controller.js';
import { FinanceController } from './modules/finance/internal/finance.controller.js';
import { IcwaController } from './modules/icwa/internal/icwa.controller.js';
import { IcwaTransferController } from './modules/icwa/internal/icwa-transfer.controller.js';
import { IcwaMifpaCourtController } from './modules/icwa/internal/icwa-mifpa-court.controller.js';
import { IcwaEmergencyController } from './modules/icwa/internal/icwa-emergency.controller.js';
import { ExpungementController } from './modules/investigation/internal/expungement.controller.js';
import { AllegationAppealController } from './modules/investigation/internal/allegation-appeal.controller.js';
import { InvestigationController } from './modules/investigation/internal/investigation.controller.js';
import { CpsAssessmentsController } from './modules/investigation/internal/cps-assessments.controller.js';
import { InvestigationContactNotesController } from './modules/investigation/internal/investigation-contact-notes.controller.js';
import { PersonController } from './modules/person/internal/person.controller.js';
import { PersonProfileController } from './modules/person/internal/profile.controller.js';
import { PersonRecordsController } from './modules/person/internal/person-records.js';
import { PersonMergeController } from './modules/person/internal/person-merge.controller.js';
import {
  ProfileRulesController,
  ProfileSaveController,
} from './modules/person/internal/profile-save.controller.js';
import { SchoolDirectoryController } from './modules/person/internal/school-directory.js';
import { ProviderController } from './modules/provider/internal/provider.controller.js';
import { WorkController } from './modules/workflow/internal/work.controller.js';
import { WorkloadController } from './modules/workflow/internal/workload.controller.js';
import { OohRequirementsController } from './modules/casework/internal/ooh-requirements.controller.js';
// Increment 234.
import { RemovalParentProgramsController } from './modules/casework/internal/removal-parent-programs.js';
import { ApprovalTrailController } from './modules/workflow/internal/approval-trail.controller.js';
// Increment 239.
import { CasePlanController } from './modules/casework/internal/case-plan.controller.js';
// Increment 240.
import { TransitionPlanController } from './modules/casework/internal/transition-plan.controller.js';
import { HealthPassportController } from './modules/casework/internal/health-passport.js';
// Increment 243.
import { PlacementReviewController } from './modules/casework/internal/placement-review.js';
// Increment 242.
import { RemovalDisabilitiesController } from './modules/casework/internal/removal-disabilities.controller.js';

/**
 * PR1 / engineering-standard §6.4: every route is either explicitly public or declares the
 * permission it needs. The guard already denies undeclared routes; this test catches them in CI.
 * Add each new controller here (the list is short and reviewed with the controller).
 */
const CONTROLLERS = [
  HealthController,
  SessionController,
  ChangePackageController,
  CodeTableController,
  DocumentsController,
  DocumentVersionsController,
  LegalHoldsController,
  SearchController,
  InboxController,
  MobileController,
  SafetyController,
  UserDirectoryController,
  UserStatusController,
  UserContactController,
  OrgUnitsController,
  OrgLevelsController,
  BrandingController,
  AuditController,
  ReportRestrictedController,
  ReportController,
  PersonDetailsController,
  AllegationDetailController,
  CasePersonsController,
  CasePersonCardsController,
  CaseworkPersonCardsController,
  PersonCardsController,
  PersonPhotoController,
  ServicePlanDetailController,
  ServicePlanVersionController,
  ServiceAgreementController,
  CaseRelationshipsController,
  CaseClosureExtrasController,
  PlanSignaturesController,
  VisitationPlanController,
  ServiceLogController,
  CaseAssessmentsController,
  CaseAssessmentContextController,
  ReportExtrasController,
  ReportCommentsController,
  ReportRelationshipsController,
  CaseMembersController,
  CaseQuickPersonsController,
  ReportOverrideController,
  OverduePromptController,
  FindingNoticesController,
  InvestigationRecordsController,
  CaseworkRecordsController,
  CaseAssigneesController,
  AssessmentFacilitatorController,
  CaseTeamController,
  InvestigationTeamController,
  FindingFormsController,
  ProgramAssignmentController,
  ReportSdmController,
  CpsIdSearchController,
  InvestigationController,
  CpsAssessmentsController,
  CpsAssessmentContextController,
  InvestigationContactNotesController,
  ExpungementController,
  AllegationAppealController,
  CaseworkController,
  PlacementActionsController,
  CourtController,
  IveController,
  IveHouseholdController,
  IveAssistanceController,
  IveRecordsController,
  FinanceController,
  PurchaseAuthorizationController,
  PaPaymentController,
  AncillaryController,
  MaintenanceAdjustmentController,
  ReceivableController,
  ReceivableAccountsController,
  EsignController,
  IcwaRecordsController,
  InvestigationAssignmentController,
  EsignCertificateController,
  VendorController,
  PayablesController,
  FinanceHistoryController,
  SubsidyPaymentController,
  SubsidyWorkspaceController,
  SubsidyRateController,
  SubsidyAgreementController,
  SubsidyReviewController,
  AdoptionSubsidyController,
  SubsidySuspensionController,
  SubsidyChangeController,
  IcpcController,
  IcpcIncomingController,
  CreditCheckController,
  QaReviewController,
  QaReviewWorkController,
  AfcarsController,
  NytdController,
  GuardianshipController,
  RemovalTraffickingController,
  RemovalAuditLogController,
  IcwaController,
  IcwaTransferController,
  IcwaMifpaCourtController,
  IcwaEmergencyController,
  PermanencyController,
  SafeCareController,
  CaseCountyController,
  ContactController,
  ProgramController,
  AdoptionController,
  AdoptionStepperController,
  PlacementMatchController,
  PlacementPlanController,
  PersonController,
  PersonProfileController,
  PersonRecordsController,
  PersonMergeController,
  ProfileSaveController,
  ProfileRulesController,
  SchoolDirectoryController,
  ProviderController,
  WorkController,
  WorkloadController,
  InterfacesController,
  OohRequirementsController,
  RemovalParentProgramsController,
  ApprovalTrailController,
  CasePlanController,
  ServicePlansController,
  ServicePlanCloseController,
  TransitionPlanController,
  HealthPassportController,
  PlacementReviewController,
  RemovalDisabilitiesController,
  // Video 10 validation (217): medication refill, change and audit log.
  HealthMedicationController,
];

function routes(controller: (typeof CONTROLLERS)[number]): [string, unknown][] {
  const proto = controller.prototype as unknown as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor' && typeof proto[name] === 'function')
    .filter((name) => Reflect.getMetadata(PATH_METADATA, proto[name] as object) !== undefined)
    .map((name) => [`${controller.name}.${name}`, proto[name]]);
}

describe('route permissions', () => {
  const all = CONTROLLERS.flatMap(routes);

  it('finds the routes', () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
  });

  it.each(all)('%s is public or declares a permission', (_name, handler) => {
    const isPublic = Reflect.getMetadata(IS_PUBLIC, handler as object) === true;
    const permission = Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
    expect(isPublic || permission !== undefined).toBe(true);
  });

  it('only the health checks (liveness and readiness) are public', () => {
    const publicRoutes = all
      .filter(([, h]) => Reflect.getMetadata(IS_PUBLIC, h as object) === true)
      .map(([n]) => n);
    expect(publicRoutes).toEqual(['HealthController.get', 'HealthController.ready']);
  });
});
