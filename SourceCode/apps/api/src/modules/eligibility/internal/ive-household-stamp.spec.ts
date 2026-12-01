import { describe, expect, it } from 'vitest';
import type { Household } from './deemed-income.js';
import { stampHousehold } from './ive-household-stamp.js';

const income = (extra: Record<string, unknown> = {}) => ({
  source: 'employment',
  earned: true,
  frequency: 'monthly',
  amountCents: 40_000,
  ...extra,
});
const household = (incomes: object[], assets: object[] = []): Household =>
  ({
    month: '2026-01',
    members: [{ key: 'p1', label: 'SYN Parent', role: 'parent', inUnit: true, incomes, assets }],
  }) as Household;

describe('stampHousehold (increment 183, FD 11 img4/img5)', () => {
  it('stamps new incomes and assets with today and the signed-in user, data source ccwis', () => {
    const out = stampHousehold(
      household([income()], [{ type: 'bank', verification: 'pay-stub', marketValueCents: 1 }]),
      null,
      '2026-11-02',
      'SYN Specialist',
    );
    expect(out.members[0]?.incomes[0]).toMatchObject({
      enteredOn: '2026-11-02',
      enteredBy: 'SYN Specialist',
      dataSource: 'ccwis',
    });
    expect(out.members[0]?.assets?.[0]).toMatchObject({
      enteredOn: '2026-11-02',
      enteredBy: 'SYN Specialist',
    });
  });

  it('keeps a stamp the server made before and replaces a forged one', () => {
    const stored = household([income({ enteredOn: '2026-10-01', enteredBy: 'SYN Earlier' })]);
    const out = stampHousehold(
      household([
        income({ enteredOn: '2026-10-01', enteredBy: 'SYN Earlier', dataSource: 'person-finance' }),
        income({ enteredOn: '2020-01-01', enteredBy: 'SYN Someone Else' }),
      ]),
      stored,
      '2026-11-02',
      'SYN Specialist',
    );
    expect(out.members[0]?.incomes[0]).toMatchObject({
      enteredOn: '2026-10-01',
      enteredBy: 'SYN Earlier',
      dataSource: 'person-finance',
    });
    expect(out.members[0]?.incomes[1]).toMatchObject({
      enteredOn: '2026-11-02',
      enteredBy: 'SYN Specialist',
    });
  });
});
