import { shortDate, shortDateTime } from '@ccwis/design/angular';
import type { PlacementExitView, RateCategory } from '../../core/api/ccwis-api';

/** Increment 243: `GET casework/placements/:id/review` (the supervisor's placement review). */
export interface PlacementReviewView {
  readonly id: string;
  readonly childName: string | null;
  readonly type: 'placement' | 'exit' | 'edit' | 'void';
  readonly status: string;
  readonly statusLabel: string;
  readonly provider: {
    readonly externalId: string;
    readonly name: string;
    readonly organizationName: string | null;
    readonly address: string | null;
    readonly phone: string | null;
    readonly primaryWorker: string | null;
    readonly programName: string | null;
  };
  readonly referralSentOn: string | null;
  readonly description: string | null;
  readonly startAt: string;
  readonly endAt: string | null;
  readonly outsideJurisdiction: boolean;
  readonly location: string | null;
  readonly jurisdiction: string | null;
  readonly relationshipToChild: string | null;
  readonly structure: string | null;
  readonly responseAccepted: 'yes' | 'no' | null;
  readonly declineReason: string | null;
  readonly rateCategory: RateCategory | null;
  readonly comments: string | null;
  readonly justification: string | null;
  readonly exceptionReason: string | null;
  /** Increment 266: with the exit's comments, luggage answer and least restrictive explanation. */
  readonly exit: PlacementExitView | null;
  readonly voidReason: string | null;
}

export const REVIEW_CODES = [
  'placement-structure',
  'placement-relationship',
  'placement-decline-reason',
  'placement-location',
  'placement-exit-type',
  'placement-exit-reason',
] as const;

const TYPE_LABEL: Record<PlacementReviewView['type'], string> = {
  placement: 'Placement',
  exit: 'Placement exit',
  edit: 'Placement change',
  void: 'Placement void',
};

type Label = (table: (typeof REVIEW_CODES)[number], key: string) => string;
const yesNo = (v: 'yes' | 'no' | null) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'Not recorded');
const or = (v: string | null | undefined) => (v && v.trim() ? v : 'Not recorded');

/**
 * Increment 243 (spec part B, B6 "Supervisor review fields"), in the video's order: Type, Provider
 * Information, Referral Sent Date, Description, Start Date, Outside Jurisdiction, Relationship To
 * Child, Placement Structure, Response Accepted, Reason For Decline, Rate Category, Program Name,
 * Comments and Approval Status; then what the worker added (least restrictive, exception) and the
 * pending exit or void.
 */
export function reviewFields(v: PlacementReviewView, label: Label): [string, string][] {
  const p = v.provider;
  const provider = [p.name, `Provider ID ${p.externalId}`, p.organizationName, p.address, p.phone]
    .filter(Boolean)
    .join(' · ');
  const out: [string, string][] = [
    ['Type', TYPE_LABEL[v.type] ?? 'Placement'],
    ['Provider information', provider],
    ['Referral sent date', v.referralSentOn ? shortDate(v.referralSentOn) : 'Not recorded'],
    ['Description', or(v.description)],
    ['Start date', shortDateTime(v.startAt)],
    [
      'Outside jurisdiction',
      v.outsideJurisdiction
        ? `Yes${v.location ? `: ${label('placement-location', v.location)}` : ''}${v.jurisdiction ? `, ${v.jurisdiction}` : ''}`
        : 'No',
    ],
    [
      'Relationship to child',
      v.relationshipToChild ? label('placement-relationship', v.relationshipToChild) : 'Not recorded',
    ],
    ['Placement structure', v.structure ? label('placement-structure', v.structure) : 'Not recorded'],
    ['Response accepted', yesNo(v.responseAccepted)],
    [
      'Reason for decline',
      v.declineReason ? label('placement-decline-reason', v.declineReason) : 'Not applicable',
    ],
    ['Rate category', v.rateCategory?.label || 'No rate category'],
    ['Program name', or(p.programName)],
    ['Comments', or(v.comments)],
    ['Approval status', v.statusLabel],
    ['Least restrictive placement', or(v.justification)],
  ];
  if (v.exceptionReason) out.push(['Exception reason', v.exceptionReason]);
  if (v.type === 'exit' && v.exit)
    out.push(
      ['End date and time', v.exit.at ? shortDateTime(v.exit.at) : 'Not recorded'],
      ['Exit type', label('placement-exit-type', v.exit.type)],
      ['Exit reason', v.exit.reason ? label('placement-exit-reason', v.exit.reason) : 'Not recorded'],
      // Increment 266 (GAP2-35, GAP3-2, GAP4-30): the exit block the supervisor reviews.
      ['Exit comments', or(v.exit.comments)],
      ['Did the child have luggage before their removal was exited?', yesNo(v.exit.luggage?.had ?? null)],
      ...(v.exit.luggage?.comments
        ? [['Luggage comments', v.exit.luggage.comments] as [string, string]]
        : []),
      ...(v.exit.justification
        ? [['Least restrictive placement (at exit)', v.exit.justification] as [string, string]]
        : []),
    );
  if (v.type === 'void') out.push(['Void reason', or(v.voidReason)]);
  return out;
}

/** The decision the supervisor sends; the comment is required for both (B6 "Supervisor Comment/Reason*"). */
export function reviewProblem(note: string): string {
  return note.trim() ? '' : 'Please enter Supervisor Comment/Reason.';
}
