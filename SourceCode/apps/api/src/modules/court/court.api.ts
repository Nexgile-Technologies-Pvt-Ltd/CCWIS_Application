import { eventName } from '@ccwis/contracts';
import type { Tx } from '../../infrastructure/unit-of-work.js';

/** Public contract of the `court` module (data model §2.8; increment 11). */
export const COURT_TIMERS_TABLE = 'court.timer-durations';

export const COURT_EVENTS = {
  petitionFiled: eventName('court', 'LegalAction', 'Filed'),
  hearingHeld: eventName('court', 'Hearing', 'Held'),
  /** C15: a scheduled hearing's details were saved, or it was continued or cancelled (hearing-changed.ts). */
  hearingChanged: eventName('court', 'Hearing', 'Changed'),
  orderRecorded: eventName('court', 'CourtOrder', 'Recorded'),
  custodyChanged: eventName('court', 'LegalCustody', 'Changed'),
  parentalRightsEnded: eventName('court', 'ParentalRights', 'Ended'),
} as const;

/** A court order as other modules see it (increment 13: the IV-E judicial determinations). */
export interface CourtOrderFact {
  readonly orderedOn: string;
  readonly type: string;
  readonly hearingType: string;
  readonly contraryToWelfare: boolean | null;
  readonly reasonableEffortsPrevent: boolean | null;
  readonly reasonableEffortsPermanency: boolean | null;
  readonly bestInterest: boolean | null;
  /** The permanency goal the order sets, if any (increment 26, Q12-1). */
  readonly permanencyGoal: string | null;
  /** Increment 170 (IV-E judicial determination): the hearing date, the judge and the next hearing. */
  readonly hearingOn?: string | null;
  readonly judge?: string | null;
  readonly nextHearingOn?: string | null;
}

/** A parent's rights to a child as other modules see them (increment 21: legally free for adoption). */
export interface ParentalRightsFact {
  readonly parentPersonId: string;
  readonly status: string;
  readonly effectiveOn: string;
  readonly appealed: boolean;
}

export interface CourtReader {
  /** Orders about a child on a case, oldest first. */
  ordersForChild(tx: Tx, caseId: string, childPersonId: string): Promise<CourtOrderFact[]>;
  /** Held hearings about the children, oldest first (AFCARS 1355.44(f)(3)–(f)(4); increment 33). */
  heldHearingsForChildren(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<{ childPersonId: string; type: string; heldOn: string }[]>;
  /** Termination of parental rights petitions filed for the children (AFCARS (c)(5)(i); increment 37). */
  tprPetitionsForChildren(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<{ childPersonId: string; filedOn: string }[]>;
  /** Recorded ends of parental rights for the children (AFCARS (c)(5)). */
  parentalRightsForChildren(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<(ParentalRightsFact & { childPersonId: string })[]>;
  /** Recorded ends of parental rights for a child (termination, relinquishment, a deceased parent). */
  parentalRightsForChild(tx: Tx, childPersonId: string): Promise<ParentalRightsFact[]>;
}
export const COURT_READER = Symbol('COURT_READER');

/** Increment 274: a court order as it is recorded, for the modules that follow it. */
export interface RecordedOrderFact {
  readonly caseId: string;
  readonly childPersonId: string;
  readonly orderId: string;
  readonly type: string;
  readonly orderedOn: string;
}
/**
 * Increment 274 (defect D3): modules that follow the court's orders register here (dependency
 * inversion, as the removal listeners); finance sets the guardianship agreement's start from the
 * order of custody and guardianship. Called inside the order's unit of work.
 */
export interface CourtOrderListener {
  orderRecorded(tx: Tx, order: RecordedOrderFact): Promise<void>;
}
export interface CourtOrderListeners {
  addOrderListener(listener: CourtOrderListener): void;
}
export const COURT_ORDER_LISTENERS = Symbol('COURT_ORDER_LISTENERS');
