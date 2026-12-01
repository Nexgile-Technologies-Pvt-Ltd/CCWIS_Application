import { courtOrder, hearing, legalAction, legalCustody, parentalRights } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_PREFILL,
  type PersonDirectory,
  type PersonPrefillReader,
} from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { assertCanRead, assertCanRecord } from './court.access.js';
import { custodyElsewhere, custodyHolders, overlapsOf, tprPrefill } from './court-tpr-custody.js';
import { custodianPrefill } from './court-custody-prefill.js';
import { lockedByTpr } from './court-tpr-lock.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { courtCasesOf, courtCaseView } from './court-filing.service.js';
import { hearingAlerts, petitionHelp } from './court-guidance.js';

type OrderRow = typeof courtOrder.$inferSelect;
type HearingRow = typeof hearing.$inferSelect;

const iso = (d: Date | null) => d?.toISOString() ?? null;

const orderView = (o: OrderRow) => ({
  id: o.id,
  orderedOn: o.orderedOn,
  type: o.type,
  contraryToWelfare: o.contraryToWelfare,
  reasonableEffortsPrevent: o.reasonableEffortsPrevent,
  reasonableEffortsPermanency: o.reasonableEffortsPermanency,
  bestInterest: o.bestInterest,
  permanencyGoal: o.permanencyGoal,
  qrtpDecision: o.qrtpDecision,
  noEffortsAcknowledged: o.noEffortsAcknowledged,
  note: o.note,
  // Increment 177 (CJAMS Court Order).
  outcomes: o.outcomes,
  removalId: o.removalId,
  details: o.details,
});

const hearingView = (h: HearingRow, orders: readonly OrderRow[], tprAt: readonly Date[] = []) => {
  const o = orders.find((x) => x.hearingId === h.id);
  return {
    // Increment 287: a hearing scheduled after the TPR hearing stays open (court-tpr-lock.ts).
    locked: lockedByTpr(tprAt, h.scheduledAt),
    id: h.id,
    type: h.type,
    status: h.status,
    scheduledAt: h.scheduledAt.toISOString(),
    heldAt: iso(h.heldAt),
    judge: h.judge,
    continuanceReason: h.continuanceReason,
    note: h.note,
    order: o ? orderView(o) : null,
    details: h.details,
    // Increment 241 (OOH-12): the court case number it is heard under; the version to update it.
    courtCaseId: h.courtCaseId,
    version: h.version,
  };
};

/** The court record of a service case: petitions with hearings and orders, custody, parental rights. */
@Injectable()
export class CourtViews {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_PREFILL) private readonly prefill: PersonPrefillReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  /**
   * Increment 267 (ADP1-24): after a court order with TPR Granted (or Denied) is saved, the TPR
   * detail opens for each parent on the petition with the decision, contested (hearing type),
   * petition date and decision date (order date) filled in. For who records court information.
   */
  tprPrefill(actor: ActorContext, orderId: string, caps: readonly string[]) {
    return this.uow.run(actor, (tx) =>
      tprPrefill(tx, this.defs, orderId, async (caseId) => {
        const ctx = await this.cases.context(tx, caseId);
        assertCanRecord(ctx, actor.userId, caps);
        return ctx.members.filter((m) => m.roles.includes('parent')).map((m) => m.personId);
      }),
    );
  }

  /** Increment 241 (OOH-12): the court case numbers of the case, for who may read its court record. */
  courtCases(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanRead(
        ctx,
        actor,
        caps,
        await this.cases.hasReadGrant(tx, caseId, caps),
        await this.cases.isInvestigationReader(tx, caseId, actor.userId),
      );
      const rows = await courtCasesOf(tx, caseId);
      const people = await this.persons.summaries(
        tx,
        rows.map((r) => r.clientPersonId),
      );
      const name = (id: string) => {
        const p = people.find((x) => x.id === id);
        return p ? `${p.givenName} ${p.familyName}` : 'Unknown person';
      };
      return rows.map((r) => courtCaseView(r, name));
    });
  }

  view(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      // Increment 152: the worker of a still-open investigation of the report reads it (CPS case Court tab).
      assertCanRead(
        ctx,
        actor,
        caps,
        await this.cases.hasReadGrant(tx, caseId, caps),
        await this.cases.isInvestigationReader(tx, caseId, actor.userId),
      );
      const actions = await tx.db
        .select()
        .from(legalAction)
        .where(eq(legalAction.caseId, caseId))
        .orderBy(desc(legalAction.filedOn));
      const hearings = await tx.db
        .select()
        .from(hearing)
        .where(eq(hearing.caseId, caseId))
        .orderBy(asc(hearing.scheduledAt));
      const orders = await tx.db.select().from(courtOrder).where(eq(courtOrder.caseId, caseId));
      const custody = await tx.db
        .select()
        .from(legalCustody)
        // Increment 227: a deleted record is not shown (its reason stays in the audit).
        .where(and(eq(legalCustody.caseId, caseId), isNull(legalCustody.deletedAt)))
        .orderBy(desc(legalCustody.fromOn));
      const rights = await tx.db.select().from(parentalRights).where(eq(parentalRights.caseId, caseId));
      const courtCases = await courtCasesOf(tx, caseId);
      const people = await this.persons.summaries(
        tx,
        ctx.members.map((m) => m.personId),
      );
      const name = (id: string) => {
        const p = people.find((x) => x.id === id);
        return p ? `${p.givenName} ${p.familyName}` : 'Unknown person';
      };
      // Increment 267 (D12): overlapping live custody of a child, here and on the agency's other cases.
      const overlaps = overlapsOf(custody);
      const childIds = ctx.members.filter((m) => m.roles.includes('child')).map((m) => m.personId);
      const elsewhere = await custodyElsewhere(tx, caseId, custody, childIds);
      const withRole = (role: string) =>
        ctx.members
          .filter((m) => m.roles.includes(role))
          .map((m) => ({ id: m.personId, name: name(m.personId) }));
      return {
        caseId,
        canRecord:
          caps.includes('court.record.use') &&
          ctx.status === 'open' &&
          !ctx.sealed &&
          [ctx.familyWorkerId, ctx.supervisorId].includes(actor.userId),
        children: withRole('child'),
        // Increment 189 (ADP-9): Other Client's named on Petition: anyone on the case.
        members: ctx.members.map((m) => ({ id: m.personId, name: name(m.personId) })),
        parents: withRole('parent'),
        petitions: actions.map((a) => {
          const own = hearings.filter((h) => h.legalActionId === a.id);
          const tprAt = (hs: typeof own) =>
            hs
              .filter((h) => orders.some((o) => o.hearingId === h.id && o.type === 'tpr-granted'))
              .map((h) => h.scheduledAt);
          return {
            id: a.id,
            childPersonId: a.childPersonId,
            childName: name(a.childPersonId),
            type: a.type,
            filedOn: a.filedOn,
            court: a.court,
            docketNumber: a.docketNumber,
            status: a.status,
            note: a.note,
            // Increment 189 (ADP-9): the other clients and the CJAMS petition details.
            otherClients: a.otherClientPersonIds.map((id) => ({ id, name: name(id) })),
            details: a.details,
            // Increment 241 (OOH-11): the version to change the Court Petition ID.
            version: a.version,
            locked: tprAt(own).length > 0,
            hearings: own.map((h) => hearingView(h, orders, tprAt(own))),
          };
        }),
        custody: custody.map((c) => ({
          id: c.id,
          // Increment 227 (OOH-D-12): the grid's Case ID, the custodian on the case, the version to edit.
          caseNumber: ctx.caseNumber,
          childPersonId: c.childPersonId,
          childName: name(c.childPersonId),
          custodian: c.custodian,
          custodianName: c.custodianName,
          fromOn: c.fromOn,
          toOn: c.toOn,
          custodianPersonId: c.custodianPersonId,
          custodianPersonName: c.custodianPersonId ? name(c.custodianPersonId) : null,
          details: c.details,
          version: c.version,
          // Increment 267 (D12): the other live custody records of the child this one overlaps.
          overlaps: overlaps[c.id] ?? [],
        })),
        // Increment 267 (D12): who holds each custody value (`court.custodian-holder`), and the
        // children's custody on other cases that overlaps this case's.
        custodyHolders: await custodyHolders(tx, this.defs, this.codes),
        custodyElsewhere: elsewhere.map((e) => ({ ...e, childName: name(e.childPersonId) })),
        // Increment 241 (OOH-11, OOH-12): court case numbers, the Hearing Details banners and the
        // Petition Details help text (decision tables court.hearing-alerts, court.petition-help).
        courtCases: courtCases.map((r) => courtCaseView(r, name)),
        hearingAlerts: await hearingAlerts(
          tx,
          { defs: this.defs, calendar: this.calendar },
          hearings,
          actions,
        ),
        petitionHelp: await petitionHelp(tx, this.defs),
        // Increment 227 (OOH-D-12): what the custody form pre-fills from the chosen person.
        custodianPrefill: await custodianPrefill(
          tx,
          { persons: this.persons, prefill: this.prefill, defs: this.defs },
          people,
          ctx.members.filter((m) => m.roles.includes('child')).map((m) => m.personId),
          caps,
        ),
        // Increment 177: the removal episodes for the court order's Removal Episode.
        removals: ((await this.cases.removalsOfCase?.(tx, caseId)) ?? []).map((r) => ({
          id: r.id,
          childPersonId: r.childPersonId,
          label: `${name(r.childPersonId)} · removal ${r.episodeNo} · ${r.removedAt.toISOString().slice(0, 10)}`,
        })),
        parentalRights: rights.map((r) => ({
          id: r.id,
          // Increment 189 (ADP-12): the child card's TPR status and parent dates.
          childPersonId: r.childPersonId,
          parentPersonId: r.parentPersonId,
          childName: name(r.childPersonId),
          parentName: name(r.parentPersonId),
          status: r.status,
          effectiveOn: r.effectiveOn,
          appealed: r.appealed,
          version: r.version,
          decision: r.decision,
          details: r.details,
        })),
      };
    });
  }
}
