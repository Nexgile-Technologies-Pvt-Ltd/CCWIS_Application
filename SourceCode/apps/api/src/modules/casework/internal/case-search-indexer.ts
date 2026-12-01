import { caseMember, serviceCase } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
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
import { CASEWORK_EVENTS, SERVICE_CASE_RECORD } from '../casework.api.js';

const MERGE_EVENTS = [PERSON_EVENTS.merged, PERSON_EVENTS.unmerged];
const REPORT_RECORD = 'intake.report';

/**
 * Increment 164: the service case entries of global search: the case number and the names of the
 * case members. A sealed case (an adoption broke the link, increment 29) is marked sealed, and a
 * member whose birth identity is sealed is not named. A deleted case has no entry; the restricted
 * flag comes from the report. The case read rule still decides who sees a hit.
 */
@Injectable()
export class CaseSearchIndexer implements SearchIndexer, OnModuleInit {
  readonly kind = 'service-case' as const;
  readonly recordTypes = [SERVICE_CASE_RECORD];
  readonly events = [...Object.values(CASEWORK_EVENTS), ...MERGE_EVENTS];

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
    if ((Object.values(CASEWORK_EVENTS) as string[]).includes(change.name)) {
      const id = change.payload['caseId'];
      return [typeof id === 'string' ? id : change.aggregateId];
    }
    const reportId = changedRecord(change, [REPORT_RECORD]);
    if (reportId) {
      const rows = await tx.db
        .select({ id: serviceCase.id })
        .from(serviceCase)
        .where(eq(serviceCase.reportId, reportId));
      return rows.map((r) => r.id);
    }
    const people = personsOf(change, MERGE_EVENTS);
    if (!people.length) return [];
    const rows = await tx.db
      .selectDistinct({ id: caseMember.caseId })
      .from(caseMember)
      .where(and(inArray(caseMember.personId, people), isNull(caseMember.deletedAt)));
    return rows.map((r) => r.id);
  }

  async ids(tx: Tx, after: string | null, limit: number): Promise<string[]> {
    const rows = await tx.db
      .select({ id: serviceCase.id })
      .from(serviceCase)
      .where(and(isNull(serviceCase.deletedAt), after ? gt(serviceCase.id, after) : undefined))
      .orderBy(asc(serviceCase.id))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  async build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]> {
    if (!ids.length) return [];
    const rows = await tx.db
      .select()
      .from(serviceCase)
      .where(and(inArray(serviceCase.id, [...ids]), isNull(serviceCase.deletedAt)));
    if (!rows.length) return [];
    const members = await tx.db
      .select({ caseId: caseMember.caseId, personId: caseMember.personId })
      .from(caseMember)
      .where(
        and(
          inArray(
            caseMember.caseId,
            rows.map((r) => r.id),
          ),
          isNull(caseMember.deletedAt),
          isNull(caseMember.sealedAt),
        ),
      );
    const names = await this.persons.searchNames(tx, [...new Set(members.map((m) => m.personId))]);
    const restricted = await this.intake.restricted(
      tx,
      rows.map((r) => r.reportId).filter((v): v is string => Boolean(v)),
    );
    return rows.map((r): SearchDocument => {
      const people = members
        .filter((m) => m.caseId === r.id)
        .map((m) => names.get(m.personId))
        .filter((n): n is string => Boolean(n));
      return {
        kind: 'service-case',
        id: r.id,
        title: r.caseNumber,
        summary: [`Service case ${r.status}`, r.programArea, people.slice(0, 3).join(', ')]
          .filter(Boolean)
          .join(' · '),
        names: people,
        identifiers: [r.caseNumber],
        birthDates: [],
        text: [r.caseType, r.programArea, r.county].filter((v): v is string => Boolean(v)),
        status: r.status,
        link: webLink('service-case', r.id),
        acl: {
          orgUnitId: r.orgUnitId,
          assigneeIds: [r.familyWorkerId, r.supervisorId].filter((v): v is string => Boolean(v)),
          restricted: r.reportId ? restricted.has(r.reportId) : false,
          sealed: r.sealedAt !== null,
        },
      };
    });
  }
}
