import { describe, expect, it } from 'vitest';
import { custodianLabel, custodyNotices, custodyWarnings } from './court-custody';
import type { CourtView, CustodyView } from './court-types';

/** Increment 267 (GAP2-33, ADP4-8; defect D12): the custodian shown and the overlap notices. Synthetic. */
const label = (k: string) => ({ 'committed-agency': 'Committed to the agency' })[k] ?? k;
const date = (iso: string) => iso;
const row = (
  id: string,
  fromOn: string,
  toOn: string | null,
  extra: Partial<CustodyView> = {},
): CustodyView => ({
  id,
  childPersonId: 'SYN-child',
  childName: 'SYN Child',
  custodian: 'committed-agency',
  custodianName: null,
  fromOn,
  toOn,
  ...extra,
});

describe('legal custody (increment 267)', () => {
  it('shows the agency for an agency custody and the named person otherwise, never the agency', () => {
    const x = { custodian: 'committed-agency', custodianName: null, custodianPersonName: null };
    expect(custodianLabel(x, { holder: 'agency', nameRequired: false }, label)).toBe('The agency');
    const relative = { custodian: 'custody-guardianship-relative', custodianName: 'SYN Guardian' };
    expect(custodianLabel(relative, { holder: 'person', nameRequired: true }, label)).toBe('SYN Guardian');
    expect(
      custodianLabel({ ...relative, custodianName: null }, { holder: 'person', nameRequired: true }, label),
    ).toBe('Not named');
  });

  it('tells the worker that a new open period ends the open one', () => {
    const notices = custodyNotices(
      { childPersonId: 'SYN-child', custodian: 'guardianship-to-agency', fromOn: '2025-07-14', toOn: '' },
      [row('a', '2025-05-01', null)],
      null,
      label,
      date,
    );
    expect(notices).toEqual([
      { tone: 'info', text: 'Saving ends “Committed to the agency” from 2025-05-01 on 2025-07-14.' },
    ]);
  });

  it('warns of a period that overlaps a closed one or starts before the open one', () => {
    const rows = [row('a', '2025-05-01', '2025-07-14')];
    const draft = { childPersonId: 'SYN-child', custodian: 'x', fromOn: '2025-06-01', toOn: '' };
    expect(custodyNotices(draft, rows, null, label, date)[0]?.tone).toBe('warning');
    expect(custodyNotices({ ...draft, fromOn: '2025-07-14' }, rows, null, label, date)).toEqual([]);
    // Editing the record itself is not an overlap with itself.
    expect(custodyNotices(draft, rows, 'a', label, date)).toEqual([]);
  });

  it('warns of overlapping records on the case and custody on another case', () => {
    const court = {
      custody: [
        row('a', '2025-05-01', null, { overlaps: ['b'] }),
        row('b', '2025-06-01', null, { overlaps: ['a'] }),
      ],
      custodyElsewhere: [
        {
          childPersonId: 'SYN-child',
          childName: 'SYN Child',
          custodian: 'committed-agency',
          fromOn: '2025-01-01',
          toOn: null,
        },
      ],
    } as unknown as CourtView;
    const w = custodyWarnings(court, 'SYN-child', label, date);
    expect(w).toHaveLength(2);
    expect(w[1]).toContain('Another case of the agency records custody of SYN Child');
    expect(custodyWarnings(court, 'SYN-other', label, date)).toEqual([]);
  });
});
