import { report, reportParticipant } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, gt, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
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
import { INTAKE_EVENTS } from '../intake.api.js';
import { RECORD_TYPE } from './report.service.js';

const MERGE_EVENTS = [PERSON_EVENTS.merged, PERSON_EVENTS.unmerged];

/**
 * Increment 164: the intake report entries of global search: the report number and the names of
 * the people on the report (so a child's name finds the report). The reporter's name and details
 * and the narrative are never indexed (a reporter's identity is confidential; narratives are an
 * open question). A deleted report has no entry; a restricted one carries the flag, the worker who
 * took it and the deciding supervisor, and the read rule still decides who sees it.
 */
@Injectable()
export class ReportSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'report' as const;
  readonly recordTypes = [RECORD_TYPE];
  readonly events = [...Object.values(INTAKE_EVENTS), ...MERGE_EVENTS];

  constructor(
    @Inject(SEARCH_INDEXER_REGISTRY) private readonly registry: SearchIndexerRegistry,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async affected(tx: Tx, change: SearchChange): Promise<string[]> {
    const own = changedRecord(change, this.recordTypes);
    if (own) return [own];
    if ((Object.values(INTAKE_EVENTS) as string[]).includes(change.name)) return [change.aggregateId];
    const people = personsOf(change, MERGE_EVENTS);
    if (!people.length) return [];
    const rows = await tx.db
      .selectDistinct({ id: reportParticipant.reportId })
      .from(reportParticipant)
      .where(and(inArray(reportParticipant.personId, people), isNull(reportParticipant.deletedAt)));
    return rows.map((r) => r.id);
  }

  async ids(tx: Tx, after: string | null, limit: number): Promise<string[]> {
    const rows = await tx.db
      .select({ id: report.id })
      .from(report)
      .where(and(isNull(report.deletedAt), after ? gt(report.id, after) : undefined))
      .orderBy(asc(report.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select()
      .from(report)
      .where(and(inArray(report.id, [...ids]), isNull(report.deletedAt)));
    if (!rows.length) return [];
    const participants = await tx.db
      .select({
        reportId: reportParticipant.reportId,
        personId: reportParticipant.personId,
        head: reportParticipant.headOfHousehold,
      })
      .from(reportParticipant)
      .where(
        and(
          inArray(
            reportParticipant.reportId,
            rows.map((r) => r.id),
          ),
          isNull(reportParticipant.deletedAt),
        ),
      );
    const people = await this.persons.searchNames(tx, [...new Set(participants.map((p) => p.personId))]);
    return rows.map((r): SearchDocument => {
      const on = participants.filter((p) => p.reportId === r.id);
      const names = on.map((p) => people.get(p.personId)).filter((n): n is string => Boolean(n));
      const head = on.find((p) => p.head);
      return {
        kind: 'report',
        id: r.id,
        title: r.reportNumber,
        summary: [
          `Intake ${r.status}`,
          `received ${r.receivedAt.toISOString().slice(0, 10)}`,
          head && people.get(head.personId) ? `head of household ${people.get(head.personId)}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        names,
        identifiers: [r.reportNumber],
        birthDates: [],
        text: [r.purpose, r.county].filter((v): v is string => Boolean(v)),
        status: r.status,
        link: webLink('report', r.id),
        acl: {
          orgUnitId: r.orgUnitId,
          assigneeIds: [r.screenerId, r.decidedBy].filter((v): v is string => Boolean(v)),
          restricted: r.restricted,
          sealed: false,
        },
      };
    });
  }
}
