/** Increment 213 (C-1.2): the groups of the persons section. */
export type PersonGroupKey = 'household' | 'others' | 'inactive' | 'collateral';

/** Increment 213 (C-1.3): a person's card on a CPS case or a service case (persons-section). */
export interface PersonCardFacts {
  readonly personId: string;
  /** The person ID, the one identifier on screen (owner decision Q8); null when sealed from the viewer. */
  readonly personNumber: string | null;
  /** Increment 214 (Q8, Q10): the on-screen Person ID and the photo document (null when not shown). */
  readonly personNumberSeq?: number | null;
  readonly photoDocumentId?: string | null;
  readonly birthDate: string | null;
  readonly birthDateEstimated: boolean;
  /** Code value (sex), shown as Gender. */
  readonly sex: string | null;
  readonly phones: readonly { type: string | null; value: string; preferred: boolean }[];
  /** Null when there is none, or it is confidential and the viewer may not see it. */
  readonly address: string | null;
  readonly addressConfidential: boolean;
  readonly programs: readonly { programArea: string; subProgramArea: string | null; startOn: string }[];
  readonly programHistoryCount: number;
  readonly group: PersonGroupKey;
  readonly roles: readonly string[];
  readonly personRole: string | null;
  readonly headOfHousehold: boolean;
}

/** Increment 213 (C-1.2): one entry of the quick person history. */
export interface QuickPersonLogRow {
  readonly id: string;
  readonly recordType: string;
  readonly cardId: string | null;
  readonly givenName: string;
  readonly familyName: string;
  readonly personId: string | null;
  readonly activity: string;
  readonly at: string;
  readonly userName: string;
}

export interface PersonsSection {
  /** When the intake was received (age at referral); the case's opening without an intake. */
  readonly referralAt: string;
  readonly cards: readonly PersonCardFacts[];
  readonly quickPersonLog: readonly QuickPersonLogRow[];
}

/** Increment 213 (C-1.3): every program assignment of a person (the program-area pop-up). */
export interface ProgramHistoryRow {
  readonly id: string;
  readonly recordType: string;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  readonly startOn: string;
  readonly endOn: string | null;
  readonly endReason: string | null;
  readonly active: boolean;
}

/** Increment 213 (C-1.3): removals and placements on the cases the viewer may read. */
export interface OutOfHomeHistory {
  readonly removals: readonly {
    id: string;
    caseId: string;
    caseNumber: string;
    episodeNo: number;
    status: string;
    manner: string;
    reasons: readonly string[];
    removedAt: string;
    exitAt: string | null;
    exitReason: string | null;
  }[];
  readonly placements: readonly {
    id: string;
    caseId: string;
    caseNumber: string;
    setting: string;
    providerName: string | null;
    status: string;
    startAt: string;
    endAt: string | null;
    endReason: string | null;
  }[];
}
