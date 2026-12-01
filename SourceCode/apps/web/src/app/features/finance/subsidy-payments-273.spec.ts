import { describe, expect, it } from 'vitest';
import type { CaseSubsidyPayments } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { serviceCaseMenu } from '../casework/service-case-menu';
import { shownCaseTabs, type TabCase } from '../casework/service-case-tabs';
import { agreementGlances, monthName, paymentFigures } from './subsidy-payments-glance';

/** Increment 273 (ADP4-39): the case Payments tab and its rail facts. Synthetic data only. */
const keys = (c: TabCase, can: (p: string) => boolean = () => true) => shownCaseTabs(c, can).map(([k]) => k);
const base = { reportId: null, removals: [] as unknown[] };

describe('the Payments tab', () => {
  it('goes with the subsidy tabs, also without a removal (the adoption case)', () => {
    // Increment 285: the adoption case lists Payments itself (no Assistance tab any more).
    expect(keys({ ...base, tabs: ['relationships', 'payments', 'closure'] })).toContain('payments');
    expect(keys({ ...base, tabs: ['guardianship'] })).toContain('payments');
    expect(keys({ ...base, tabs: ['adoption'] })).toContain('payments');
    expect(keys({ ...base, tabs: ['relationships', 'plan'] })).not.toContain('payments');
    expect(keys({ ...base })).toContain('payments');
  });

  it('replaces the retired Assistance tab a case type configured earlier may still list (increment 285)', () => {
    const shown = keys({ ...base, tabs: ['relationships', 'assistance', 'closure'] });
    expect(shown).toContain('payments');
    expect(shown).not.toContain('assistance');
  });

  it('needs the agreement read permission', () => {
    expect(keys({ ...base, tabs: ['payments'] }, (p) => p !== 'finance.agreement.read')).not.toContain(
      'payments',
    );
  });

  it('sits under Court and permanency with an icon', () => {
    const c = { ...base, tabs: ['payments'], members: [], timers: [] } as unknown as ServiceCaseView;
    const group = serviceCaseMenu(
      c,
      shownCaseTabs(c, () => true),
    ).find((g) => g.label === 'Court and permanency');
    expect(group?.items.find((i) => i.id === 'payments')).toMatchObject({
      label: 'Payments',
      icon: 'account_balance',
    });
  });
});

const view = (over: Partial<CaseSubsidyPayments> = {}): CaseSubsidyPayments => ({
  caseId: 'SYN-CASE',
  caseNumber: 'SYN-1',
  today: '2026-11-11',
  children: [
    {
      personId: 'SYN-C1',
      name: 'SYN Child One',
      personNumber: 'SYN-P1',
      birthDate: '2016-03-01',
      age: 10,
      sex: null,
    },
  ],
  agreements: [
    {
      id: 'SYN-A1',
      program: 'guardianship',
      agreementType: 'state-guardianship',
      status: 'approved',
      childPersonId: 'SYN-C1',
      startOn: '2025-01-29',
      endOn: '2034-03-01',
      currentRate: {
        ratePeriodId: 'SYN-R1',
        beginOn: '2026-01-29',
        endOn: '2027-01-28',
        monthlyCents: 55000,
        dailyRateCents: 1808,
        payeeName: 'SYN Guardian Home',
      },
      suspension: {
        state: 'suspended',
        fromOn: '2026-09-03',
        toOn: null,
        reason: 'child-entered-out-of-home-care',
      },
      lastPayment: { paymentDate: '2026-10-05', periodMonth: '2026-10-01', amountCents: 55000 },
      nextPaymentMonth: '2026-11',
    },
  ],
  payments: [
    {
      id: 'SYN-L1',
      agreementId: 'SYN-A1',
      childPersonId: 'SYN-C1',
      paymentNumber: 'P-1',
      detailNumber: 'D-1',
      paymentDate: '2026-10-05',
      program: 'guardianship',
      status: 'paid',
      periodMonth: '2026-10-01',
      serviceFrom: '2026-10-01',
      serviceTo: '2026-10-31',
      days: 31,
      amountCents: 55000,
      fundingSource: 'state',
      payeeName: 'SYN Guardian Home',
    },
  ],
  ...over,
});

describe('the subsidy payments rail', () => {
  it('shows each fact from the data, suspension first', () => {
    const [g] = agreementGlances(view());
    expect(g!.heading).toBe('Guardianship subsidy');
    expect(g!.facts.map((f) => f.key)).toEqual(['suspension', 'rate', 'last', 'next']);
    expect(g!.facts[1]!.value).toBe('$550.00 a month');
    expect(g!.facts[3]!.value).toBe(monthName('2026-11'));
  });

  it('hides facts without data, and the card when none is left', () => {
    const a = view().agreements[0]!;
    const bare = view({
      agreements: [{ ...a, currentRate: null, suspension: null, lastPayment: null, nextPaymentMonth: null }],
    });
    expect(agreementGlances(bare)).toEqual([]);
    const pending = view({ agreements: [{ ...a, suspension: { ...a.suspension!, state: 'pending' } }] });
    expect(agreementGlances(pending)[0]!.facts[0]).toMatchObject({ value: 'Waiting for the supervisor' });
  });

  it('counts paid payments and those still in a run', () => {
    const v = view();
    expect(paymentFigures(v).map((f) => [f.key, f.value])).toEqual([
      ['paid', '$550.00'],
      ['lines', 1],
    ]);
    const more = view({ payments: [...v.payments, { ...v.payments[0]!, id: 'SYN-L2', status: 'pending' }] });
    expect(paymentFigures(more).find((f) => f.key === 'pending')?.value).toBe(1);
  });
});
