import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import type { Tone } from '@ccwis/design/angular';

/** QA case review shapes (increments 52, 163), as the reporting API returns them. */
export interface OutcomeRating {
  rating: string;
  applicable: number;
  strengths: number;
  needsImprovement: number;
}

export interface CycleReviewRow {
  id: string;
  version: number;
  caseId: string;
  caseNumber: string;
  status: string;
  reviewerId: string | null;
  reviewerName: string | null;
  assignedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  outcome: string | null;
  outcomeRatings: Record<string, OutcomeRating> | null;
}

export interface CycleView {
  id: string;
  name: string;
  status: string;
  sampleSize: number;
  poolSize: number | null;
  seed: number | null;
  sampledAt: string | null;
  closeNote: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  instrument: { key: string; version: number };
  criteria: { caseTypes: string[]; status: string; openedFrom?: string; programAreas?: string[] };
  reviews: CycleReviewRow[];
}

export interface MyReviewRow {
  id: string;
  cycleId: string;
  cycleName: string;
  cycleStatus: string;
  caseId: string;
  caseNumber: string;
  status: string;
  assignedAt: string | null;
  submittedAt: string | null;
  decisionNote: string | null;
}

export interface ReviewItem {
  key: string;
  label: string;
  outcome: string;
  outcomeLabel: string;
  applicable: boolean;
  reason: string;
}

export interface ReviewView {
  id: string;
  version: number;
  cycleId: string;
  cycleName: string;
  cycleStatus: string;
  periodFrom: string | null;
  periodTo: string | null;
  caseId: string;
  caseNumber: string;
  status: string;
  reviewerName: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  submittedAt: string | null;
  outcome: string | null;
  answers: FormResponse | null;
  itemRatings: Record<string, { rating: string }> | null;
  outcomeRatings: Record<string, OutcomeRating> | null;
  instrument: { key: string; version: number; form: FormDefinition };
  items: ReviewItem[];
  outcomes: { key: string; label: string }[];
  canEdit: boolean;
  canDecide: boolean;
}

export interface ResultsView {
  reviewCount: number;
  approvedCount: number;
  statuses: Record<string, number>;
  items: {
    key: string;
    label: string;
    outcome: string;
    strength: number;
    needsImprovement: number;
    notApplicable: number;
  }[];
  outcomes: { key: string; label: string; ratings: Record<string, number> }[];
}

/** Workflow `reporting.qa-review` states; `completed` is a review finished before increment 163. */
export const REVIEW_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Not assigned', tone: 'neutral' },
  assigned: { label: 'Assigned', tone: 'info' },
  submitted: { label: 'Waiting for approval', tone: 'info' },
  returned: { label: 'Returned to the reviewer', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  completed: { label: 'Approved', tone: 'success' },
};
export const reviewStatus = (s: string) => REVIEW_STATUS[s] ?? { label: s, tone: 'neutral' as Tone };

/** Code table `qa-outcome-rating`, for the outcome columns. */
export const OUTCOME_RATING_TABLE = 'qa-outcome-rating';
