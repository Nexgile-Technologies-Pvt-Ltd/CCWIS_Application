import { describe, expect, it } from 'vitest';
import type { LivingArrangementView } from '../../core/api/ccwis-api';
import { arrangementChild, type ArrangementCase, caseArrangements, passportOptions } from './health-passport';

/** Synthetic data only (increment 229). */
const CHILD = 'SYN-0229-child-0001';
const OTHER = 'SYN-0229-child-0002';
const arrangement = (over: Partial<LivingArrangementView>): LivingArrangementView => ({
  id: 'SYN-LA-1',
  version: 1,
  type: 'summer-camp',
  startAt: '2026-10-01T14:00:00.000Z',
  endAt: null,
  note: null,
  reportedAt: null,
  reportReference: null,
  status: 'active',
  ...over,
});
const label = (_t: string, k: string) => `<${k}>`;
const when = (iso: string) => iso.slice(0, 10);

const CASE: ArrangementCase = {
  livingArrangements: [
    arrangement({ id: 'SYN-LA-1', childPersonId: CHILD, name: 'SYN Camp Pine' }),
    arrangement({ id: 'SYN-LA-2', childPersonId: OTHER, status: 'returned' }),
    arrangement({
      id: 'SYN-LA-3',
      childPersonId: null,
      removalId: 'SYN-R-1',
      type: 'er-medical',
      endAt: '2026-10-05T10:00:00.000Z',
    }),
  ],
  removals: [
    {
      id: 'SYN-R-1',
      childPersonId: CHILD,
      livingArrangements: [],
      placements: [
        { id: 'SYN-P-1', status: 'approved', name: 'SYN Resource Home Aspen', provider: null, endAt: null },
        { id: 'SYN-P-2', status: 'voided', provider: { name: 'SYN Voided Home' }, endAt: null },
      ],
    },
  ],
};

describe('increment 229 health passport and per-child arrangements', () => {
  it('finds the child of an arrangement on a removal', () => {
    expect(arrangementChild(CASE, caseArrangements(CASE)[2]!)).toBe(CHILD);
    expect(
      caseArrangements({ removals: [{ ...CASE.removals[0]!, livingArrangements: [arrangement({})] }] }),
    ).toHaveLength(1);
  });

  it('B7: placement name or type, provider or caregiver, end; voided and returned records left out', () => {
    expect(passportOptions(CASE, label, when)).toEqual([
      {
        value: 'casework.placement:SYN-P-1',
        childPersonId: CHILD,
        label: 'Placement · SYN Resource Home Aspen · ongoing',
      },
      {
        value: 'casework.living-arrangement:SYN-LA-1',
        childPersonId: CHILD,
        label: '<summer-camp> · SYN Camp Pine · ongoing',
      },
      {
        value: 'casework.living-arrangement:SYN-LA-3',
        childPersonId: CHILD,
        label: '<er-medical> · Caregiver not named · ended 2026-10-05',
      },
    ]);
  });
});
