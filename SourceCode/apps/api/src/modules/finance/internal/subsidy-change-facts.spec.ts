import { describe, expect, it } from 'vitest';
import {
  changeBlockedReason,
  changeRail,
  extensionEffectiveOn,
  extensionViolations,
  rateToEndOnSwitch,
  switchProviders,
  switchViolations,
} from './subsidy-change-facts.js';

const P1 = 'p1';
const P2 = 'p2';
const period = (id: string, beginOn: string, endOn: string, status = 'approved') => ({
  id,
  beginOn,
  endOn,
  approvedEndOn: status === 'approved' ? endOn : null,
  status,
});
const base = {
  program: 'guardianship' as const,
  fromProviderRefId: P1,
  toProviderRefId: P2,
  effectiveOn: '2026-03-10',
  agreementStartOn: '2025-08-12',
  agreementEndOn: '2030-05-31',
  periods: [period('r1', '2025-08-12', '2026-08-11')],
  changes: [],
};
const codes = (v: { code: string }[]) => v.map((x) => x.code);

describe('increment 279 agreement changes (pure)', () => {
  it('reads the agreement providers, else the guardianship guardians', () => {
    expect(switchProviders({ provider1RefId: P1, provider2RefId: P2 })).toEqual({ from: P1, to: P2 });
    expect(
      switchProviders({ provider1RefId: null, provider2RefId: null }, { primary: P1, secondary: P2 }),
    ).toEqual({ from: P1, to: P2 });
    // An agreement approved with the primary only reads a secondary chosen later from the guardianship.
    expect(
      switchProviders({ provider1RefId: P1, provider2RefId: null }, { primary: P1, secondary: P2 }),
    ).toEqual({ from: P1, to: P2 });
    expect(
      switchProviders({ provider1RefId: P1, provider2RefId: null }, { primary: P1, secondary: P1 }),
    ).toEqual({ from: P1, to: null });
  });

  it('refuses a switch unless both persons have their own provider ID', () => {
    expect(codes(switchViolations({ ...base, toProviderRefId: null }))).toEqual(['switch-provider-ids']);
    expect(codes(switchViolations({ ...base, toProviderRefId: P1 }))).toEqual(['switch-provider-ids']);
    expect(switchViolations({ ...base, program: 'adoption', toProviderRefId: null })[0]!.message).toContain(
      'adoptive parent',
    );
    expect(switchViolations(base)).toEqual([]);
  });

  it('refuses outside the agreement, with a pending rate or change, or before a later approved rate', () => {
    expect(codes(switchViolations({ ...base, effectiveOn: '2025-01-01' }))).toEqual([
      'change-outside-agreement',
      'switch-before-rate',
    ]);
    expect(
      codes(
        switchViolations({
          ...base,
          periods: [...base.periods, period('r2', '2026-08-12', '2027-08-11', 'review')],
        }),
      ),
    ).toEqual(['rate-period-pending']);
    expect(
      codes(
        switchViolations({
          ...base,
          changes: [
            {
              id: 'c',
              kind: 'extension',
              status: 'review',
              effectiveOn: '2030-06-01',
              extendTo: '2031-01-01',
            },
          ],
        }),
      ),
    ).toEqual(['change-pending']);
    expect(
      codes(
        switchViolations({ ...base, periods: [...base.periods, period('r2', '2026-08-12', '2027-08-11')] }),
      ),
    ).toEqual(['switch-before-rate']);
  });

  it('ends the approved rate period paying on the effective date on that date', () => {
    expect(rateToEndOnSwitch('2026-03-10', base.periods)).toMatchObject({
      period: { id: 'r1' },
      endOn: '2026-03-10',
      nextBeginOn: '2026-03-11',
    });
    // Already ending that day, or no period paying then: nothing to end.
    expect(rateToEndOnSwitch('2026-08-11', base.periods)).toBeNull();
    expect(rateToEndOnSwitch('2027-01-01', base.periods)).toBeNull();
  });

  it('extends to the day before the 21st birthday at the latest', () => {
    const p = { maxExtendedAge: 21 };
    const ok = { extendTo: '2033-05-31', currentEndOn: '2030-05-31', birthDate: '2012-06-01', changes: [] };
    expect(extensionViolations(ok, p)).toEqual([]);
    expect(codes(extensionViolations({ ...ok, extendTo: '2033-06-01' }, p))).toEqual([
      'extension-after-max-age',
    ]);
    expect(codes(extensionViolations({ ...ok, extendTo: '2030-05-31' }, p))).toEqual([
      'extension-not-after-end',
    ]);
    expect(codes(extensionViolations({ ...ok, birthDate: null }, p))).toEqual(['extension-no-birth-date']);
    expect(extensionEffectiveOn('2030-05-31')).toBe('2030-06-01');
  });

  it('gives the blocked reason and the rail facts', () => {
    expect(changeBlockedReason('review', [])).toContain('approved');
    const waiting = [
      { id: 'c', kind: 'switch-payee', status: 'review', effectiveOn: '2026-03-10', extendTo: null },
    ];
    expect(changeBlockedReason('approved', waiting)).toContain('waiting');
    expect(changeBlockedReason('approved', [])).toBeNull();
    expect(
      changeRail({ endOn: '2030-05-31', extendedTo: '2033-05-31' }, [
        ...waiting,
        { id: 'd', kind: 'switch-payee', status: 'approved', effectiveOn: '2025-12-01', extendTo: null },
      ]),
    ).toMatchObject({
      extendedTo: '2033-05-31',
      originalEndOn: '2030-05-31',
      lastSwitchOn: '2025-12-01',
      pending: { id: 'c', kind: 'switch-payee' },
    });
  });
});
