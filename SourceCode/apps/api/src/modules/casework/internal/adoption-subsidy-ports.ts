import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** Increment 282: the child's adoption as the adoption subsidy stop (finance) sees it. */
export interface AdoptionSubsidyFact {
  readonly adoptionId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  /** planning | matched | placed | finalised | withdrawn */
  readonly status: string;
  /** The adoptive family's provider record, else the child's current approved placement's provider. */
  readonly providerRefId: string | null;
}

/**
 * Increment 282 (ADP3-23…3-33): the adoption planning page's step order for the stop finance owns
 * (the adoption subsidy agreement), and where an agreement moved by break the link came from.
 */
export interface AdoptionSubsidyGate {
  /** The child's open (else latest) adoption on the case, or null. */
  adoption(tx: Tx, caseId: string, childPersonId: string): Promise<AdoptionSubsidyFact | null>;
  /**
   * Refuses (422 `STOP_LOCKED`) a write to the stop while the stops it requires are not done
   * ("Complete the adoption planning first."), or when the child has no adoption on the case.
   */
  openStop(tx: Tx, caseId: string, childPersonId: string, stop: string): Promise<AdoptionSubsidyFact>;
  /**
   * The birth record of a child whose link was broken: the foster care case and the birth person the
   * adoption case and the new person record came from (Q10: the rate cap reads the last foster care
   * placement there). Null when the person is not an adopted child's new record.
   */
  birthRecordOf(
    tx: Tx,
    adoptionCaseId: string,
    newPersonId: string,
  ): Promise<{ caseId: string; childPersonId: string } | null>;
}
export const ADOPTION_SUBSIDY_GATE = Symbol('ADOPTION_SUBSIDY_GATE');
