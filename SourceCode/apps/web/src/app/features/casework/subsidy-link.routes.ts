import type { Routes } from '@angular/router';

/** The inbox's deep links to guardianship and adoption subsidy records (increments 275, 277-279). */
export const SUBSIDY_LINK_ROUTES: Routes = [
  {
    // The Cases menu's adoption case list: the service case list, adoption cases only.
    path: 'casework/adoption',
    title: 'Adoption cases | CCWIS',
    data: { program: 'adoption' },
    loadComponent: () => import('./service-case-list.component').then((m) => m.ServiceCaseListComponent),
  },
  {
    // Increment 275 (GAP3-14, ADP3-39): the inbox's link to a guardianship or adoption rate period.
    path: 'casework/cases/:id/subsidy-rates/:rateId',
    title: 'Subsidy rate | CCWIS',
    loadComponent: () => import('./subsidy-rate-link.component').then((m) => m.SubsidyRateLinkComponent),
  },
  {
    // Increment 277 (GAP4-39, ADP4-38): the inbox's link to a guardianship or adoption annual review.
    path: 'casework/cases/:id/annual-reviews/:reviewId',
    title: 'Annual review | CCWIS',
    loadComponent: () => import('./subsidy-review-link.component').then((m) => m.SubsidyReviewLinkComponent),
  },
  {
    // Increment 278 (GAP4-11, GAP4-34): the inbox's link to a suspension; without an id (and with
    // ?child=), the placement overlap error's link to the child's suspensions (GAP4-4).
    path: 'casework/cases/:id/subsidy-suspensions/:suspensionId',
    title: 'Suspension | CCWIS',
    loadComponent: () =>
      import('./subsidy-suspension-link.component').then((m) => m.SubsidySuspensionLinkComponent),
  },
  {
    path: 'casework/cases/:id/subsidy-suspensions',
    title: 'Suspension | CCWIS',
    loadComponent: () =>
      import('./subsidy-suspension-link.component').then((m) => m.SubsidySuspensionLinkComponent),
  },
  {
    // Increment 279: the inbox's link to an agreement change (switch or extension).
    path: 'casework/cases/:id/subsidy-changes/:changeId',
    title: 'Agreement change | CCWIS',
    loadComponent: () => import('./subsidy-change-link.component').then((m) => m.SubsidyChangeLinkComponent),
  },
  {
    // Increment 284 (ADP4-38, GAP2-2): a child's subsidy records (the adoption case rail, the
    // Workspace notices): the adoption case's Agreement documents tab, or the guardianship step.
    path: 'casework/cases/:id/agreement-documents/:sub',
    title: 'Agreement documents | CCWIS',
    loadComponent: () =>
      import('./subsidy-records-link.component').then((m) => m.SubsidyRecordsLinkComponent),
  },
];
