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
  /** `add`: opened from Cases' "Add a case" (MOB-BRF-02): the same search, titled and explained for adding. */
  search: (opts?: { add?: boolean }) => (opts?.add ? '/search?mode=add' : '/search'),
  /** C19 (MOB-GEO-03): the clients' homes on a map. */
  map: () => '/map',
  conflict: (conflictId: string) => `/sync/conflict/${encodeURIComponent(conflictId)}`,
  // Visits (MOB-VIS)
  newVisit: (kind: CaseKind, caseId: string) => `/visits/new?${q({ kind, caseId })}`,
  visit: (contactId: string) => `/visits/${encodeURIComponent(contactId)}`,
  // Body diagram (MOB-BODY): the note's diagrams and the child picker, one diagram, one mark.
  bodyDiagram: (contactId: string) => `/body-diagram/note/${encodeURIComponent(contactId)}`,
  bodyDiagramEdit: (diagramId: string) => `/body-diagram/${encodeURIComponent(diagramId)}`,
  bodyDiagramMark: (diagramId: string, markerId: string) =>
    `/body-diagram/${encodeURIComponent(diagramId)}/mark/${encodeURIComponent(markerId)}`,
  // Media (MOB-ATT). `owner` is what the files belong to: 'contact' (a note), 'case', 'person', or a
  // feature's own type such as 'body-marker'. Capture screens go back when the file is saved.
  media: (t: MediaTarget) => `/media?${q(targetParams(t))}`,
  // `category` and `title` preset the form (the worker can still edit the title); `prompt` is shown
  // above the viewfinder, for example the body diagram's scale-reference reminder.
  mediaCamera: (t: MediaTarget & { mode?: 'photo' | 'video'; category?: string; title?: string; prompt?: string }) =>
    `/media/camera?${q({ ...targetParams(t), mode: t.mode, category: t.category, title: t.title, prompt: t.prompt })}`,
  mediaAudio: (t: MediaTarget) => `/media/audio?${q(targetParams(t))}`,
  attachment: (attachmentId: string) => `/media/${encodeURIComponent(attachmentId)}`,
  annotate: (attachmentId: string) => `/media/${encodeURIComponent(attachmentId)}/annotate`,
  // Case documents kept on the device (MOB-BRF-03) and the in-app viewer for a kept document.
  caseDocuments: (kind: CaseKind, caseId: string) => `/media/documents?${q({ kind, caseId })}`,
  keptDocument: (documentId: string) => `/media/documents/${encodeURIComponent(documentId)}`,
  // Forms (MOB-FORM, MOB-APPR, MOB-SIG)
  assessments: (kind: CaseKind, caseId: string) => `/forms/assessments?${q({ kind, caseId })}`,
  startAssessment: (kind: CaseKind, caseId: string) => `/forms/assessments/start?${q({ kind, caseId })}`,
  assessment: (kind: CaseKind, caseId: string, id: string, mode?: 'conflict') =>
    `/forms/assessments/${encodeURIComponent(id)}?${q({ kind, caseId, mode })}`,
  approvals: () => '/forms/approvals',
  approval: (id: string) => `/forms/approvals/${encodeURIComponent(id)}`,
  signatures: (caseId: string) => `/forms/signatures?${q({ caseId })}`,
  signature: (caseId: string, envelopeId: string, signerId: string) =>
    `/forms/signatures/${encodeURIComponent(signerId)}?${q({ caseId, envelopeId })}`,
  // Visit safety and directions (MOB-SAFE-01..03, MOB-GEO-01)
  safety: () => '/safety',
  checkIn: (kind?: CaseKind, caseId?: string) => (kind && caseId ? `/safety/check-in?${q({ kind, caseId })}` : '/safety/check-in'),
  directions: (kind: CaseKind, caseId: string) => `/safety/directions?${q({ kind, caseId })}`,
  // Alerts (MOB-NOTE-01..03)
  alerts: () => '/alerts',
  alert: (id: string) => `/alerts/${encodeURIComponent(id)}`,
} as const;

export interface MediaTarget {
  kind: CaseKind;
  caseId: string;
  ownerType: string;
  ownerId: string;
  /** A heading for the list, for example "Home visit, 3 Dec" (no case data in logs; screens only). */
  label?: string;
}

function targetParams(t: MediaTarget): Record<string, string | undefined> {
  return { kind: t.kind, caseId: t.caseId, ownerType: t.ownerType, ownerId: t.ownerId, label: t.label };
}
