import { courtOrder, hearing, legalAction, legalCustody, parentalRights } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CASEWORK_COURT_BINDING, type CaseworkCourtBinding } from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import type { CourtOrderFact, CourtReader, ParentalRightsFact } from '../court.api.js';

/** Read access to court records for other modules (IV-E judicial determinations; adoption). */
@Injectable()
export class DbCourtReader implements CourtReader, OnModuleInit {
  constructor(
    @Inject(CASEWORK_COURT_BINDING) private readonly casework: CaseworkCourtBinding,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.casework.bindCourt(this);
  }

  /** Increment 121: open legal custody on the case, for the service case closure checklist (227: not deleted). */
  openCustodyOnCase(tx: Tx, caseId: string) {
    return tx.db
      .select({ childPersonId: legalCustody.childPersonId, custodian: legalCustody.custodian })
      .from(legalCustody)
      .where(and(eq(legalCustody.caseId, caseId), isNull(legalCustody.toOn), isNull(legalCustody.deletedAt)));
  }

  async ordersForChild(tx: Tx, caseId: string, childPersonId: string): Promise<CourtOrderFact[]> {
    const orders = await tx.db
      .select({
        legalActionId: hearing.legalActionId,
        hearingAt: hearing.heldAt,
        judge: hearing.judge,
        orderedOn: courtOrder.orderedOn,
        type: courtOrder.type,
        hearingType: hearing.type,
        contraryToWelfare: courtOrder.contraryToWelfare,
        reasonableEffortsPrevent: courtOrder.reasonableEffortsPrevent,
        reasonableEffortsPermanency: courtOrder.reasonableEffortsPermanency,
        bestInterest: courtOrder.bestInterest,
        permanencyGoal: courtOrder.permanencyGoal,
      })
      .from(courtOrder)
      .innerJoin(hearing, eq(hearing.id, courtOrder.hearingId))
      .innerJoin(legalAction, eq(legalAction.id, hearing.legalActionId))
      .where(and(eq(courtOrder.caseId, caseId), eq(legalAction.childPersonId, childPersonId)))
      .orderBy(asc(courtOrder.orderedOn));
    // Increment 170 (IV-E judicial determination, FD 11 img33): hearing date, judge, next hearing.
    const actions = [...new Set(orders.map((o) => o.legalActionId))];
    const scheduled = actions.length
      ? await tx.db
          .select({ legalActionId: hearing.legalActionId, scheduledAt: hearing.scheduledAt })
          .from(hearing)
          .where(and(inArray(hearing.legalActionId, actions), eq(hearing.status, 'scheduled')))
          .orderBy(asc(hearing.scheduledAt))
      : [];
    return orders.map(({ legalActionId, hearingAt, judge, ...o }) => ({
      ...o,
      hearingOn: hearingAt ? hearingAt.toISOString().slice(0, 10) : null,
      judge,
      nextHearingOn:
        scheduled
          .find(
            (h) =>
              h.legalActionId === legalActionId && h.scheduledAt.toISOString().slice(0, 10) > o.orderedOn,
          )
          ?.scheduledAt.toISOString()
          .slice(0, 10) ?? null,
    }));
  }

  async petitionTypesForChild(tx: Tx, caseId: string, childPersonId: string): Promise<string[]> {
    const rows = await tx.db
      .select({ type: legalAction.type })
      .from(legalAction)
      .where(and(eq(legalAction.caseId, caseId), eq(legalAction.childPersonId, childPersonId)));
    return rows.map((r) => r.type);
  }

  async heldHearingsForChildren(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    const rows = await tx.db
      .select({ childPersonId: legalAction.childPersonId, type: hearing.type, heldAt: hearing.heldAt })
      .from(hearing)
      .innerJoin(legalAction, eq(legalAction.id, hearing.legalActionId))
      .where(and(inArray(legalAction.childPersonId, [...childPersonIds]), eq(hearing.status, 'held')))
      .orderBy(asc(hearing.heldAt));
    return rows
      .filter((r) => r.heldAt)
      .map((r) => ({
        childPersonId: r.childPersonId,
        type: r.type,
        heldOn: r.heldAt!.toISOString().slice(0, 10),
      }));
  }

  /** Increment 189: the petition types mapped to AFCARS 'tpr-petition' (TPR and Guardianship/TPR). */
  async tprPetitionsForChildren(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    const types = (await this.codes.values(tx, 'petition-type'))
      .filter((v) => v.federalMapping?.['afcars'] === 'tpr-petition')
      .map((v) => v.key);
    return tx.db
      .select({ childPersonId: legalAction.childPersonId, filedOn: legalAction.filedOn })
      .from(legalAction)
      .where(
        and(
          inArray(legalAction.childPersonId, [...childPersonIds]),
          inArray(legalAction.type, types.length ? types : ['tpr']),
        ),
      )
      .orderBy(asc(legalAction.filedOn));
  }

  async parentalRightsForChildren(tx: Tx, childPersonIds: readonly string[]) {
    if (childPersonIds.length === 0) return [];
    return (
      tx.db
        .select({
          childPersonId: parentalRights.childPersonId,
          parentPersonId: parentalRights.parentPersonId,
          status: parentalRights.status,
          effectiveOn: parentalRights.effectiveOn,
          appealed: parentalRights.appealed,
        })
        .from(parentalRights)
        // Increment 177: a denied TPR leaves the rights in place.
        .where(
          and(
            inArray(parentalRights.childPersonId, [...childPersonIds]),
            ne(parentalRights.status, 'denied'),
          ),
        )
    );
  }

  parentalRightsForChild(tx: Tx, childPersonId: string): Promise<ParentalRightsFact[]> {
    return tx.db
      .select({
        parentPersonId: parentalRights.parentPersonId,
        status: parentalRights.status,
        effectiveOn: parentalRights.effectiveOn,
        appealed: parentalRights.appealed,
      })
      .from(parentalRights)
      .where(and(eq(parentalRights.childPersonId, childPersonId), ne(parentalRights.status, 'denied')));
  }
}
