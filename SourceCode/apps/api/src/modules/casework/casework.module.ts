import { CaseWorkload } from './internal/case-workload.js';
import { CaseworkPersonMerge } from './internal/casework-person-merge.js';
import { AuditModule } from '../audit/audit.module.js';
import { Module } from '@nestjs/common';
import { CaseApprovalUnits } from './internal/case-approval-units.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { CaseSubjectAccess } from './internal/case-subject-access.js';
import { IcpcLink } from './internal/icpc-link.js';
import { CreditCheckController } from './internal/credit-check.controller.js';
import { CreditChecks } from './internal/credit-checks.js';
import { AuthzModule } from '../authz/authz.module.js';
import { ConfigModule } from '../config/config.module.js';
import { FormsModule } from '../forms/forms.module.js';
import { IntakeModule } from '../intake/intake.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import {
  CASEWORK_AFCARS_SOURCE,
  CASEWORK_COURT_BINDING,
  CASEWORK_ICWA_BINDING,
  CASEWORK_INVESTIGATION_BINDING,
  CASEWORK_ICPC_BINDING,
  GAP_STEP_GUARD,
  REMOVAL_LISTENER_BINDING,
  SERVICE_CASES,
  CASEWORK_FIELD,
  GAP_STEP_GATE,
  ADOPTION_SUBSIDY_GATE,
  GUARDIANSHIP_ACTIVATION,
} from './casework.api.js';
import { GuardianshipActivationService } from './internal/guardianship-activation.js';
import { CaseProgramLabels } from './internal/case-program-label.js';
import { RemovalListeners } from './internal/removal-listeners.js';
import { AdoptionSubsidyGateService } from './internal/adoption-subsidy-gate.js';
import { InvestigationLink } from './internal/investigation-link.js';
import { AdoptionController } from './internal/adoption.controller.js';
import { AdoptionService } from './internal/adoption.service.js';
import { BreakLinkService } from './internal/break-link.js';
import { AdoptionCaseCreation } from './internal/break-link-case.js';
import { BreakLinkView } from './internal/break-link-view.js';
import { AdoptionFamilyFacts } from './internal/adoption-family.js';
import { GuardianshipController } from './internal/guardianship.controller.js';
import { GuardianshipService } from './internal/guardianship.service.js';
import { RemovalTrafficking } from './internal/removal-trafficking.js';
import { RemovalTraffickingController } from './internal/removal-trafficking.controller.js';
import { RemovalAuditLog, RemovalAuditLogController } from './internal/removal-audit-log.js';
import { GuardianshipDisclosureInfo } from './internal/guardianship-disclosure-info.js';
import { GuardianshipDisclosure } from './internal/guardianship-disclosure.js';
import { CourtLink } from './internal/court-link.js';
import { CaseIndicators } from './internal/case-indicators.js';
import { AfcarsSource } from './internal/afcars-source.js';
import { IcwaLink } from './internal/icwa-link.js';
import { RemovalCourtFacts } from './internal/removal-court.js';
import { LivingArrangementApprovals } from './internal/living-arrangement-approval.js';
import { PlacementPlanController } from './internal/placement-plan.controller.js';
import { PlacementPlanService } from './internal/placement-plan.service.js';
import { PlacementMatchController } from './internal/placement-match.controller.js';
import { CasePlanDue } from './internal/case-plan-due.js';
import { ContactController } from './internal/contact.controller.js';
import { ContactService } from './internal/contact.service.js';
import { CaseContactNotes } from './internal/contact-notes.js';
import { CaseContactSubjectAccess } from './internal/contact-subject-access.js';
import { LivingArrangementSubjectAccess } from './internal/living-arrangement-subject-access.js';
import { ApprovalTrailReads } from './internal/approval-trail-reads.js';
import { ProgramController } from './internal/program.controller.js';
import { ProgramService } from './internal/program.service.js';
import { SafeCareController } from './internal/safe-care.controller.js';
import { SafeCareService } from './internal/safe-care.service.js';
import { PermanencyController } from './internal/permanency.controller.js';
import { PermanencyService } from './internal/permanency.service.js';
import { CaseworkController } from './internal/casework.controller.js';
import { CaseworkViews } from './internal/casework.views.js';
import { PlacementService } from './internal/placement.service.js';
import { LivingArrangementService } from './internal/living-arrangement.service.js';
import { RemovalRules } from './internal/removal-rules.js';
import { RemovalService } from './internal/removal.service.js';
import { CaseCountyController } from './internal/case-county.controller.js';
import { CaseCounty } from './internal/case-county.js';
import { CaseFacts } from './internal/case-facts.js';
import { ServiceCaseService } from './internal/service-case.service.js';
import { ServicePlanService } from './internal/service-plan.service.js';
import { ServicePlanDetailController, ServicePlanDetailService } from './internal/service-plan-detail.js';
import { ServicePlanVersionController, ServicePlanVersionService } from './internal/service-plan-version.js';
import { ServiceAgreementController, ServiceAgreementService } from './internal/service-agreement.js';
import { CaseRelationshipsController, CaseRelationshipsService } from './internal/case-relationships.js';
import { CaseClosureExtrasController, CaseClosureExtrasService } from './internal/case-closure-extras.js';
import { PlanSignaturesController, PlanSignaturesService } from './internal/plan-signatures.js';
import { VisitationPlanController, VisitationPlanService } from './internal/visitation-plan.js';
import { ServiceLogService } from './internal/service-log.js';
import { ServiceLogController } from './internal/service-log.controller.js';
import { CaseAssessmentPdf } from './internal/case-assessment-pdf.js';
import { CaseAssessmentsService } from './internal/case-assessments.js';
import { YouthAgeCheck } from './internal/case-assessment-ages.js';
import { CaseAssessmentsController } from './internal/case-assessments.controller.js';
import {
  CaseAssessmentContext,
  CaseAssessmentContextController,
} from './internal/case-assessment-context.js';
import { CaseMembersController, CaseMembersService } from './internal/case-members.js';
import { CaseworkRecordsController, CaseworkRecordsService } from './internal/case-records.js';
import { CaseAssigneesController, CaseAssigneesService } from './internal/case-assignees.js';
import {
  AssessmentFacilitatorController,
  AssessmentFacilitatorService,
} from './internal/assessment-facilitator.js';
import { CaseTeamController, CaseTeamService } from './internal/case-team.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { CaseSearchIndexer } from './internal/case-search-indexer.js';
import { PlacementActions } from './internal/placement-actions.js';
import { GuardianshipDocuments } from './internal/guardianship-documents.js';
import { GuardianshipSteps } from './internal/guardianship-steps.js';
import { GuardianshipApplication } from './internal/guardianship-application.js';
import { GapApplicationSubjectAccess } from './internal/gap-application-subject-access.js';
import { AdoptionPlanning } from './internal/adoption-planning.js';
import { AdoptionStepperController, AdoptionStepperService } from './internal/adoption-stepper.js';
import { AdoptionPlanningView } from './internal/adoption-planning-view.js';
import { CaseConnect } from './internal/case-connect.js';
import { PermanencyQuestions } from './internal/permanency-questions.js';
import { PlacementActionsController } from './internal/placement-actions.controller.js';
import { RemovalEffects } from './internal/removal-effects.js';
import { RemovalViews } from './internal/removal-views.js';
import { RemovalStartChecklist } from './internal/removal-start-checklist.js';
import { CaseSafety } from './internal/case-safety.js';
import { CaseDeactivation } from './internal/case-deactivation.js';
import { CaseQuickPersons, CaseQuickPersonsController } from './internal/case-quick-persons.js';
import {
  RemovalParentPrograms,
  RemovalParentProgramsController,
} from './internal/removal-parent-programs.js';
import { CaseworkPersonCardsController, CaseworkPersonCardsService } from './internal/case-person-cards.js';
import { OOH_FACT_SOURCES } from './internal/ooh-fact-port.js';
import { CASEWORK_OOH_FACT_SOURCES, OohFactSources } from './internal/ooh-fact-sources.js';
import { OohRequirementsController } from './internal/ooh-requirements.controller.js';
import { PlacementReviewController } from './internal/placement-review.js';
import { OohSummary } from './internal/ooh-summary.js';
import { OohHealthDetailFacts } from './internal/ooh-health-facts.js';
import { PermanencyReviews } from './internal/permanency-reviews.js';
// Increment 239 (OOH-45, OOH-46): the case plan.
import { CasePlanController } from './internal/case-plan.controller.js';
import { CasePlanFacts } from './internal/case-plan-fact-source.js';
import { CasePlanSnapshots } from './internal/case-plan-snapshot.js';
import { CasePlanService } from './internal/case-plan.service.js';
import { ServicePlansController, ServicePlansService } from './internal/service-plans.js';
import { ServicePlanCloseController, ServicePlanCloseService } from './internal/service-plan-close.js';
import { ServicePlansView } from './internal/service-plans.view.js';
// Increment 240 (OOH-47, OOH-48, OOH-49; B14): the youth transition plan.
import { TransitionPlanApprovals } from './internal/transition-plan-approvals.js';
import { TransitionPlanController } from './internal/transition-plan.controller.js';
import { TransitionPlanFacts } from './internal/transition-plan-fact-source.js';
import { TransitionPlanSnapshots } from './internal/transition-plan-snapshot.js';
import { TransitionPlanService } from './internal/transition-plan.service.js';
// Increment 229 (spec part B, B7): the health passport.
import {
  HealthPassportController,
  HealthPassportFacts,
  HealthPassports,
} from './internal/health-passport.js';
// Increment 242 (B4): the removal form's Disability Details band.
import { RemovalDisabilities } from './internal/removal-disabilities.js';
import { RemovalDisabilitiesController } from './internal/removal-disabilities.controller.js';
import { ServiceFieldAssessments } from './internal/field-assessments.js';
import { ServiceCaseFieldWork } from './internal/field-work.js';

/** Module `casework`: ongoing service cases and service plans (request for services, wave B). */
@Module({
  imports: [
    SearchIndexModule,
    AuditModule,
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    FormsModule,
    IntakeModule,
    ProviderModule,
    DocumentsModule,
  ],
  controllers: [
    CaseCountyController,
    CreditCheckController,
    GuardianshipController,
    RemovalTraffickingController,
    RemovalAuditLogController,
    CaseworkController,
    PlacementActionsController,
    PermanencyController,
    SafeCareController,
    ContactController,
    ProgramController,
    AdoptionController,
    AdoptionStepperController,
    PlacementMatchController,
    PlacementPlanController,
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
    CaseMembersController,
    CaseworkRecordsController,
    CaseAssigneesController,
    AssessmentFacilitatorController,
    CaseTeamController,
    CaseQuickPersonsController,
    CaseworkPersonCardsController,
    OohRequirementsController,
    RemovalParentProgramsController,
    CasePlanController,
    // Increment 236 (spec part B, B12): the plans grid, plan card and plan documents.
    ServicePlansController,
    // Demo validation video 3 (C-296, D-28): Close Plan.
    ServicePlanCloseController,
    TransitionPlanController,
    HealthPassportController,
    // Increment 243 (OOH-31, B6): the supervisor's placement review.
    PlacementReviewController,
    RemovalDisabilitiesController,
  ],
  providers: [
    CaseSearchIndexer,
    CaseworkPersonMerge,
    CaseApprovalUnits,
    CaseWorkload,
    CaseSubjectAccess,
    ServicePlanDetailService,
    ServicePlanVersionService,
    ServiceAgreementService,
    CaseRelationshipsService,
    CaseClosureExtrasService,
    PlanSignaturesService,
    VisitationPlanService,
    ServiceLogService,
    CaseAssessmentsService,
    YouthAgeCheck,
    CaseAssessmentPdf,
    CaseAssessmentContext,
    CaseMembersService,
    CaseworkRecordsService,
    CaseAssigneesService,
    AssessmentFacilitatorService,
    CaseTeamService,
    CaseDeactivation,
    CaseQuickPersons,
    CaseworkPersonCardsService,
    CreditChecks,
    ServiceCaseService,
    ServicePlanService,
    CaseworkViews,
    RemovalService,
    RemovalRules,
    RemovalEffects,
    RemovalParentPrograms,
    RemovalViews,
    RemovalStartChecklist,
    CaseSafety,
    PlacementActions,
    GuardianshipDocuments,
    GuardianshipSteps,
    // Increment 269: the application's guardians, signatures, history and documents.
    GuardianshipApplication,
    GapApplicationSubjectAccess,
    // Increment 274: the agreement step (finance) follows the guardianship step order.
    { provide: GAP_STEP_GATE, useExisting: GuardianshipSteps },
    // Increment 282: the adoption subsidy stop (finance) follows the adoption stop order.
    AdoptionSubsidyGateService,
    { provide: ADOPTION_SUBSIDY_GATE, useExisting: AdoptionSubsidyGateService },
    AdoptionPlanning,
    AdoptionStepperService,
    // Increment 281: the planning sub-steps of the stepper read.
    AdoptionPlanningView,
    CaseConnect,
    PermanencyQuestions,
    LivingArrangementService,
    PermanencyService,
    SafeCareService,
    ContactService,
    CaseContactNotes,
    CaseContactSubjectAccess,
    LivingArrangementSubjectAccess,
    ApprovalTrailReads,
    ProgramService,
    CasePlanDue,
    AdoptionService,
    BreakLinkService,
    // Increment 283: Break the link's view (D10) and the adoption case creation (Q2).
    BreakLinkView,
    AdoptionCaseCreation,
    AdoptionFamilyFacts,
    GuardianshipService,
    RemovalTrafficking,
    RemovalAuditLog,
    GuardianshipDisclosureInfo,
    // Increment 270: the disclosure checklist's items 1-5 from the records.
    GuardianshipDisclosure,
    CourtLink,
    IcwaLink,
    CaseIndicators,
    RemovalCourtFacts,
    LivingArrangementApprovals,
    PlacementPlanService,
    { provide: CASEWORK_ICWA_BINDING, useExisting: IcwaLink },
    { provide: CASEWORK_COURT_BINDING, useExisting: CourtLink },
    PlacementService,
    CaseFacts,
    CaseCounty,
    { provide: SERVICE_CASES, useExisting: CaseFacts },
    // CCWIS Field mobile app (technical documentation §6.3, C4, C16).
    ServiceFieldAssessments,
    { provide: CASEWORK_FIELD, useClass: ServiceCaseFieldWork },
    AfcarsSource,
    { provide: CASEWORK_AFCARS_SOURCE, useExisting: AfcarsSource },
    InvestigationLink,
    RemovalListeners,
    { provide: REMOVAL_LISTENER_BINDING, useExisting: RemovalListeners },
    // Increment 275: the guardianship step order for the subsidy rate step (finance).
    { provide: GAP_STEP_GUARD, useExisting: GuardianshipSteps },
    // Increment 276: guardianship activation (finance calls it on the first approved rate).
    GuardianshipActivationService,
    CaseProgramLabels,
    { provide: GUARDIANSHIP_ACTIVATION, useExisting: GuardianshipActivationService },
    { provide: CASEWORK_INVESTIGATION_BINDING, useExisting: InvestigationLink },
    IcpcLink,
    { provide: CASEWORK_ICPC_BINDING, useExisting: IcpcLink },
    OohFactSources,
    { provide: OOH_FACT_SOURCES, useExisting: OohFactSources },
    ...CASEWORK_OOH_FACT_SOURCES,
    OohSummary,
    // Increment 235 (spec part B, B10): the permanency plan review's supervisor step.
    PermanencyReviews,
    // Increment 239: the case plan and its out-of-home fact source.
    CasePlanSnapshots,
    CasePlanService,
    CasePlanFacts,
    // Increment 236 (spec part B, B12): several plans per case, the plan card and documents.
    ServicePlansView,
    ServicePlansService,
    ServicePlanCloseService,
    // Increment 240: the youth transition plan, its approval and its out-of-home fact source.
    TransitionPlanSnapshots,
    TransitionPlanService,
    TransitionPlanApprovals,
    TransitionPlanFacts,
    // Increment 229: the health passport.
    HealthPassports,
    HealthPassportFacts,
    RemovalDisabilities,
    // Video 10 validation (216, 217): exams and medications tick the out-of-home checklists.
    OohHealthDetailFacts,
  ],
  exports: [
    SERVICE_CASES,
    CASEWORK_FIELD,
    CASEWORK_AFCARS_SOURCE,
    CASEWORK_INVESTIGATION_BINDING,
    CASEWORK_ICPC_BINDING,
    REMOVAL_LISTENER_BINDING,
    GAP_STEP_GUARD,
    CASEWORK_COURT_BINDING,
    CASEWORK_ICWA_BINDING,
    OOH_FACT_SOURCES,
    GAP_STEP_GATE,
    ADOPTION_SUBSIDY_GATE,
    GUARDIANSHIP_ACTIVATION,
  ],
})
export class CaseworkModule {}
