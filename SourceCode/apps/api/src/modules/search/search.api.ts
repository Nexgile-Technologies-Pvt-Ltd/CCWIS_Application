import { RECORD_CHANGED } from '../../infrastructure/record-changes.js';
import type { Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `search` module (engineering-standard §6.10; ADR-0008). Global and module
 * search share one query contract. Indexes are per tenant and entity type (OpenSearch, ADR-0008)
 * and are fed from the outbox by the search indexer; the database stays the source of truth.
 */
export const SEARCH_ENTITY_TYPES = ['person', 'report', 'case', 'provider', 'document'] as const;
export type SearchEntityType = (typeof SEARCH_ENTITY_TYPES)[number];

/**
 * Increment 164: the kinds of record the index holds. Each kind is owned by one module's indexer
 * and shown under one entity type; its subject type names the record's read rule (increment 140).
 */
export const SEARCH_KINDS = {
  person: { type: 'person', subjectType: 'person.person' },
  report: { type: 'report', subjectType: 'intake.report' },
  investigation: { type: 'case', subjectType: 'investigation.case' },
  'service-case': { type: 'case', subjectType: 'casework.service-case' },
  provider: { type: 'provider', subjectType: 'provider.provider' },
  vendor: { type: 'provider', subjectType: 'finance.vendor' },
  document: { type: 'document', subjectType: 'documents.document' },
} as const satisfies Record<string, { type: SearchEntityType; subjectType: string }>;
export type SearchKind = keyof typeof SEARCH_KINDS;

export interface SearchQuery {
  readonly q: string;
  readonly types: readonly SearchEntityType[];
  readonly page: number;
  readonly pageSize: number;
}

export interface SearchHit {
  readonly type: SearchEntityType;
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly score: number;
  readonly link: string;
}

export interface SearchResult {
  readonly hits: readonly SearchHit[];
  /** False when the index is unreachable; the UI says so instead of showing "no results". */
  readonly available: boolean;
  /** Increment 164: 1-based page of the hits the user may open, and whether another page follows. */
  readonly page: number;
  readonly pageSize: number;
  readonly hasMore: boolean;
}

export const indexName = (agencyId: string, type: SearchEntityType): string => `ccwis-${agencyId}-${type}`;

/**
 * Increment 164: who may see an entry, copied from the record so the query can pre-filter. The
 * record's own read rule (the subject access registry) stays the authoritative check on every hit.
 */
export interface SearchAcl {
  readonly orgUnitId: string | null;
  /** The assigned worker, supervisor and others the record names as responsible. */
  readonly assigneeIds: readonly string[];
  readonly restricted: boolean;
  /** Sealed after an adoption broke the link: left out unless the user holds the sealed read. */
  readonly sealed: boolean;
}

/** One entry of the index, built by the owning module from its own tables. */
export interface SearchDocument {
  readonly kind: SearchKind;
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Names a person types to find the record: the person's names and aliases, the participants. */
  readonly names: readonly string[];
  /** Record numbers and identifiers, matched exactly (stored as hashes, never as values). */
  readonly identifiers: readonly string[];
  /** Dates of birth (`YYYY-MM-DD`). */
  readonly birthDates: readonly string[];
  /** Other searchable text (index fields, types, places); never narratives or reporter details. */
  readonly text: readonly string[];
  readonly status: string | null;
  /** The web page the hit opens ('' when the record has no page). */
  readonly link: string;
  readonly acl: SearchAcl;
}

/** An event as the indexer receives it from the stream (outbox envelope). */
export interface SearchChange {
  readonly name: string;
  readonly aggregateId: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

/**
 * Increment 164: a module's indexer for one kind of record. Modules register theirs at start-up
 * (`SEARCH_INDEXER_REGISTRY`, onModuleInit) and read only their own tables (no cross-schema SQL).
 */
export interface SearchIndexer {
  readonly kind: SearchKind;
  /**
   * Audit entity types whose audited changes mean "this record changed": the unit of work turns
   * them into `audit.Record.Changed.v1` outbox events (infrastructure/record-changes.ts).
   */
  readonly recordTypes: readonly string[];
  /** Domain events this indexer also reacts to (for example a person merge). */
  readonly events: readonly string[];
  /** Ids of this kind's records to rebuild after the event (possibly none). */
  affected(tx: Tx, change: SearchChange): Promise<string[]>;
  /**
   * Entries for the ids. An id without an entry is removed from the index: deleted, merged,
   * expunged or otherwise no longer searchable.
   */
  build(tx: Tx, ids: readonly string[]): Promise<SearchDocument[]>;
  /** Ids of the live records after `after` in id order (keyset paging), for a full reindex. */
  ids(tx: Tx, after: string | null, limit: number): Promise<string[]>;
}
export interface SearchIndexerRegistry {
  register(indexer: SearchIndexer): void;
}
export const SEARCH_INDEXER_REGISTRY = Symbol('SEARCH_INDEXER_REGISTRY');

/** The aggregate id when the event is an audited change of one of the record types. */
export function changedRecord(change: SearchChange, recordTypes: readonly string[]): string | null {
  if (change.name !== RECORD_CHANGED) return null;
  const type = change.payload['recordType'];
  return typeof type === 'string' && recordTypes.includes(type) ? change.aggregateId : null;
}

/** The person ids an event is about: an audited person change, or a merge or unmerge. */
export function personsOf(change: SearchChange, mergeEvents: readonly string[]): string[] {
  const changed = changedRecord(change, [PERSON_RECORD_TYPE]);
  if (changed) return [changed];
  if (!mergeEvents.includes(change.name)) return [];
  return [change.payload['survivorId'], change.payload['mergedId'], change.aggregateId].filter(
    (v, i, all): v is string => typeof v === 'string' && all.indexOf(v) === i,
  );
}
/** The audit entity type of person records. */
export const PERSON_RECORD_TYPE = 'person';

/** "Given Middle Family" without empty parts. */
export const fullName = (...parts: readonly (string | null | undefined)[]): string =>
  parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(' ');

/**
 * Increment 157 (CJAMS SEARCH page): the web page a record opens. Providers have no page of their
 * own in the web application yet, so their link is empty; vendors open the vendor list.
 */
export function webLink(kind: SearchKind, id: string): string {
  switch (kind) {
    case 'person':
      return `/app/persons/${id}`;
    case 'report':
      return `/app/intake/reports/${id}`;
    case 'investigation':
      return `/app/investigation/cases/${id}`;
    case 'service-case':
      return `/app/casework/cases/${id}`;
    case 'vendor':
      return '/app/finance/vendors';
    default:
      return '';
  }
}

/** Increment 164: a document hit opens its record's page (documents have no page of their own). */
export function documentLink(subjectType: string, subjectId: string): string {
  const kind = (Object.keys(SEARCH_KINDS) as SearchKind[]).find(
    (k) => k !== 'document' && SEARCH_KINDS[k].subjectType === subjectType,
  );
  return kind ? webLink(kind, subjectId) : '';
}

export { RECORD_CHANGED };
