import type { SubsidyProgram } from './subsidy-rate-api';

/** Increment 284 (GAP2-2, GAP4-23, ADP4-35): what a Workspace notice is about. */
export type SubsidyNoticeKind =
  | 'agreement-ending'
  | 'rate-ending'
  | 'rate-lapsed'
  | 'review-due'
  | 'suspension-draft'
  | 'suspension-waiting';

export interface SubsidyNotice {
  readonly kind: SubsidyNoticeKind;
  readonly agreementId: string;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childPersonId: string;
  readonly childName: string;
  readonly childNumber: string;
  readonly program: SubsidyProgram;
  readonly on: string;
  readonly overdue: boolean;
  readonly suspensionId?: string;
}

/** `GET /finance/subsidy-notices?days=`: the signed-in worker's notices and next annual reviews. */
export interface SubsidyNotices {
  readonly today: string;
  readonly days: number;
  /** The agency's default window (`notice-days`). */
  readonly defaultDays: number;
  readonly notices: readonly SubsidyNotice[];
  readonly nextReviews: readonly { caseId: string; childPersonId: string; dueOn: string }[];
}

/** `GET /finance/cases/:id/subsidy-pending?childPersonId=`: the child's records waiting for approval. */
export interface SubsidyPending {
  readonly items: readonly {
    kind: 'agreement' | 'rate' | 'review' | 'suspension' | 'extension' | 'switch';
    id: string;
    on: string | null;
    sentAt: string | null;
    sub: string;
  }[];
}
