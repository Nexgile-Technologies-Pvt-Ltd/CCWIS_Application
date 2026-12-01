import { describe, expect, it } from 'vitest';
import type { AssistanceView } from '../../core/api/assistance-types';
import type { PaymentRunView } from '../../core/api/ccwis-api';
import { runMenu } from '../finance/run-glance';
import { assistanceMenu } from './assistance-menu';
import { iveTone, openFirst } from './elig-glance';

/** Increment 259 (look kit rollout): the record section menus and the IV-E list rail helpers. */
describe('eligibility and run look (increment 259)', () => {
  it('a run lists only the sections of its type, with row counts', () => {
    const base = {
      type: 'maintenance',
      payments: [{}, {}],
      maintenanceAdjustments: [],
    } as unknown as PaymentRunView;
    expect(runMenu(base)[0]!.items.map((i) => [i.id, i.marks?.count])).toEqual([['pay-h', 2]]);
    const vendor = {
      type: 'vendor',
      payments: [],
      vendorPayments: [{}],
      receivables: {},
    } as unknown as PaymentRunView;
    expect(runMenu(vendor)[0]!.items.map((i) => i.id)).toEqual(['rr-h', 'vp-h']);
  });

  it('an assistance determination lists the sections it draws, in page order', () => {
    const d = {
      program: 'adoption',
      kind: 'initial',
      sectionB4: {},
      sectionC: null,
      canAssign: false,
      isSpecialist: true,
      status: 'in-progress',
      specialistSignature: null,
      supervisorSignature: null,
    } as unknown as AssistanceView;
    expect(assistanceMenu(d, { acaForm: false, worksheet: true })[0]!.items.map((i) => i.label)).toEqual([
      'Identifying information',
      'Section B. 4. AFDC eligible',
      'Eligibility details',
      'Eligibility worksheet',
    ]);
  });

  it('an alert opens the first record it counts; none when nothing matches', () => {
    const rows = [
      { id: 'a', s: 'approved' },
      { id: 'b', s: 'returned' },
      { id: 'c', s: 'returned' },
    ];
    expect(
      openFirst(
        rows,
        (r) => r.s === 'returned',
        'k',
        'Returned',
        (n) => `${n} back`,
        (r) => ['/x', r.id],
      ),
    ).toEqual([{ key: 'k', title: 'Returned', detail: '2 back', link: ['/x', 'b'] }]);
    expect(
      openFirst(
        rows,
        () => false,
        'k',
        'T',
        () => '',
        () => [],
      ),
    ).toEqual([]);
  });

  it('status tones: approved success, waiting warning, returned error, unknown neutral', () => {
    expect(['approved', 'submitted', 'returned', 'in-progress', 'ended'].map(iveTone)).toEqual([
      'success',
      'warning',
      'error',
      'info',
      'neutral',
    ]);
  });
});
