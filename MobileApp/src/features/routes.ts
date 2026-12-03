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
  // Body diagram (MOB-BODY): the note's diagrams and the child picker, one diagram, one mark.
  bodyDiagram: (contactId: string) => `/body-diagram/note/${encodeURIComponent(contactId)}`,
  bodyDiagramEdit: (diagramId: string) => `/body-diagram/${encodeURIComponent(diagramId)}`,
  bodyDiagramMark: (diagramId: string, markerId: string) =>
    `/body-diagram/${encodeURIComponent(diagramId)}/mark/${encodeURIComponent(markerId)}`,
} as const;
