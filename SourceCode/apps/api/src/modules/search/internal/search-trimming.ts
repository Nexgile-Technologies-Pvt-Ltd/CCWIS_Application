import { DOCUMENT_SUBJECTS } from '../../documents/documents.api.js';
import type { SearchHit, SearchKind } from '../search.api.js';

export { documentLink, webLink } from '../search.api.js';

/**
 * Increment 140: security trimming of global search. The indexes are per tenant, so a hit is never
 * another agency's; within the agency each hit is checked against the record's own read rule
 * before it is returned (the subject access registry owned by the documents module), and hits the
 * user cannot read are dropped. These functions are pure; the controller evaluates the checks.
 *
 * Increment 164: the indexer stores each entry's kind and ACL fields; the query pre-filters sealed
 * entries for users without the sealed read, and this post-filter stays the authoritative check.
 */

/** A hit as read from the index, with the kind of record it is. */
export interface IndexedHit extends SearchHit {
  readonly kind: SearchKind;
}

/** What must be true for the user to see a hit. */
export type HitCheck =
  | { readonly kind: 'subject'; readonly subjectType: string; readonly subjectId: string }
  | { readonly kind: 'document'; readonly documentId: string }
  | { readonly kind: 'permission'; readonly key: string };

/** Providers are agency records, not case data: the provider read permission is enough. */
export const PROVIDER_READ = 'provider.provider.read';
/** Increment 164: vendors (finance) need the vendor read permission. */
export const VENDOR_READ = 'finance.vendor.read';

/** The check a hit needs, or null when nothing can make it visible (it is dropped). */
export function checkFor(hit: Pick<IndexedHit, 'kind' | 'id'>): HitCheck | null {
  switch (hit.kind) {
    case 'person':
      return { kind: 'subject', subjectType: DOCUMENT_SUBJECTS.person, subjectId: hit.id };
    case 'report':
      return { kind: 'subject', subjectType: DOCUMENT_SUBJECTS.report, subjectId: hit.id };
    case 'investigation':
      return { kind: 'subject', subjectType: DOCUMENT_SUBJECTS.investigation, subjectId: hit.id };
    case 'service-case':
      return { kind: 'subject', subjectType: DOCUMENT_SUBJECTS.serviceCase, subjectId: hit.id };
    case 'document':
      return { kind: 'document', documentId: hit.id };
    case 'provider':
      return { kind: 'permission', key: PROVIDER_READ };
    case 'vendor':
      return { kind: 'permission', key: VENDOR_READ };
    default:
      return null;
  }
}

export function checkKey(check: HitCheck): string {
  if (check.kind === 'subject') return `subject:${check.subjectType}:${check.subjectId}`;
  if (check.kind === 'document') return `document:${check.documentId}`;
  return `permission:${check.key}`;
}

/** The distinct checks the hits need (each evaluated once). */
export function checksFor(hits: readonly Pick<IndexedHit, 'kind' | 'id'>[]): HitCheck[] {
  const out = new Map<string, HitCheck>();
  for (const hit of hits) {
    const check = checkFor(hit);
    if (check) out.set(checkKey(check), check);
  }
  return [...out.values()];
}

/**
 * The hits whose check passed, in their original order, without the index-only fields. A hit with
 * no check, or whose check is not in `allowed`, is dropped.
 */
export function trimHits(hits: readonly IndexedHit[], allowed: ReadonlySet<string>): SearchHit[] {
  return hits
    .filter((hit) => {
      const check = checkFor(hit);
      return check !== null && allowed.has(checkKey(check));
    })
    .map(({ kind: _kind, ...hit }) => hit);
}
