import type { Level } from '../../core/session/session.service';

/** One function as the profile page shows it: what it is, how far it reaches, and extra actions. */
export interface AccessItem {
  readonly key: string;
  readonly label: string;
  readonly level: 'View' | 'View and work';
  /** Actions beyond viewing and working, e.g. "approve", "assign". */
  readonly also: readonly string[];
}

/** The functions of one area. */
export interface AccessArea {
  readonly area: string;
  readonly items: readonly AccessItem[];
}

/** Functional areas by the first part of a permission key (`module.resource.action`). */
const AREAS: Readonly<Record<string, string>> = {
  intake: 'Intake',
  investigation: 'CPS cases',
  appeal: 'Appeals',
  casework: 'Service cases',
  person: 'People',
  court: 'Court',
  icwa: 'ICWA',
  icpc: 'Interstate (ICPC)',
  eligibility: 'IV-E eligibility',
  finance: 'Payments and finance',
  provider: 'Providers',
  documents: 'Documents',
  esign: 'E-signature',
  reporting: 'Reporting',
  search: 'Search',
  workflow: 'Approvals and workload',
  config: 'Administration',
};

/** Modules every signed-in user needs to run the application; not shown as access. */
const HIDDEN = new Set(['platform']);

/** Resource words that are abbreviations in permission keys. */
const WORDS: Readonly<Record<string, string>> = {
  pa: 'purchase authorization',
  ive: 'IV-E',
  qa: 'QA',
  afcars: 'AFCARS',
  nytd: 'NYTD',
  ncands: 'NCANDS',
};

const VIEW_ACTIONS = new Set(['read', 'use', 'access']);
const words = (s: string) =>
  s
    .split('-')
    .map((w) => WORDS[w] ?? w)
    .join(' ');
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Increment 198 (user profile; product owner 2026-11-03): the user's effective access (all their
 * roles and administrator add-ons combined, as the session carries it) grouped by area in the order
 * of the main navigation. One row per function: "View" or "View and work", and any further actions.
 */
export function groupAccess(permissions: Readonly<Record<string, Level>>): AccessArea[] {
  const fns = new Map<string, { area: string; label: string; work: boolean; also: Set<string> }>();
  for (const [key, level] of Object.entries(permissions)) {
    if (level === 'none') continue;
    const [module = '', resource = module, ...actionParts] = key.split('.');
    if (HIDDEN.has(module)) continue;
    const action = actionParts.join(' ') || 'read';
    const id = `${module}.${resource}`;
    const fn = fns.get(id) ?? {
      area: AREAS[module] ?? sentence(words(module)),
      label: sentence(words(resource)),
      work: false,
      also: new Set<string>(),
    };
    if (level !== 'read' || action !== 'read') fn.work = true;
    if (!VIEW_ACTIONS.has(action)) fn.also.add(words(action));
    fns.set(id, fn);
  }
  const byArea = new Map<string, AccessItem[]>();
  for (const [key, fn] of fns) {
    const items = byArea.get(fn.area) ?? [];
    items.push({ key, label: fn.label, level: fn.work ? 'View and work' : 'View', also: [...fn.also].sort() });
    byArea.set(fn.area, items);
  }
  const order = Object.values(AREAS);
  const rank = (a: string) => (order.includes(a) ? order.indexOf(a) : order.length);
  return [...byArea]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([area, items]) => ({ area, items: items.sort((x, y) => x.label.localeCompare(y.label)) }));
}
