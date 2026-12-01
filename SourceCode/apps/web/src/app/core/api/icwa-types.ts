/** ICWA record of a child (increment 16). */
export interface IcwaView {
  readonly childPersonId: string;
  readonly reasonToKnow: boolean;
  readonly inquiries: {
    id: string;
    askedOn: string;
    respondent: string;
    respondentName: string | null;
    response: string;
    tribesNamed: string[];
    note: string | null;
  }[];
  readonly affiliations: {
    id: string;
    tribe: string;
    status: string;
    source: string;
    effectiveOn: string;
    endedOn: string | null;
    reason: string | null;
  }[];
  readonly determination: {
    id: string;
    versionNo: number;
    status: string;
    applies: boolean;
    tribe: string | null;
    basis: string;
    determinedOn: string;
    retroactiveReview: boolean;
    decisionNote: string | null;
    checks: { key: string; label: string; met: boolean; detail: string }[];
  } | null;
  readonly notices: {
    id: string;
    caseId: string;
    hearingId: string | null;
    hearingOn: string;
    status: string;
    sentOn: string | null;
    method: string | null;
    recipients: {
      id: string;
      kind: string;
      name: string;
      receivedOn: string | null;
      response: string | null;
      respondedOn: string | null;
      /** Increment 132 (F4 phase 1): sent back as If-Match. */
      version: number;
    }[];
  }[];
}
