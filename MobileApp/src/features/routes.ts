import type { CaseKind } from '@/core/api/types';

/**
 * Links between the shell and the features' screens. Each feature implements its routes under
 * src/app/(app)/<feature>/; the shell and other features link only through these functions.
 */
const q = (params: Record<string, string | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join('&');

export const routes = {
  // Shell
  myDay: () => '/',
  cases: () => '/cases',
  syncCenter: () => '/sync',
  more: () => '/more',
  case: (kind: CaseKind, id: string) => `/case/${kind}/${encodeURIComponent(id)}`,
  person: (id: string, from?: { kind: CaseKind; caseId: string }) =>
    `/person/${encodeURIComponent(id)}${from ? `?${q({ kind: from.kind, caseId: from.caseId })}` : ''}`,
  search: () => '/search',
  conflict: (conflictId: string) => `/sync/conflict/${encodeURIComponent(conflictId)}`,
  // Visits (MOB-VIS)
  newVisit: (kind: CaseKind, caseId: string) => `/visits/new?${q({ kind, caseId })}`,
  visit: (contactId: string) => `/visits/${encodeURIComponent(contactId)}`,
  // Visit safety and directions (MOB-SAFE-01..03, MOB-GEO-01)
  safety: () => '/safety',
  checkIn: (kind?: CaseKind, caseId?: string) => (kind && caseId ? `/safety/check-in?${q({ kind, caseId })}` : '/safety/check-in'),
  directions: (kind: CaseKind, caseId: string) => `/safety/directions?${q({ kind, caseId })}`,
  // Alerts (MOB-NOTE-01..03)
  alerts: () => '/alerts',
  alert: (id: string) => `/alerts/${encodeURIComponent(id)}`,
} as const;
