import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonGroupKey } from './person-groups.js';

export type { PersonGroupKey } from './person-groups.js';

/** Increment 213 (C-1.2, C-1.3): a person on a case, as the case module knows them. */
export interface CardMember {
  readonly personId: string;
  readonly roles: readonly string[];
  /** person-role: in-household or other; null when not recorded. */
  readonly personRole: string | null;
}

/** What the person module adds to a case's person card (increment 213, C-1.3). */
export interface PersonCardFacts {
  readonly personId: string;
  /**
   * The person ID (`person.person_number`, e.g. P-26-00005): the one identifier on screen (owner
   * decision Q8, 2026-11-04: no separate client ID). Null for a sealed birth identity the viewer
   * may not see.
   */
  readonly personNumber: string | null;
  /**
   * Increment 214 (owner Q8 confirmed): the sequence number shown on screen as "Person ID"
   * (`person.person_number_seq`); `personNumber` stays for extracts and history. Null when hidden.
   */
  readonly personNumberSeq: number | null;
  /** Increment 214 (Q10): the photo document, only for viewers with the `person-photo` category. */
  readonly photoDocumentId: string | null;
  readonly birthDate: string | null;
  readonly birthDateEstimated: boolean;
  /** Code value (sex), shown as Gender. */
  readonly sex: string | null;
  /** Current phone numbers (contact methods other than e-mail), preferred first. */
  readonly phones: readonly { type: string | null; value: string; preferred: boolean }[];
  /** The current address on one line; null when none, or confidential and the viewer may not see it. */
  readonly address: string | null;
  readonly addressConfidential: boolean;
  /** Open program assignments on this record (code values program-area, sub-program-area). */
  readonly programs: readonly { programArea: string; subProgramArea: string | null; startOn: string }[];
  /** Program assignments the person has ever had, on any record. */
  readonly programHistoryCount: number;
  readonly group: PersonGroupKey;
}

export interface PersonCards {
  /** The card facts and the group of each member of the record, in the members' order. */
  cards(
    tx: Tx,
    input: { recordType: string; recordId: string; members: readonly CardMember[] },
    caps: readonly string[],
  ): Promise<PersonCardFacts[]>;
}
export const PERSON_CARDS = Symbol('PERSON_CARDS');

/** Increment 213 (C-1.2): what happened to a quick person card, on the record where it happened. */
export const QUICK_PERSON_ACTIVITIES = [
  'added',
  'resolved',
  'removed-at-intake',
  'carried',
  'completed',
  'removal-requested',
  'removed',
  'removal-rejected',
] as const;
export type QuickPersonActivity = (typeof QUICK_PERSON_ACTIVITIES)[number];

export interface RecordRef {
  readonly recordType: string;
  readonly recordId: string;
}

export interface QuickPersonLogEntry extends RecordRef {
  readonly cardId: string | null;
  readonly givenName: string;
  readonly familyName: string;
  readonly personId: string | null;
  readonly activity: QuickPersonActivity;
}

export interface QuickPersonLogRow extends QuickPersonLogEntry {
  readonly id: string;
  /** When it happened (ISO date-time) and who did it. */
  readonly at: string;
  readonly userId: string;
  readonly userName: string;
}

export interface QuickPersonLog {
  /** Adds an entry as the acting user, now (in the caller's unit of work). */
  record(tx: Tx, entry: QuickPersonLogEntry): Promise<void>;
  /** The entries of the records, newest first. The caller has checked the viewer may read them. */
  list(tx: Tx, records: readonly RecordRef[]): Promise<QuickPersonLogRow[]>;
}
export const QUICK_PERSON_LOG = Symbol('QUICK_PERSON_LOG');
