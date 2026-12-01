/**
 * Increment 252 (look rollout, home dashboards): which Workspace a signed-in user gets, from the
 * permissions the server granted (never from a role name). The intake worker's Workspace is chosen
 * before this (increment 224, `HomeComponent.intakeHome`). The first match wins, so a user with
 * several roles gets the Workspace of the one with the widest oversight.
 */
export type HomeRole =
  | 'supervisor'
  | 'director'
  | 'caseworker'
  | 'service'
  | 'ive'
  | 'finance'
  | 'qa'
  | 'state'
  | 'appeal'
  | 'other';

export type Can = (key: string, level: 'read' | 'use' | 'full') => boolean;

export function homeRole(can: Can): HomeRole {
  const decide = can('workflow.approval.decide', 'use');
  if (decide && (can('casework.case.assign', 'use') || can('intake.report.decide', 'use')))
    return 'supervisor';
  if (decide && can('workflow.workload.read', 'read')) return 'director';
  if (can('investigation.case.use', 'use')) return 'caseworker';
  if (can('casework.case.use', 'use')) return 'service';
  if (can('eligibility.ive.read', 'read')) return 'ive';
  if (can('finance.payment.read', 'read')) return 'finance';
  if (can('reporting.qa-review.use', 'use')) return 'qa';
  if (can('icpc.request.approve', 'use')) return 'state';
  if (can('appeal.case.use', 'use')) return 'appeal';
  return 'other';
}

/** The navy primary action of each Workspace's greeting header, shown only with its permission. */
export interface RoleAction {
  readonly label: string;
  readonly link: string;
  readonly icon: string;
  readonly permission: readonly [string, 'read' | 'use'];
}

export const ROLE_ACTIONS: Readonly<Record<HomeRole, RoleAction | null>> = {
  supervisor: null, // The supervisor keeps "New report" and "Approval queue" (increment 192).
  director: {
    label: 'Team workload',
    link: '/app/work/workload',
    icon: 'groups',
    permission: ['workflow.workload.read', 'read'],
  },
  caseworker: {
    label: 'My cases',
    // Mockups 2026-11-06: the My Cases page (the worker's case lists); was the CPS case list.
    link: '/app/my-cases',
    icon: 'folder_open',
    permission: ['investigation.case.read', 'read'],
  },
  service: {
    label: 'My service cases',
    link: '/app/my-cases',
    icon: 'folder_open',
    permission: ['casework.case.read', 'read'],
  },
  ive: {
    label: 'IV-E determinations',
    link: '/app/eligibility',
    icon: 'verified',
    permission: ['eligibility.ive.read', 'read'],
  },
  finance: {
    label: 'Payments',
    link: '/app/finance',
    icon: 'attach_money',
    permission: ['finance.payment.read', 'read'],
  },
  qa: {
    label: 'QA reviews',
    link: '/app/reporting/qa',
    icon: 'assessment',
    permission: ['reporting.qa-review.read', 'read'],
  },
  state: {
    label: 'ICPC requests',
    link: '/app/icpc',
    icon: 'public',
    permission: ['icpc.request.read', 'read'],
  },
  appeal: {
    label: 'My appeals',
    link: '/app/investigation',
    icon: 'flag',
    permission: ['appeal.case.use', 'use'],
  },
  other: null,
};
