import { describe, expect, it } from 'vitest';
import {
  BLANK_QUERY,
  type ContactNote,
  hoursMinutes,
  minutesBetween,
  noteAsText,
  queryNotes,
  requiredFieldLabels,
  richText,
} from './contact-note';

const note = (over: Partial<ContactNote>): ContactNote => ({
  id: 'n1',
  contactId: 'CN-26-00001',
  type: 'face-to-face',
  purposes: ['cps'],
  occurredAt: '2026-10-08T18:28:00Z',
  endedAt: '2026-10-08T19:28:00Z',
  location: null,
  locationCode: 'child-residence',
  direction: 'initiated',
  completed: true,
  travelMinutes: 75,
  participantPersonIds: ['p1'],
  subjectPersonIds: ['p1'],
  otherPersons: [{ name: 'SYN Neighbour', role: 'Neighbour' }],
  childSeenAlone: false,
  narrative: 'SYN: met the child.',
  notes: null,
  source: 'cps',
  pinned: false,
  createdAt: '2026-10-08T21:30:07Z',
  createdBy: 'u1',
  updatedAt: '2026-10-08T21:30:25Z',
  version: 0,
  author: { name: 'SYN Worker', unit: 'SYN Team', roles: ['Caseworker'] },
  editable: true,
  addenda: [],
  ...over,
});

describe('contact notes (increment 150)', () => {
  it('shows durations as CJAMS does', () => {
    expect(hoursMinutes(60)).toBe('1 Hr(s) 0 Min(s)');
    expect(hoursMinutes(75)).toBe('1 Hr(s) 15 Min(s)');
    expect(hoursMinutes(null)).toBe('');
    expect(minutesBetween('2026-10-08T18:28:00Z', '2026-10-08T19:28:00Z')).toBe(60);
    expect(minutesBetween('2026-10-08T18:28:00Z', '2026-10-08T17:28:00Z')).toBeNull();
  });

  it('turns a rich note into its plain text', () => {
    expect(
      richText({
        blocks: [
          { type: 'h', lines: [[{ text: 'Visit' }]] },
          { type: 'p', lines: [[{ text: 'SYN: ', b: true }, { text: 'all well.' }]] },
          { type: 'ol', lines: [[{ text: 'school' }], [{ text: 'meals' }]] },
        ],
      }),
    ).toBe('Visit\nSYN: all well.\n1. school\n2. meals');
    expect(richText(null, 'plain')).toBe('plain');
  });

  it('filters, searches and sorts, pinned notes first', () => {
    const a = note({ id: 'a', occurredAt: '2026-10-01T12:00:00Z', type: 'phone', narrative: 'SYN alpha' });
    const b = note({
      id: 'b',
      occurredAt: '2026-10-05T12:00:00Z',
      purposes: ['assessment'],
      narrative: 'SYN beta',
    });
    const c = note({ id: 'c', occurredAt: '2026-09-01T12:00:00Z', pinned: true, narrative: 'SYN gamma' });
    const words = (n: ContactNote) => n.narrative;
    const ids = (q = {}) => queryNotes([a, b, c], { ...BLANK_QUERY, ...q }, words).map((n) => n.id);
    expect(ids()).toEqual(['c', 'b', 'a']);
    expect(ids({ sort: 'contact-asc' })).toEqual(['c', 'a', 'b']);
    expect(ids({ type: 'phone' })).toEqual(['a']);
    expect(ids({ purpose: 'assessment' })).toEqual(['b']);
    expect(ids({ search: 'GAMMA' })).toEqual(['c']);
    expect(ids({ from: '2026-10-02', to: '2026-10-31' })).toEqual(['b']);
  });

  it('downloads the note as text with its people, source and addenda', () => {
    const text = noteAsText(
      note({
        addenda: [
          { id: 'x', narrative: 'SYN addendum.', createdAt: '2026-10-09T12:00:00Z', createdBy: 'u1' },
        ],
      }),
      (_t, k) => k.toUpperCase(),
      () => 'SYN Child',
    );
    expect(text).toContain('Contact note CN-26-00001');
    expect(text).toContain('Involved persons: SYN Child, SYN Neighbour');
    expect(text).toContain('Source: CPS');
    expect(text).toContain('Travel duration: 1 Hr(s) 15 Min(s)');
    expect(text).toContain('SYN addendum.');
  });
});

describe('CW-ASMT-007: the required information named before Add notes', () => {
  it('lists the date and start time, then the fields the settings require, in form order', () => {
    expect(requiredFieldLabels({ required: ['location', 'purposes', 'notes'] })).toEqual([
      'Contact date',
      'Start time',
      'Contact purpose',
      'Contact location',
      'Notes',
    ]);
  });
});
