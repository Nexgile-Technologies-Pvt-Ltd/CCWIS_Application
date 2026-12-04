import type { Routes } from '@angular/router';
import { signedIn } from './core/auth/auth';
import { sessionLoaded } from './core/session/session.guard';
import { withUnsavedGuard } from './core/unsaved-changes.guard';
import { SUBSIDY_LINK_ROUTES } from './features/casework/subsidy-link.routes';
import { GENERATED_ROUTES } from './features/generated/generated.routes';

/**
 * Routes mirror the prototype: `/app/<feature>/<screen-id>` (engineering-standard §5.2).
 * Everything under /app needs a session; the server still authorises every request (PR1).
 */
export const routes: Routes = withUnsavedGuard([
  { path: '', pathMatch: 'full', redirectTo: 'app/home' },
  {
    path: 'app',
    canActivate: [signedIn, sessionLoaded],
    children: [
      {
        path: 'home',
        title: 'Home | CCWIS',
        loadComponent: () => import('./features/home/home.component').then((m) => m.HomeComponent),
      },
      {
        // Mockups 2026-11-06: the worker's assigned case lists (the Workspace's "My Cases" tab) as a page.
        path: 'my-cases',
        title: 'My cases | CCWIS',
        loadComponent: () => import('./features/home/my-cases.component').then((m) => m.MyCasesComponent),
      },
      {
        // Increment 192: the design-system reference page (docs/design/ux-redesign-2026-11.md).
        path: 'design-system',
        title: 'Design system | CCWIS',
        loadComponent: () =>
          import('./features/design-system/design-system.component').then((m) => m.DesignSystemComponent),
      },
      {
        path: 'admin',
        title: 'Administration | CCWIS',
        loadComponent: () =>
          import('./features/admin/admin-home.component').then((m) => m.AdminHomeComponent),
      },
      {
        path: 'admin/org-units',
        title: 'Organisation units | CCWIS',
        loadComponent: () =>
          import('./features/admin/org-units/org-units.component').then((m) => m.OrgUnitsComponent),
      },
      {
        path: 'admin/branding',
        title: 'Branding | CCWIS',
        loadComponent: () =>
          import('./features/admin/branding/branding.component').then((m) => m.BrandingComponent),
      },
      {
        path: 'admin/interfaces',
        title: 'Interfaces | CCWIS',
        loadComponent: () =>
          import('./features/admin/interfaces/interface-monitor.component').then(
            (m) => m.InterfaceMonitorComponent,
          ),
      },
      {
        // C12 (CCWIS Field): mobile devices.
        path: 'admin/mobile-devices',
        title: 'Mobile devices | CCWIS',
        loadComponent: () =>
          import('./features/admin/mobile/mobile-devices.component').then((m) => m.MobileDevicesComponent),
      },
      {
        path: 'admin/change-packages',
        title: 'Configuration changes | CCWIS',
        loadComponent: () =>
          import('./features/admin/change-packages/change-package-list.component').then(
            (m) => m.ChangePackageListComponent,
          ),
      },
      {
        path: 'admin/change-packages/:id',
        title: 'Change package | CCWIS',
        loadComponent: () =>
          import('./features/admin/change-packages/change-package-detail.component').then(
            (m) => m.ChangePackageDetailComponent,
          ),
      },
      {
        path: 'intake',
        title: 'Intake | CCWIS',
        loadComponent: () =>
          import('./features/intake/intake-list.component').then((m) => m.IntakeListComponent),
      },
      {
        path: 'intake/new',
        title: 'New report | CCWIS',
        loadComponent: () =>
          import('./features/intake/intake-new.component').then((m) => m.IntakeNewComponent),
      },
      {
        path: 'intake/reports/:id',
        title: 'Report | CCWIS',
        loadComponent: () =>
          import('./features/intake/report-page.component').then((m) => m.ReportPageComponent),
      },
      {
        path: 'investigation',
        title: 'CPS cases | CCWIS',
        loadComponent: () =>
          import('./features/investigation/case-list.component').then((m) => m.CaseListComponent),
      },
      {
        path: 'investigation/cases/:id',
        title: 'Case | CCWIS',
        loadComponent: () =>
          import('./features/investigation/case-page.component').then((m) => m.CasePageComponent),
      },
      {
        path: 'casework',
        title: 'Service cases | CCWIS',
        loadComponent: () =>
          import('./features/casework/service-case-list.component').then((m) => m.ServiceCaseListComponent),
      },
      {
        path: 'casework/cases/:id',
        title: 'Service case | CCWIS',
        loadComponent: () =>
          import('./features/casework/service-case-page.component').then((m) => m.ServiceCasePageComponent),
      },
      {
        // Increment 268: guardianship planning, from the plan's Proceed (?child=) and the inbox.
        path: 'casework/cases/:id/guardianship',
        title: 'Guardianship planning | CCWIS',
        loadComponent: () =>
          import('./features/casework/guardianship-planning.component').then(
            (m) => m.GuardianshipPlanningComponent,
          ),
      },
      {
        path: 'casework/cases/:id/guardianship/:gid/:step',
        title: 'Guardianship planning | CCWIS',
        loadComponent: () =>
          import('./features/casework/guardianship-planning.component').then(
            (m) => m.GuardianshipPlanningComponent,
          ),
      },
      {
        // Increment 280: the adoption planning page (stepper); the landing finds the child's adoption.
        path: 'casework/cases/:id/adoption',
        title: 'Adoption planning | CCWIS',
        loadComponent: () =>
          import('./features/casework/adoption/adoption-planning-page.component').then(
            (m) => m.AdoptionPlanningPageComponent,
          ),
      },
      {
        path: 'casework/cases/:id/adoption/:aid/:stop',
        title: 'Adoption planning | CCWIS',
        loadComponent: () =>
          import('./features/casework/adoption/adoption-planning-page.component').then(
            (m) => m.AdoptionPlanningPageComponent,
          ),
      },
      // Increments 275, 277, 278: the inbox links to subsidy rates, annual reviews and suspensions.
      ...SUBSIDY_LINK_ROUTES,
      {
        // Increment 281: a sub-step of a stop (the adoption planning stop's sub-steps).
        path: 'casework/cases/:id/adoption/:aid/:stop/:sub',
        title: 'Adoption planning | CCWIS',
        loadComponent: () =>
          import('./features/casework/adoption/adoption-planning-page.component').then(
            (m) => m.AdoptionPlanningPageComponent,
          ),
      },
      {
        path: 'eligibility',
        title: 'IV-E eligibility | CCWIS',
        loadComponent: () =>
          import('./features/eligibility/ive-list.component').then((m) => m.IveListComponent),
      },
      {
        path: 'eligibility/assistance',
        title: 'IV-E assistance | CCWIS',
        loadComponent: () =>
          import('./features/eligibility/assistance-list.component').then((m) => m.AssistanceListComponent),
      },
      {
        path: 'eligibility/assistance/new',
        title: 'Send to the IV-E supervisor | CCWIS',
        loadComponent: () =>
          import('./features/eligibility/assistance-send.component').then((m) => m.AssistanceSendComponent),
      },
      {
        path: 'eligibility/assistance/:id',
        title: 'IV-E assistance determination | CCWIS',
        loadComponent: () =>
          import('./features/eligibility/assistance-page.component').then((m) => m.AssistancePageComponent),
      },
      {
        path: 'eligibility/determinations/:id',
        title: 'IV-E determination | CCWIS',
        loadComponent: () =>
          import('./features/eligibility/ive-page.component').then((m) => m.IvePageComponent),
      },
      {
        path: 'finance',
        title: 'Payments | CCWIS',
        loadComponent: () =>
          import('./features/finance/finance-page.component').then((m) => m.FinancePageComponent),
      },
      {
        path: 'finance/purchases',
        title: 'Purchase payments | CCWIS',
        loadComponent: () =>
          import('./features/finance/purchase-payments.component').then((m) => m.PurchasePaymentsComponent),
      },
      {
        path: 'credit-checks',
        title: 'Youth credit checks | CCWIS',
        loadComponent: () =>
          import('./features/casework/credit-checks-page.component').then((m) => m.CreditChecksPageComponent),
      },
      {
        path: 'icpc',
        title: 'ICPC requests | CCWIS',
        loadComponent: () => import('./features/icpc/icpc-page.component').then((m) => m.IcpcPageComponent),
      },
      {
        path: 'finance/ancillary',
        title: 'Ancillary payments | CCWIS',
        loadComponent: () =>
          import('./features/finance/ancillary-adjustments.component').then(
            (m) => m.AncillaryAdjustmentsComponent,
          ),
      },
      {
        path: 'esign/envelopes/:id/certificate',
        title: 'Signature certificate | CCWIS',
        loadComponent: () =>
          import('./features/esign/signature-certificate.component').then(
            (m) => m.SignatureCertificateComponent,
          ),
      },
      {
        path: 'finance/vendors',
        title: 'Vendors | CCWIS',
        loadComponent: () => import('./features/finance/vendors.component').then((m) => m.VendorsComponent),
      },
      {
        path: 'finance/receivables',
        title: 'Receivables | CCWIS',
        loadComponent: () =>
          import('./features/finance/receivables.component').then((m) => m.ReceivablesComponent),
      },
      {
        // Increment 169 (S1 Fin016–Fin022): a provider's accounts receivable.
        path: 'finance/receivables/providers/:providerRefId',
        title: 'Provider receivables | CCWIS',
        loadComponent: () =>
          import('./features/finance/provider-account.component').then((m) => m.ProviderAccountComponent),
      },
      {
        path: 'finance/maintenance',
        title: 'Maintenance payments | CCWIS',
        loadComponent: () =>
          import('./features/finance/maintenance-adjustments.component').then(
            (m) => m.MaintenanceAdjustmentsComponent,
          ),
      },
      // Increment 187 (FD 14 images 2, 12, 18, 23): rates and payment histories.
      {
        path: 'finance/rates',
        title: 'Foster care rates | CCWIS',
        loadComponent: () =>
          import('./features/finance/board-rates.component').then((m) => m.BoardRatesComponent),
      },
      {
        path: 'finance/clients/:personId',
        title: 'Client payment details | CCWIS',
        loadComponent: () =>
          import('./features/finance/client-payments.component').then((m) => m.ClientPaymentsComponent),
      },
      {
        path: 'finance/providers/:providerRefId/payments',
        title: 'Provider payment history | CCWIS',
        loadComponent: () =>
          import('./features/finance/provider-payments.component').then((m) => m.ProviderPaymentsComponent),
      },
      {
        path: 'finance/cases/:caseId',
        title: 'Case finance records | CCWIS',
        loadComponent: () =>
          import('./features/finance/finance-case.component').then((m) => m.FinanceCaseComponent),
      },
      {
        path: 'finance/runs/:id',
        title: 'Payment run | CCWIS',
        loadComponent: () =>
          import('./features/finance/payment-run.component').then((m) => m.PaymentRunComponent),
      },
      {
        path: 'reporting/afcars',
        title: 'AFCARS | CCWIS',
        loadComponent: () =>
          import('./features/reporting/afcars-page.component').then((m) => m.AfcarsPageComponent),
      },
      {
        path: 'reporting/nytd',
        title: 'NYTD | CCWIS',
        loadComponent: () =>
          import('./features/reporting/nytd-page.component').then((m) => m.NytdPageComponent),
      },
      {
        path: 'reporting/nytd/:id',
        title: 'NYTD file | CCWIS',
        loadComponent: () =>
          import('./features/reporting/nytd-run.component').then((m) => m.NytdRunComponent),
      },
      {
        path: 'reporting/qa',
        title: 'QA case reviews | CCWIS',
        loadComponent: () =>
          import('./features/reporting/qa-cycles-page.component').then((m) => m.QaCyclesPageComponent),
      },
      {
        path: 'reporting/qa/reviews/:id',
        title: 'QA review | CCWIS',
        loadComponent: () =>
          import('./features/reporting/qa-review.component').then((m) => m.QaReviewComponent),
      },
      {
        path: 'reporting/qa/:id',
        title: 'QA review cycle | CCWIS',
        loadComponent: () =>
          import('./features/reporting/qa-cycle.component').then((m) => m.QaCycleComponent),
      },
      {
        path: 'reporting/afcars/:id',
        title: 'AFCARS file | CCWIS',
        loadComponent: () =>
          import('./features/reporting/afcars-run.component').then((m) => m.AfcarsRunComponent),
      },
      {
        path: 'persons/:id',
        title: 'Person | CCWIS',
        loadComponent: () =>
          import('./features/person/person-profile.component').then((m) => m.PersonProfileComponent),
      },
      {
        // Increment 157 (CJAMS header SEARCH).
        path: 'search',
        title: 'Search | CCWIS',
        loadComponent: () => import('./features/search/search.component').then((m) => m.SearchComponent),
      },
      {
        path: 'work/approvals',
        title: 'Approval queue | CCWIS',
        loadComponent: () => import('./features/work/approvals.component').then((m) => m.ApprovalsComponent),
      },
      {
        // Increment 162: the notification inbox and the user's preferences.
        path: 'notifications',
        title: 'Notifications | CCWIS',
        loadComponent: () =>
          import('./features/notifications/notifications.component').then((m) => m.NotificationsComponent),
      },
      {
        path: 'profile',
        title: 'My profile | CCWIS',
        loadComponent: () =>
          import('./features/profile/profile-page.component').then((m) => m.ProfilePageComponent),
      },
      {
        path: 'notifications/preferences',
        title: 'Notification preferences | CCWIS',
        loadComponent: () =>
          import('./features/notifications/notification-preferences.component').then(
            (m) => m.NotificationPreferencesComponent,
          ),
      },
      {
        // Increment 165: the supervisor workload view and one worker's items.
        path: 'work/workload',
        title: 'My Team | CCWIS',
        loadComponent: () => import('./features/work/workload.component').then((m) => m.WorkloadComponent),
      },
      {
        // C12 (CCWIS Field): the sync exception queue.
        path: 'work/sync-exceptions',
        title: 'Mobile sync exceptions | CCWIS',
        loadComponent: () =>
          import('./features/admin/mobile/sync-exceptions.component').then((m) => m.SyncExceptionsComponent),
      },
      {
        path: 'work/workload/:userId',
        title: 'Worker workload | CCWIS',
        loadComponent: () =>
          import('./features/work/workload-worker.component').then((m) => m.WorkloadWorkerComponent),
      },
      ...GENERATED_ROUTES,
    ],
  },
  {
    // UI refresh 2026-11: where an incomplete sign-in lands (auth.ts unauthorizedRoute); no session needed.
    path: 'unauthorized',
    title: "Sign-in didn't complete | CCWIS",
    loadComponent: () =>
      import('./features/not-found/sign-in-problem.component').then((m) => m.SignInProblemComponent),
  },
  {
    path: '**',
    title: 'Page not found | CCWIS',
    loadComponent: () => import('./features/not-found/not-found.component').then((m) => m.NotFoundComponent),
  },
]);
