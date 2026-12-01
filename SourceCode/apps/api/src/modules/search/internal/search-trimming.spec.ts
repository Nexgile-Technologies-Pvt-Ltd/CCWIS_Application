import { describe, expect, it } from 'vitest';
import { SEARCH_KINDS, type SearchKind } from '../search.api.js';
import {
  checkFor,
  checkKey,
  checksFor,
  documentLink,
  type IndexedHit,
  PROVIDER_READ,
  trimHits,
  VENDOR_READ,
  webLink,
} from './search-trimming.js';

const hit = (kind: SearchKind, id: string): IndexedHit => ({
  type: SEARCH_KINDS[kind].type,
  kind,
  id,
  title: `SYN ${kind} ${id}`,
  summary: '',
  score: 1,
  link: webLink(kind, id),
});

describe('search trimming (increments 140, 164)', () => {
  it('maps each kind of hit to the record read rule', () => {
    expect(checkFor(hit('person', 'p1'))).toEqual({
      kind: 'subject',
      subjectType: 'person.person',
      subjectId: 'p1',
    });
    expect(checkFor(hit('report', 'r1'))).toEqual({
      kind: 'subject',
      subjectType: 'intake.report',
      subjectId: 'r1',
    });
    expect(checkFor(hit('service-case', 'c1'))).toMatchObject({ subjectType: 'casework.service-case' });
    expect(checkFor(hit('investigation', 'c2'))).toMatchObject({ subjectType: 'investigation.case' });
    expect(checkFor(hit('document', 'd1'))).toEqual({ kind: 'document', documentId: 'd1' });
    expect(checkFor(hit('provider', 'v1'))).toEqual({ kind: 'permission', key: PROVIDER_READ });
    expect(checkFor(hit('vendor', 'v2'))).toEqual({ kind: 'permission', key: VENDOR_READ });
  });

  it('refuses a hit of an unknown kind', () => {
    expect(checkFor({ kind: 'payment' as SearchKind, id: 'x' })).toBeNull();
  });

  it('evaluates each distinct check once', () => {
    const checks = checksFor([
      hit('provider', 'v1'),
      hit('provider', 'v2'),
      hit('report', 'r1'),
      hit('report', 'r1'),
    ]);
    expect(checks.map(checkKey)).toEqual(['permission:provider.provider.read', 'subject:intake.report:r1']);
  });

  it('drops what the user cannot read and keeps the order', () => {
    const hits = [
      hit('report', 'r1'),
      hit('service-case', 'c1'),
      hit('person', 'p1'),
      hit('document', 'd1'),
      hit('investigation', 'c2'),
    ];
    const allowed = new Set([
      'subject:intake.report:r1',
      'document:d1',
      'subject:investigation.case:c2',
      // A grant on a service case does not open an investigation with the same id.
      'subject:casework.service-case:c2',
    ]);
    const out = trimHits(hits, allowed);
    expect(out.map((h) => `${h.type}:${h.id}`)).toEqual(['report:r1', 'document:d1', 'case:c2']);
    expect(out.every((h) => !('kind' in h))).toBe(true);
  });

  it('returns nothing when nothing is allowed', () => {
    expect(trimHits([hit('person', 'p1'), hit('provider', 'v1')], new Set())).toEqual([]);
  });
});

describe('webLink (increments 157, 164)', () => {
  it('opens the record page of each kind of hit', () => {
    expect(webLink('person', 'p1')).toBe('/app/persons/p1');
    expect(webLink('report', 'r1')).toBe('/app/intake/reports/r1');
    expect(webLink('investigation', 'c1')).toBe('/app/investigation/cases/c1');
    expect(webLink('service-case', 'c2')).toBe('/app/casework/cases/c2');
    expect(webLink('provider', 'v1')).toBe('');
    expect(webLink('vendor', 'v2')).toBe('/app/finance/vendors');
  });

  it('opens a document on its record page', () => {
    expect(documentLink('intake.report', 'r1')).toBe('/app/intake/reports/r1');
    expect(documentLink('casework.service-case', 'c1')).toBe('/app/casework/cases/c1');
    expect(documentLink('investigation.contact', 'n1')).toBe('');
  });
});
