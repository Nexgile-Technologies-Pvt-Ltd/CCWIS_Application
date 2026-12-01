import { FinancePersonMerge } from './internal/finance-person-merge.js';
import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { CourtModule } from '../court/court.module.js';
import { EligibilityModule } from '../eligibility/eligibility.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { FINANCE_AFCARS_SOURCE } from './finance.api.js';
import { FinanceAfcars } from './internal/finance-afcars.js';
import { SubsidyLinks } from './internal/subsidy-links.js';
import { FinanceController } from './internal/finance.controller.js';
import { PurchaseAuthorizationController } from './internal/purchase-authorization.controller.js';
import { PurchaseAuthorizations } from './internal/purchase-authorizations.js';
import { PurchaseApprovalLists } from './internal/purchase-approval-lists.js';
import { PurchaseDecisions } from './internal/purchase-decisions.js';
import { PaPaymentController } from './internal/pa-payment.controller.js';
import { PaPayments } from './internal/pa-payments.js';
import { AncillaryController } from './internal/ancillary.controller.js';
import { AncillaryPayments } from './internal/ancillary-payments.js';
import { AncillaryAdjustments } from './internal/ancillary-adjustments.js';
import { ChildCareCalculator } from './internal/child-care-calculator.js';
import { FinanceService } from './internal/finance.service.js';
import { FinanceCase } from './internal/finance-case.js';
import { MaintenanceAdjustments } from './internal/maintenance-adjustments.js';
import { MaintenanceAdjustmentController } from './internal/maintenance-adjustment.controller.js';
import { ReceivableCollections } from './internal/receivable-collections.js';
import { ProviderVendors } from './internal/provider-vendors.js';
import { Receivables } from './internal/receivables.js';
import { ReceivableRuns } from './internal/receivable-runs.js';
import { ReceiptReversals } from './internal/receipt-reversals.js';
import { FinanceApprovers } from './internal/finance-approvers.js';
import { ReceivableSources } from './internal/receivable-sources.js';
import { ReceivableAccounts } from './internal/receivable-accounts.js';
import { ReceivablePlans } from './internal/receivable-plans.js';
import { ReceivableAccountsController } from './internal/receivable-accounts.controller.js';
import { AuditModule } from '../audit/audit.module.js';
import { RunParts } from './internal/run-parts.js';
import { SubsidyPayments } from './internal/subsidy-run.js';
import { SubsidyPaymentHistory } from './internal/subsidy-payment-history.js';
import { SubsidyPaymentController } from './internal/subsidy-payment.controller.js';
// Increment 284: the Workspace's guardianship and adoption notices.
import { SubsidyWorkspace } from './internal/subsidy-workspace.js';
import { SubsidyWorkspaceController } from './internal/subsidy-workspace.controller.js';
import { SubsidyRateChecks } from './internal/subsidy-rate-checks.js';
import { SubsidyRatePeriods } from './internal/subsidy-rate-periods.js';
import { SubsidyRateView } from './internal/subsidy-rate-view.js';
import { SubsidyRateController } from './internal/subsidy-rate.controller.js';
import { SubsidyAgreementController } from './internal/subsidy-agreement.controller.js';
import { SubsidyAgreementFacts } from './internal/subsidy-agreement-facts.js';
import { SubsidyAgreementView } from './internal/subsidy-agreement-view.js';
import { SubsidyAgreements } from './internal/subsidy-agreements.js';
// Increment 277: the annual reviews of guardianship and adoption agreements.
import { SubsidyReviewController } from './internal/subsidy-review.controller.js';
import { SubsidyReviewSchedule } from './internal/subsidy-review-schedule.js';
import { SubsidyReviewView } from './internal/subsidy-review-view.js';
import { SubsidyAnnualReviews } from './internal/subsidy-reviews.js';
import { AdoptionSubsidyAgreements } from './internal/adoption-subsidy-agreements.js';
import { AdoptionSubsidyController } from './internal/adoption-subsidy.controller.js';
import { AdoptionSubsidyView } from './internal/adoption-subsidy-view.js';
import { SubsidySuspensionController } from './internal/subsidy-suspension.controller.js';
import { SubsidySuspensionView } from './internal/subsidy-suspension-view.js';
import { SubsidySuspensions } from './internal/subsidy-suspensions.js';
import { SubsidyChangeController } from './internal/subsidy-change.controller.js';
import { SubsidyChangeView } from './internal/subsidy-change-view.js';
import { SubsidyChanges } from './internal/subsidy-changes.js';
import { Vendors } from './internal/vendors.js';
import { VendorController } from './internal/vendor.controller.js';
import { ReceivableController } from './internal/receivable.controller.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { VendorSearchIndexer } from './internal/vendor-search-indexer.js';
import { PayablesController } from './internal/payables.controller.js';
import { PaymentLines } from './internal/payment-lines.js';
import { MaintenancePayables } from './internal/maintenance-payables.js';
import { CheckStatuses } from './internal/check-status.js';
import { AncillaryPayables } from './internal/ancillary-payables.js';
import { PurchasePayables } from './internal/purchase-payables.js';
import { FinanceHistoryController } from './internal/finance-history.controller.js';
import { BoardRates } from './internal/board-rates.js';
import { PaymentHistory } from './internal/payment-history.js';
import { PaymentHistories } from './internal/payment-histories.js';
import { VendorCategories } from './internal/vendor-categories.js';
import { FinanceSubjectAccess } from './internal/finance-subject-access.js';
import { DocumentsModule } from '../documents/documents.module.js';

/** Module `finance`: placement validation and foster care maintenance payments (FD 14; increment 14)
 * and the guardianship and adoption subsidy model (ADR-014; increments 271+). */
@Module({
  imports: [
    SearchIndexModule,
    DocumentsModule,
    AuditModule,
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    CaseworkModule,
    EligibilityModule,
    ProviderModule,
    ConfigModule,
    CourtModule,
  ],
  controllers: [
    FinanceController,
    PurchaseAuthorizationController,
    PaPaymentController,
    AncillaryController,
    MaintenanceAdjustmentController,
    ReceivableController,
    ReceivableAccountsController,
    VendorController,
    PayablesController,
    FinanceHistoryController,
    SubsidyPaymentController,
    SubsidyRateController,
    SubsidyAgreementController,
    SubsidyReviewController,
    // Increment 282: the adoption subsidy agreement (adoption planning page).
    AdoptionSubsidyController,
    SubsidySuspensionController,
    SubsidyChangeController,
    SubsidyWorkspaceController,
  ],
  providers: [
    VendorSearchIndexer,
    FinancePersonMerge,
    FinanceService,
    FinanceAfcars,
    // Increment 272 (ADR-014): placement guards, break the link, IV-E and re-entry read the subsidy model.
    SubsidyLinks,
    PurchaseAuthorizations,
    PaPayments,
    AncillaryPayments,
    FinanceCase,
    MaintenanceAdjustments,
    Receivables,
    ReceivableRuns,
    ReceiptReversals,
    FinanceApprovers,
    ReceivableSources,
    ReceivableAccounts,
    ReceivablePlans,
    ProviderVendors,
    ReceivableCollections,
    RunParts,
    // Increment 273 (ADR-014): the subsidy payment run and the case's subsidy payment history.
    SubsidyPayments,
    SubsidyPaymentHistory,
    SubsidyWorkspace,
    // Increment 275 (ADR-014): the rate periods of both programs.
    SubsidyRateChecks,
    SubsidyRatePeriods,
    SubsidyRateView,
    // Increment 274: the guardianship agreement step (GAP1-33…1-41).
    SubsidyAgreements,
    SubsidyAgreementFacts,
    SubsidyAgreementView,
    SubsidyReviewSchedule,
    SubsidyAnnualReviews,
    SubsidyReviewView,
    AdoptionSubsidyAgreements,
    AdoptionSubsidyView,
    // Increment 278: the suspensions of both programs (GAP4-7…4-12, 4-33…4-36).
    SubsidySuspensions,
    SubsidySuspensionView,
    // Increment 279: agreement changes (switch the guardian or adoptive parent; extension to 21).
    SubsidyChanges,
    SubsidyChangeView,
    Vendors,
    AncillaryAdjustments,
    ChildCareCalculator,
    FinanceSubjectAccess,
    AncillaryPayables,
    PurchasePayables,
    BoardRates,
    PaymentHistory,
    PaymentHistories,
    VendorCategories,
    PaymentLines,
    MaintenancePayables,
    CheckStatuses,
    // Increment 238: purchase authorization decisions and the finance approval sub-tabs.
    PurchaseDecisions,
    PurchaseApprovalLists,
    { provide: FINANCE_AFCARS_SOURCE, useExisting: FinanceAfcars },
  ],
  exports: [FINANCE_AFCARS_SOURCE],
})
export class FinanceModule {}
