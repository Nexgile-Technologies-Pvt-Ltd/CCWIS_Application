import { courtOrder, hearing, legalAction, legalCustody } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  dayIn,
  OOH_FACT_SOURCES,
  type OohFact,
  type OohFactRegistry,
  type OohFactScope,
  type OohFactSource,
  providesAny,
} from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';

/** The court's read permission: without it the court items show "no access". */
export const COURT_RECORD_READ = 'court.record.read';

/**
 * Increment 233 (OOH-2, OOH-3, OOH-4): the court facts of the out-of-home checklists, registered
 * with casework's `OOH_FACT_SOURCES` (court depends on casework, so it brings its own source):
 * petitions (`court.petition`), held hearings (`court.hearing-held.<type>`), scheduled hearings
 * (`court.hearing-scheduled.<type>`, for the next hearing), orders (`court.order`) and legal
 * custody periods (`court.custody`), each on the out-of-home timeline.
 */
@Injectable()
export class CourtOohFacts implements OohFactSource, OnModuleInit {
  readonly key = 'court';
  readonly readPermission = COURT_RECORD_READ;
  readonly provides = providesAny([
    'court.petition',
    'court.hearing-held',
    'court.hearing-scheduled',
    'court.order',
    'court.custody',
  ]);

  constructor(
    @Inject(OOH_FACT_SOURCES) private readonly registry: OohFactRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const children = [...scope.childPersonIds];
    const labels = new Map<string, string>();
    const label = async (table: string, key: string) => {
      const k = `${table}:${key}`;
      if (!labels.has(k)) labels.set(k, (await this.codes.labelOf(tx, table, key)) ?? key);
      return labels.get(k)!;
    };
    const day = (at: Date | null) => (at ? dayIn(at, scope.timeZone) : null);
    const out: OohFact[] = [];

    const actions = await tx.db
      .select()
      .from(legalAction)
      .where(and(eq(legalAction.caseId, scope.caseId), inArray(legalAction.childPersonId, children)));
    for (const a of actions)
      out.push({
        fact: 'court.petition',
        childPersonId: a.childPersonId,
        on: a.filedOn,
        label: await label('petition-type', a.type),
        detail: a.docketNumber,
        recordId: a.id,
        timeline: 'petition',
        status: a.status,
      });

    const childOf = new Map(actions.map((a) => [a.id, a.childPersonId]));
    const hearings = actions.length
      ? await tx.db
          .select()
          .from(hearing)
          .where(inArray(hearing.legalActionId, [...childOf.keys()]))
      : [];
    for (const h of hearings) {
      const childPersonId = childOf.get(h.legalActionId) ?? null;
      const name = await label('hearing-type', h.type);
      if (h.status === 'held' && h.heldAt)
        out.push({
          fact: `court.hearing-held.${h.type}`,
          childPersonId,
          on: day(h.heldAt),
          label: name,
          recordId: h.id,
          timeline: 'hearing',
          status: 'held',
        });
      else if (h.status === 'scheduled')
        out.push({
          fact: `court.hearing-scheduled.${h.type}`,
          childPersonId,
          on: day(h.scheduledAt),
          label: name,
          recordId: h.id,
          timeline: 'hearing',
          status: 'scheduled',
        });
    }

    const hearingChild = new Map(hearings.map((h) => [h.id, childOf.get(h.legalActionId) ?? null]));
    const orders = hearings.length
      ? await tx.db
          .select()
          .from(courtOrder)
          .where(inArray(courtOrder.hearingId, [...hearingChild.keys()]))
      : [];
    for (const o of orders)
      out.push({
        fact: 'court.order',
        childPersonId: hearingChild.get(o.hearingId) ?? null,
        on: o.orderedOn,
        label: await label('order-type', o.type),
        recordId: o.id,
        timeline: 'order',
      });

    const custody = await tx.db
      .select()
      .from(legalCustody)
      .where(and(eq(legalCustody.caseId, scope.caseId), inArray(legalCustody.childPersonId, children)));
    for (const c of custody)
      out.push({
        fact: 'court.custody',
        childPersonId: c.childPersonId,
        on: c.fromOn,
        until: c.toOn,
        label: await label('custodian-type', c.custodian),
        detail: c.custodianName,
        recordId: c.id,
        timeline: 'custody',
      });
    return out;
  }
}
