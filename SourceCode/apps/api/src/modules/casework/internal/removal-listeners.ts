import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type {
  AcaStatusFact,
  AcaStatusSource,
  AdoptionLinkListener,
  GapStepSource,
  GapStepSourceStatus,
  LinkBrokenFacts,
  PlacementDateSource,
  RemovalFacts,
  RemovalListener,
  RemovalListenerBinding,
  SubsidyAgreementFact,
} from '../casework.api.js';

/** Modules that react to an approved removal register here (dependency inversion, increment 13). */
@Injectable()
export class RemovalListeners implements RemovalListenerBinding {
  private readonly listeners: RemovalListener[] = [];
  private readonly linkListeners: AdoptionLinkListener[] = [];
  private readonly dateSources: PlacementDateSource[] = [];
  private readonly stepSources: GapStepSource[] = [];
  private readonly acaSources: AcaStatusSource[] = [];

  /** Increment 275: a guardianship planning step owned by another module (the subsidy rate). */
  addGapStepSource(source: GapStepSource): void {
    this.stepSources.push(source);
  }

  /** Increment 275: the status of each registered step for this guardianship. */
  async gapStepStatuses(
    tx: Tx,
    guardianship: { readonly caseId: string; readonly childPersonId: string },
  ): Promise<Map<string, GapStepSourceStatus>> {
    const out = new Map<string, GapStepSourceStatus>();
    for (const s of this.stepSources)
      for (const step of s.steps) out.set(step, await s.gapStepStatus(tx, guardianship, step));
    return out;
  }

  /** Increment 281: eligibility registers the applicable child assessment status. */
  addAcaStatusSource(source: AcaStatusSource): void {
    this.acaSources.push(source);
  }

  /** Increment 281 (ADP2-30, ADP3-12): the child's adoption applicable child assessment, if any. */
  async acaStatus(tx: Tx, caseId: string, childPersonId: string): Promise<AcaStatusFact | null> {
    for (const s of this.acaSources) {
      const hit = await s.acaStatus(tx, caseId, childPersonId);
      if (hit) return hit;
    }
    return null;
  }

  addPlacementDateSource(source: PlacementDateSource): void {
    this.dateSources.push(source);
  }

  /** The latest agreement start and signing date over the registered sources (increments 176, 189). */
  async placementDates(tx: Tx, childPersonId: string) {
    let agreementStartOn: string | null = null;
    let agreementSignedOn: string | null = null;
    for (const s of this.dateSources) {
      const d = await s.placementDates(tx, childPersonId);
      if (d.agreementSignedOn && (!agreementSignedOn || d.agreementSignedOn > agreementSignedOn))
        agreementSignedOn = d.agreementSignedOn;
      if (d.agreementStartOn && (!agreementStartOn || d.agreementStartOn > agreementStartOn))
        agreementStartOn = d.agreementStartOn;
    }
    return { agreementStartOn, agreementSignedOn };
  }

  /** Increment 272 (GAP4-4; Q11): the first agreement in effect a placement start would overlap. */
  async placementOverlap(tx: Tx, childPersonId: string, startOn: string) {
    for (const s of this.dateSources) {
      const hit = (await s.placementOverlap?.(tx, childPersonId, startOn)) ?? null;
      if (hit) return hit;
    }
    return null;
  }

  /** Increment 272 (IVE-AA-16): the children's subsidy agreements over the registered sources. */
  async subsidyAgreements(tx: Tx, childPersonIds: readonly string[]): Promise<SubsidyAgreementFact[]> {
    if (childPersonIds.length === 0) return [];
    const out: SubsidyAgreementFact[] = [];
    for (const s of this.dateSources) out.push(...((await s.subsidyAgreements?.(tx, childPersonIds)) ?? []));
    return out;
  }

  addAdoptionLinkListener(listener: AdoptionLinkListener): void {
    this.linkListeners.push(listener);
  }

  async linkBroken(tx: Tx, facts: LinkBrokenFacts): Promise<void> {
    for (const l of this.linkListeners) await l.linkBroken(tx, facts);
  }

  addRemovalListener(listener: RemovalListener): void {
    this.listeners.push(listener);
  }

  async removalApproved(tx: Tx, facts: RemovalFacts): Promise<void> {
    for (const l of this.listeners) await l.removalApproved(tx, facts);
  }

  /** Increment 188 (IVE-FC-1): a placement of the removal was approved. */
  async placementApproved(tx: Tx, facts: RemovalFacts): Promise<void> {
    for (const l of this.listeners) await l.placementApproved?.(tx, facts);
  }

  async removalEnded(tx: Tx, facts: RemovalFacts): Promise<void> {
    for (const l of this.listeners) await l.removalEnded?.(tx, facts);
  }
}
