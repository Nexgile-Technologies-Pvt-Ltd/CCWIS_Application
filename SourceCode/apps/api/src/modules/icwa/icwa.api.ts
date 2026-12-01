import type { Tx } from '../../infrastructure/unit-of-work.js';

/** Public contract of the `icwa` module (25 CFR 23; increment 16). */
export const ICWA_RECORD = 'icwa.child';
export const ICWA_WORKFLOW = 'icwa.determination';
export const ICWA_GATED_HEARINGS_TABLE = 'icwa.gated-hearings';

export interface IcwaReader {
  /**
   * Whether a hearing about the child may be recorded as held: when there is reason to know the
   * child is an Indian child, a gated hearing needs a notice sent the configured days before.
   */
  hearingGate(
    tx: Tx,
    childPersonId: string,
    hearing: { id: string; type: string; on: string },
  ): Promise<{ allowed: boolean; reason: string }>;
}
export const ICWA_READER = Symbol('ICWA_READER');

/** What the ICWA module knows about a child, for AFCARS 1355.44(b)(3)–(b)(6) (increment 35). */
export interface IcwaAfcarsFacts {
  readonly childPersonId: string;
  /** Inquiries made, and whether any gave reason to know (25 CFR 23.107). */
  readonly inquired: boolean;
  readonly reasonToKnow: boolean;
  /** Current affiliations (not ended): tribe code and status (member, eligible, claimed). */
  readonly affiliations: readonly { tribe: string; status: string }[];
  /** Tribes named in inquiries. */
  readonly tribesNamed: readonly string[];
  /** The latest confirmed determination. */
  readonly determination: { applies: boolean; determinedOn: string } | null;
  /** A legal notice was sent (25 U.S.C. 1912(a)). */
  readonly noticeSent: boolean;
}
export interface IcwaAfcarsSource {
  facts(tx: Tx, childPersonIds: readonly string[]): Promise<IcwaAfcarsFacts[]>;
}
export const ICWA_AFCARS_SOURCE = Symbol('ICWA_AFCARS_SOURCE');
