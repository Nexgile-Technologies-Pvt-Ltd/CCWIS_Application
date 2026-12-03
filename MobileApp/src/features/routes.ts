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
  // Forms (MOB-FORM, MOB-APPR, MOB-SIG)
  assessments: (kind: CaseKind, caseId: string) => `/forms/assessments?${q({ kind, caseId })}`,
  startAssessment: (kind: CaseKind, caseId: string) => `/forms/assessments/start?${q({ kind, caseId })}`,
  assessment: (kind: CaseKind, caseId: string, id: string) => `/forms/assessments/${encodeURIComponent(id)}?${q({ kind, caseId })}`,
  approvals: () => '/forms/approvals',
  approval: (id: string) => `/forms/approvals/${encodeURIComponent(id)}`,
  signatures: (caseId: string) => `/forms/signatures?${q({ caseId })}`,
  signature: (caseId: string, envelopeId: string, signerId: string) =>
    `/forms/signatures/${encodeURIComponent(signerId)}?${q({ caseId, envelopeId })}`,
} as const;
