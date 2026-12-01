/** Who completes the required-documents checklist, the agency's setting (increment 61). */
export type ChecklistBy = 'worker' | 'administrator' | 'either';

/** ICPC request as the API returns it (increment 49). */
export interface IcpcRequestView {
  id: string;
  /** Increment 132 (F4 phase 1): sent back as If-Match on edits. */
  version: number;
  caseId: string;
  childPersonId: string;
  batchId: string;
  requestNumber: string;
  receivingState: string;
  placementType: string;
  resourceName: string | null;
  resourceAddress: string | null;
  status: string;
  sentAt: string | null;
  sendCount: number;
  decisionOn: string | null;
  decisionNote: string | null;
  communications: { at: string; by: string; direction: 'sent' | 'received'; note: string }[];
  closedOn: string | null;
  closeReason: string | null;
  reopenCount: number;
  documents: { key: string; completedOn: string | null; documentId: string | null }[];
  /** Increment 180: priority (Regulation No. 7), copy and Form 100B. */
  priority: boolean;
  priorityReason: string | null;
  priorityOrderOn: string | null;
  copiedFromId?: string | null;
  placementStatus?: { status: string; on: string; reason?: string; newPlacement?: string; sentOn?: string }[];
  closureReason?: string | null;
  closureSentOn?: string | null;
  /** Who completes the checklist (increment 61, Q49-2); the administrator's list carries it. */
  checklistBy?: ChecklistBy;
  /** The administrator's list adds the child and the case. */
  childName?: string;
  childBirthDate?: string | null;
  caseNumber?: string;
}

export const ICPC_STATUS: Record<string, string> = {
  draft: 'Draft',
  'under-review': 'With the compact administrator',
  sent: 'Sent to the receiving state',
  approved: 'Placement approved',
  denied: 'Placement denied',
  closed: 'Closed',
};
