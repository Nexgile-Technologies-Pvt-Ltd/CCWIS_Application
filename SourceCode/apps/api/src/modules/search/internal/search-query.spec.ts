import { describe, expect, it } from 'vitest';
import { changedRecord, personsOf, RECORD_CHANGED } from '../search.api.js';
import { readMessage, topicFor } from './search-consumer.js';
import { asDate, buildQuery, idHash, normId, SCORE, toStored } from './search-query.js';

const json = (v: unknown) => JSON.stringify(v);

describe('search query (increment 164)', () => {
  it('reads dates of birth in ISO and US form', () => {
    expect(asDate('2019-03-03')).toBe('2019-03-03');
    expect(asDate('3/3/2019')).toBe('2019-03-03');
    expect(asDate('13/01/2019')).toBeNull();
    expect(asDate('Rowan')).toBeNull();
  });

  it('compares identifiers without case or punctuation, as hashes', () => {
    expect(normId('SYN-123 45')).toBe('syn12345');
    expect(idHash('SYN-12345')).toBe(idHash('syn 12345'));
    expect(idHash('SYN-12345')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ranks an identifier over an exact name over all name words over fuzzy names over text', () => {
    const q = buildQuery('Rowan Searchfield', { sealedRead: true });
    const should = (q['bool'] as { must: { bool: { should: unknown[] } }[] }).must[0]!.bool.should;
    expect(json(should[0])).toContain(`"boost":${SCORE.identifier}`);
    expect(json(should[1])).toContain(`"boost":${SCORE.exactName}`);
    expect(json(should[2])).toContain(`"boost":${SCORE.allNames}`);
    expect(json(should[3])).toContain('"fuzziness":"AUTO"');
    expect(json(should[4])).toContain('multi_match');
    expect(SCORE.identifier).toBeGreaterThan(SCORE.exactName);
    expect(SCORE.exactName).toBeGreaterThan(SCORE.allNames);
    expect(SCORE.allNames).toBeGreaterThan(SCORE.fuzzyName);
  });

  it('leaves sealed entries out unless the user holds the sealed read', () => {
    expect(json(buildQuery('Rowan', { sealedRead: false }))).toContain('"acl.sealed":true');
    expect(json(buildQuery('Rowan', { sealedRead: true }))).not.toContain('acl.sealed');
  });

  it('increment 172: leaves expunged cases out unless the expunged read asks for them', () => {
    expect(json(buildQuery('Rowan', { sealedRead: true }))).toContain('"status":"expunged"');
    expect(json(buildQuery('Rowan', { sealedRead: true, showExpunged: true }))).not.toContain('expunged');
  });

  it('finds people born on a date alone, and raises them with a name', () => {
    const alone = json(buildQuery('2019-03-03', { sealedRead: true }));
    expect(alone).toContain('"birthDates":["2019-03-03"]');
    expect(alone).not.toContain('names');
    const withName = buildQuery('Searchfield 3/3/2019', { sealedRead: true });
    expect(json((withName['bool'] as { should: unknown }).should)).toContain('2019-03-03');
  });

  it('stores hashes, never identifier values', () => {
    const stored = toStored(
      {
        kind: 'person',
        id: 'p1',
        title: 'SYN Rowan',
        summary: '',
        names: ['SYN Rowan', ' SYN Rowan '],
        identifiers: ['SYN-999-00-1234'],
        birthDates: [],
        text: [],
        status: null,
        link: '',
        acl: { orgUnitId: null, assigneeIds: [], restricted: false, sealed: false },
      },
      7,
    );
    expect(json(stored)).not.toContain('1234');
    expect(stored).toMatchObject({ subjectType: 'person.person', names: ['SYN Rowan'], indexedAt: 7 });
    expect(stored.idHashes).toEqual([idHash('SYN-999-00-1234')]);
  });
});

describe('search events (increment 164)', () => {
  const changed = (recordType: string) => ({
    name: RECORD_CHANGED,
    aggregateId: 'r1',
    payload: { recordType },
  });

  it('picks out the audited changes of a record type and the people of a merge', () => {
    expect(changedRecord(changed('intake.report'), ['intake.report'])).toBe('r1');
    expect(changedRecord(changed('person'), ['intake.report'])).toBeNull();
    expect(personsOf(changed('person'), [])).toEqual(['r1']);
    const merged = {
      name: 'person.Person.Merged.v1',
      aggregateId: 'm',
      payload: { survivorId: 's', mergedId: 'm' },
    };
    expect(personsOf(merged, ['person.Person.Merged.v1'])).toEqual(['s', 'm']);
    expect(personsOf(merged, [])).toEqual([]);
  });

  it('reads the outbox envelope from the stream and names the topic', () => {
    expect(topicFor('person.Person.Merged.v1')).toBe('ccwis.person');
    const event = readMessage({
      headers: { 'agency-id': Buffer.from('a1'), 'event-id': 'e1' },
      value: Buffer.from(
        json({ name: RECORD_CHANGED, aggregateId: 'r1', payload: { recordType: 'person' } }),
      ),
    });
    expect(event).toEqual({ eventId: 'e1', agencyId: 'a1', change: changed('person') });
    expect(readMessage({ headers: {}, value: Buffer.from('{}') })).toBeNull();
    expect(readMessage({ headers: { 'agency-id': 'a1' }, value: Buffer.from('not json') })).toBeNull();
  });
});
