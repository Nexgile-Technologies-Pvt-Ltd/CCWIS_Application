import { allegationFinding, investigation, investigationParticipant } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull, isNull } from 'drizzle-orm';
import { appealsOf, maltreatorOf, visibleRoles } from './allegation-appeal-view.js';
import { type InvestigationRow, participants } from './investigation.store.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, PERSON_EVENTS, type PersonDirectory } from '../../person/person.api.js';
import {
  changedRecord,
  personsOf,
  SEARCH_INDEXER_REGISTRY,
  type SearchChange,
  type SearchDocument,
  type SearchIndexer,
  type SearchIndexerRegistry,
  webLink,
} from '../../search/search.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD } from '../investigation.api.js';

const MERGE_EVENTS = [PERSON_EVENTS.merged, PERSON_EVENTS.unmerged];
/** The report's audit type: a report marked restricted makes its investigations restricted. */
const REPORT_RECORD = 'intake.report';

/**
 * Increment 164: the CPS case (investigation) entries of global search: the case number and the
 * names of the people on the case. A deleted case has no entry; an expunged one is marked by its status (increment 172). The restricted flag
 * comes from the report (increment 134); the read rule (assignment, data scope, restricted) still
 * decides who sees a hit.
 */
@Injectable()
export class InvestigationSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'investigation' as const;
  readonly recordTypes = [INVESTIGATION_RECORD, 'investigation.case'];
  readonly events = [...Object.values(INVESTIGATION_EVENTS), ...MERGE_EVENTS];

  constructor(
    @Inject(SEARCH_INDEXER_REGISTRY) private readonly registry: SearchIndexerRegistry,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async affected(tx: Tx, change: SearchChange): Promise<string[]> {
    const own = changedRecord(change, this.recordTypes);
    if (own) return [own];
    if ((Object.values(INVESTIGATION_EVENTS) as string[]).includes(change.name)) {
      const id = change.payload['investigationId'];
      return [typeof id === 'string' ? id : change.aggregateId];
    }
    const reportId = changedRecord(change, [REPORT_RECORD]);
    if (reportId) {
      const rows = await tx.db
        .select({ id: investigation.id })
        .from(investigation)
        .where(eq(investigation.reportId, reportId));
      return rows.map((r) => r.id);
    }
    const people = personsOf(change, MERGE_EVENTS);
    if (!people.length) return [];
    const rows = await tx.db
      .selectDistinct({ id: investigationParticipant.investigationId })
      .from(investigationParticipant)
      .where(
        and(inArray(investigationParticipant.personId, people), isNull(investigationParticipant.deletedAt)),
      );
    return rows.map((r) => r.id);
  }

  async ids(tx: Tx, after: string | null, limit: number): Promise<string[]> {
    const rows = await tx.db
      .select({ id: investigation.id })
      .from(investigation)
      .where(and(...live(), after ? gt(investigation.id, after) : undefined))
      .orderBy(asc(investigation.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select()
      .from(investigation)
      .where(and(inArray(investigation.id, [...ids]), ...live()));
    if (!rows.length) return [];
    const caseIds = rows.map((r) => r.id);
    const participants = await tx.db
      .select({
        caseId: investigationParticipant.investigationId,
        personId: investigationParticipant.personId,
        roles: investigationParticipant.roles,
      })
      .from(investigationParticipant)
      .where(
        and(
          inArray(investigationParticipant.investigationId, caseIds),
          isNull(investigationParticipant.deletedAt),
        ),
      );
    const names = await this.persons.searchNames(tx, [...new Set(participants.map((p) => p.personId))]);
    const restricted = await this.intake.restricted(
      tx,
      rows.map((r) => r.reportId),
    );
    const gone = await this.expungedMaltreators(tx, rows);
    return rows.map((r): SearchDocument => {
      const people = participants
        .filter((p) => p.caseId === r.id && !gone.has(`${r.id}:${p.personId}`))
        .map((p) => names.get(p.personId))
        .filter((n): n is string => Boolean(n));
      return {
        kind: 'investigation',
        id: r.id,
        title: r.caseNumber,
        summary: [`CPS case ${r.status}`, r.pathway, people.slice(0, 3).join(', ')]
          .filter(Boolean)
          .join(' · '),
        names: people,
        identifiers: [r.caseNumber],
        birthDates: [],
        text: [r.pathway, r.disposition].filter((v): v is string => Boolean(v)),
        status: r.status,
        link: webLink('investigation', r.id),
        acl: {
          orgUnitId: r.orgUnitId,
          assigneeIds: [r.workerId, r.supervisorId, r.appealWorkerId].filter((v): v is string => Boolean(v)),
          restricted: restricted.has(r.reportId),
          sealed: false,
        },
      };
    });
  }

  /**
   * Increment 172 (CJAMS TC002): on a live case, a maltreator whose allegations are all expunged is
   * no longer findable through it (`caseId:personId` pairs to leave out of the names).
   */
  private async expungedMaltreators(tx: Tx, rows: readonly InvestigationRow[]): Promise<Set<string>> {
    const out = new Set<string>();
    const live = rows.filter((r) => r.status !== 'expunged');
    if (!live.length) return out;
    const expunged = await tx.db
      .select({ caseId: allegationFinding.investigationId, allegationId: allegationFinding.allegationId })
      .from(allegationFinding)
      .where(
        and(
          inArray(
            allegationFinding.investigationId,
            live.map((r) => r.id),
          ),
          isNotNull(allegationFinding.expungedAt),
        ),
      );
    for (const r of live) {
      const hidden = new Set(expunged.filter((e) => e.caseId === r.id).map((e) => e.allegationId));
      if (!hidden.size) continue;
      const facts = await this.intake.facts(tx, r.reportId);
      const maltreators = maltreatorOf(facts, await appealsOf(tx, r.id));
      for (const p of await participants(tx, r.id))
        if (p.roles.length && !visibleRoles(p.personId, p.roles, maltreators, hidden).length)
          out.add(`${r.id}:${p.personId}`);
    }
    return out;
  }
}

/**
 * Not deleted. Increment 172: an expunged case keeps its entry with status `expunged`; the query
 * leaves it out unless a holder of the expunged read asks for it ("Show Expunged Cases").
 */
const live = () => [isNull(investigation.deletedAt)];
