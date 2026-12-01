import { describe, expect, it } from 'vitest';
import {
  type CasePlanFieldRow,
  type CasePlanSourceContext,
  forViewer,
  parseFieldRows,
  resolveField,
} from './case-plan-sources.js';
import type { OohFact } from './ooh-fact-port.js';

const CHILD = 'SYN-child';
const fact = (f: Partial<OohFact> & { fact: string }): OohFact => ({
  childPersonId: CHILD,
  on: '2026-09-01',
  label: 'SYN record',
  ...f,
});

const ctx = (over: Partial<CasePlanSourceContext> = {}): CasePlanSourceContext => ({
  today: '2026-11-05',
  age: 9,
  facts: [
    fact({ fact: 'removal.placement', label: 'SYN Foster Home A', on: '2026-09-02', until: '2026-10-01' }),
    fact({
      fact: 'removal.placement',
      label: 'SYN Foster Home B',
      on: '2026-10-01',
      detail: 'Foster family home',
    }),
    fact({ fact: 'assessment.safe-c-ohp', label: 'Out-of-home safety', on: '2026-09-03' }),
    fact({ fact: 'assessment.cans', label: 'CANS', on: '2026-10-10' }),
    fact({ fact: 'court.custody', label: 'Agency custody', on: '2026-09-02' }),
  ],
  tracked: (f) => !f.startsWith('transition-plan'),
  visible: (f) => !f.startsWith('court'),
  permissionOf: (f) => (f.startsWith('court') ? 'court.record.read' : null),
  socialHistory: {
    answers: { child: CHILD, placement: '  SYN narrative  ' },
    on: '2026-09-20',
    id: 'SYN-sh',
  },
  permanency: { id: 'SYN-pp', primaryGoal: 'Reunification', concurrentGoal: null },
  ...over,
});

const row = (source: string, over: Partial<CasePlanFieldRow> = {}): CasePlanFieldRow => ({
  section: 's',
  field: 'f',
  label: 'Field',
  order: 1,
  source,
  sourceLabel: 'Where it comes from',
  minAge: null,
  note: null,
  ...over,
});

/** Increment 239 (OOH-46): the case plan's automatic fields from their table rows. */
describe('case plan sources', () => {
  it('parses table rows in order', () => {
    const rows = parseFieldRows('permanency-progress', [
      { field: 'b', label: 'B', order: 2, source: 'note', sourceLabel: 'x', minAge: null, note: 'n' },
      {
        field: 'a',
        label: 'A',
        order: 1,
        source: 'fact:removal.removal',
        sourceLabel: 'y',
        minAge: 14,
        note: null,
      },
    ]);
    expect(rows.map((r) => [r.field, r.minAge, r.note])).toEqual([
      ['a', 14, null],
      ['b', null, 'n'],
    ]);
  });

  it('reads the social history narrative and date of the child’s current record', () => {
    expect(resolveField(row('social-history:placement'), ctx())).toMatchObject({
      status: 'ok',
      text: 'SYN narrative',
    });
    expect(resolveField(row('social-history:@recorded'), ctx())).toMatchObject({ text: '2026-09-20' });
    expect(resolveField(row('social-history:familyHistory'), ctx()).status).toBe('empty');
    expect(resolveField(row('social-history:placement'), ctx({ socialHistory: null })).status).toBe('empty');
  });

  it('reads the current permanency plan', () => {
    expect(resolveField(row('permanency:primaryGoal'), ctx())).toMatchObject({
      status: 'ok',
      text: 'Reunification',
    });
    expect(resolveField(row('permanency:concurrentGoal'), ctx()).status).toBe('empty');
    expect(resolveField(row('permanency:primaryGoal'), ctx({ permanency: null })).status).toBe('empty');
  });

  it('fact: the latest; fact-open: the one open today; facts: all, newest first', () => {
    const key = 'removal.placement|removal.living-arrangement';
    expect(resolveField(row(`fact:${key}`), ctx()).items.map((i) => i.label)).toEqual(['SYN Foster Home B']);
    expect(resolveField(row(`fact-open:${key}`), ctx()).items[0]).toMatchObject({
      label: 'SYN Foster Home B',
      detail: 'Foster family home',
    });
    expect(resolveField(row('facts:assessment'), ctx()).items.map((i) => i.label)).toEqual([
      'CANS',
      'Out-of-home safety',
    ]);
    expect(resolveField(row('facts:casework.service-log'), ctx()).status).toBe('empty');
  });

  it('not tracked, no access and not applicable', () => {
    expect(resolveField(row('fact:transition-plan.approved'), ctx()).status).toBe('not-tracked');
    expect(resolveField(row('fact-open:court.custody'), ctx())).toMatchObject({
      status: 'no-access',
      permission: 'court.record.read',
    });
    const ytp = row('fact:casework.service-log', { minAge: 14 });
    expect(resolveField(ytp, ctx()).status).toBe('not-applicable');
    expect(resolveField(ytp, ctx({ age: null })).status).toBe('not-applicable');
    expect(resolveField(ytp, ctx({ age: 15 })).status).toBe('empty');
  });

  it('a note field shows its note; an unknown source is not tracked', () => {
    expect(resolveField(row('note', { note: 'SYN note' }), ctx())).toMatchObject({
      status: 'ok',
      text: 'SYN note',
    });
    expect(resolveField(row('unknown:x'), ctx()).status).toBe('not-tracked');
  });

  it('withholds a stored value whose source the viewer may not read', () => {
    const seen = resolveField(row('fact-open:court.custody'), ctx({ visible: () => true }));
    expect(seen.items).toHaveLength(1);
    expect(forViewer(seen, new Set(['court.record.read']))).toBe(seen);
    expect(forViewer(seen, new Set())).toMatchObject({ status: 'no-access', items: [], text: null });
  });
});
