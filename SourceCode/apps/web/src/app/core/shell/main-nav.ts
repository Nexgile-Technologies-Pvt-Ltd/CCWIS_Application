import type { IconName } from '@ccwis/design/menu';

/**
 * The main navigation (increment 195; the LEFT side navigation since increment 199): the same
 * destinations, permissions and levels as before, in groups. Each destination still shows only to
 * roles that can use it; a group shows only when at least one of its destinations does, and a
 * group with one destination for this user shows that destination without a group label.
 */
export interface NavItem {
  readonly label: string;
  readonly icon: IconName;
  readonly link: string;
  readonly permission: string;
  readonly level: 'read' | 'use';
  /**
   * Increment 224: the name the link takes when it is the only destination of its group the user
   * sees (the group then shows as one plain link), e.g. the report list is "Intake" for a reader.
   */
  readonly soloLabel?: string;
  /**
   * Mockups 2026-11-06: a second permission that also shows the destination (the My Cases page
   * holds CPS lists and a service list, so either worker sees it).
   */
  readonly orPermission?: readonly [string, 'read' | 'use'];
}

export interface NavGroupDef {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly items: readonly NavItem[];
  /** Mockups 2026-11-06: the group's destinations show under it from the start (Cases). */
  readonly openByDefault?: boolean;
}

/** A group as one user sees it: only the destinations their permissions allow. */
export interface NavGroup extends NavGroupDef {
  /** True when the group has two or more destinations (a labelled section); otherwise one link. */
  readonly menu: boolean;
}

export const NAV_GROUPS: readonly NavGroupDef[] = [
  {
    id: 'workspace',
    label: 'Workspace',
    icon: 'home',
    items: [
      {
        label: 'Workspace',
        icon: 'home',
        link: '/app/home',
        permission: 'workflow.queue.read',
        level: 'read',
      },
    ],
  },
  {
    id: 'intake',
    label: 'Intake',
    icon: 'phone',
    // Increment 224 (intake redesign): the intake pages that already exist, as sub-items: the
    // report list's own tabs (its `scope`), the list and New report, with the list's permissions.
    items: [
      {
        label: 'My reports',
        icon: 'person',
        link: '/app/intake?scope=mine',
        permission: 'intake.report.use',
        level: 'use',
      },
      {
        label: 'Waiting for screening',
        icon: 'hourglass_empty',
        link: '/app/intake?scope=pending',
        permission: 'intake.report.decide',
        level: 'use',
      },
      {
        label: 'Report list',
        soloLabel: 'Intake',
        icon: 'list',
        link: '/app/intake',
        permission: 'intake.report.read',
        level: 'read',
      },
      {
        label: 'Create report',
        icon: 'add_circle',
        link: '/app/intake/new',
        permission: 'intake.report.use',
        level: 'use',
      },
    ],
  },
  {
    // Increment 157 (header SEARCH): people, reports and cases, trimmed by each record's read rule.
    id: 'search',
    label: 'Search',
    icon: 'search',
    items: [
      {
        label: 'Search',
        icon: 'search',
        link: '/app/search',
        permission: 'search.global.read',
        level: 'read',
      },
    ],
  },
  {
    id: 'cases',
    label: 'Cases',
    icon: 'folder_open',
    openByDefault: true,
    items: [
      {
        // Mockups 2026-11-06: the worker's assigned case lists (the Workspace's "My Cases" tab).
        label: 'My cases',
        icon: 'work',
        link: '/app/my-cases',
        // The Workspace draws the case lists for caseworkers and service workers (who use cases).
        permission: 'investigation.case.use',
        level: 'use',
        orPermission: ['casework.case.use', 'use'],
      },
      {
        label: 'CPS cases',
        icon: 'folder_open',
        link: '/app/investigation',
        permission: 'investigation.case.read',
        level: 'read',
      },
      {
        label: 'Service cases',
        icon: 'support',
        link: '/app/casework',
        permission: 'casework.case.read',
        level: 'read',
      },
      {
        // GAP and adoption release: the adoption cases (after finalisation) have their own list.
        label: 'Adoption cases',
        icon: 'favorite',
        link: '/app/casework/adoption',
        permission: 'casework.case.read',
        level: 'read',
      },
    ],
  },
  {
    id: 'finance',
    label: 'Eligibility & finance',
    icon: 'account_balance',
    items: [
      {
        label: 'IV-E eligibility',
        icon: 'account_balance',
        link: '/app/eligibility',
        permission: 'eligibility.ive.read',
        level: 'read',
      },
      {
        label: 'Payments',
        icon: 'attach_money',
        link: '/app/finance',
        permission: 'finance.validation.read',
        level: 'read',
      },
      {
        label: 'Credit checks',
        icon: 'credit_card',
        link: '/app/credit-checks',
        permission: 'casework.credit-check.batch',
        level: 'use',
      },
    ],
  },
  {
    id: 'interstate',
    label: 'Interstate',
    icon: 'flight',
    items: [
      { label: 'ICPC', icon: 'flight', link: '/app/icpc', permission: 'icpc.request.read', level: 'read' },
    ],
  },
  {
    id: 'reporting',
    label: 'Reporting',
    icon: 'assessment',
    items: [
      {
        label: 'AFCARS',
        icon: 'assessment',
        link: '/app/reporting/afcars',
        permission: 'reporting.afcars.read',
        level: 'read',
      },
      {
        label: 'NYTD',
        icon: 'school',
        link: '/app/reporting/nytd',
        permission: 'reporting.nytd.read',
        level: 'read',
      },
      {
        label: 'QA reviews',
        icon: 'insights',
        link: '/app/reporting/qa',
        permission: 'reporting.qa-review.read',
        level: 'read',
      },
    ],
  },
  {
    // Mockups 2026-11-06 (supervisor Workspace): Approvals is its own destination (shield icon) for
    // roles that decide approvals; Workload follows as its own. Same links and permissions.
    id: 'approvals',
    label: 'Approvals',
    icon: 'verified_user',
    items: [
      {
        label: 'Approvals',
        icon: 'verified_user',
        link: '/app/work/approvals',
        permission: 'workflow.approval.decide',
        level: 'use',
      },
    ],
  },
  {
    id: 'oversight',
    label: 'Workload',
    icon: 'groups',
    items: [
      {
        // Increment 165 (supervisor menu WORKLOAD).
        label: 'Workload',
        icon: 'groups',
        link: '/app/work/workload',
        permission: 'workflow.workload.read',
        level: 'read',
      },
      {
        // C12 (CCWIS Field): the sync exception queue, for supervisors and device administrators.
        label: 'Mobile sync exceptions',
        icon: 'report',
        link: '/app/work/sync-exceptions',
        permission: 'workflow.workload.read',
        level: 'read',
        orPermission: ['mobile.device.manage', 'use'],
      },
    ],
  },
  {
    id: 'admin',
    label: 'Administration',
    icon: 'settings',
    items: [
      {
        label: 'Administration',
        icon: 'settings',
        link: '/app/admin',
        permission: 'config.change-package.read',
        level: 'read',
      },
      {
        // C12 (CCWIS Field): the devices, their unsent work, revoke and wipe.
        label: 'Mobile devices',
        icon: 'phone',
        link: '/app/admin/mobile-devices',
        permission: 'mobile.device.manage',
        level: 'use',
      },
    ],
  },
];

/** The groups one user sees, given a permission check (the session's `can`). */
export function visibleGroups(
  can: (permission: string, level: 'read' | 'use') => boolean,
  groups: readonly NavGroupDef[] = NAV_GROUPS,
): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) => can(i.permission, i.level) || (!!i.orPermission && can(i.orPermission[0], i.orPermission[1])),
      ),
    }))
    .filter((g) => g.items.length > 0)
    .map((g) => ({
      ...g,
      menu: g.items.length > 1,
      // Increment 224: a lone destination takes its solo name (the report list is "Intake").
      items: g.items.length === 1 ? g.items.map((i) => ({ ...i, label: i.soloLabel ?? i.label })) : g.items,
    }));
}

/** Increment 224: a destination's path and query (`/app/intake?scope=mine`), for `routerLink` and `queryParams`. */
export function splitLink(link: string): { path: string; query: Record<string, string> } {
  const [path = '', search = ''] = link.split('?');
  const query: Record<string, string> = {};
  new URLSearchParams(search).forEach((v, k) => (query[k] = v));
  return { path, query };
}

/**
 * Increment 224: the one destination that is the current page (its link), or null. The path must
 * be the destination's path or under it (the longest wins); a destination with a query (a tab of
 * a list) is current only when the address has that query, and then it wins over the bare list.
 */
export function activeItemLink(url: string, groups: readonly NavGroupDef[]): string | null {
  const [path = '', rest = ''] = url.split('#')[0]?.split('?') ?? [];
  const params = new URLSearchParams(rest);
  let best: { link: string; score: number } | null = null;
  for (const g of groups) {
    for (const i of g.items) {
      const target = splitLink(i.link);
      const pathHit = path === target.path || path.startsWith(`${target.path}/`);
      if (!pathHit) continue;
      const query = Object.entries(target.query);
      if (query.some(([k, v]) => params.get(k) !== v)) continue;
      const score = target.path.length * 10 + query.length;
      if (!best || score > best.score) best = { link: i.link, score };
    }
  }
  return best?.link ?? null;
}

/** The group holding the page at `url` (the longest matching destination), or null. */
export function activeGroupId(url: string, groups: readonly NavGroupDef[]): string | null {
  const link = activeItemLink(url, groups);
  return link === null ? null : (groups.find((g) => g.items.some((i) => i.link === link))?.id ?? null);
}

/**
 * Increment 224 (intake redesign): the Quick Actions card under the left navigation. Shortcuts to
 * pages that already exist, each with the permission of the page it opens: New report, and the
 * global search filtered to people, cases or intakes (the search page's own `type` filter).
 */
export const QUICK_ACTIONS: readonly NavItem[] = [
  {
    label: 'Create intake report',
    icon: 'add_circle',
    link: '/app/intake/new',
    permission: 'intake.report.use',
    level: 'use',
  },
  {
    label: 'Search person',
    icon: 'person',
    link: '/app/search?type=person',
    permission: 'search.global.read',
    level: 'read',
  },
  {
    label: 'Search case',
    icon: 'folder_open',
    link: '/app/search?type=case',
    permission: 'search.global.read',
    level: 'read',
  },
  {
    label: 'Search reports',
    icon: 'topic',
    link: '/app/search?type=report',
    permission: 'search.global.read',
    level: 'read',
  },
];

/** The quick actions one user may use. */
export function visibleQuickActions(
  can: (permission: string, level: 'read' | 'use') => boolean,
  actions: readonly NavItem[] = QUICK_ACTIONS,
): NavItem[] {
  return actions.filter((a) => can(a.permission, a.level));
}

/**
 * Increment 199: whether the left navigation shows as icons only. Where it collapses by itself
 * (`auto`: a record page or a tablet width) it is collapsed unless the user expanded it there
 * (`override`); elsewhere the user's remembered choice (`pref`) applies, expanded by default.
 */
export function navCollapsed(state: {
  auto: boolean;
  override: boolean | null;
  pref: boolean | null;
}): boolean {
  if (state.override !== null) return state.override;
  return state.auto ? true : (state.pref ?? false);
}
