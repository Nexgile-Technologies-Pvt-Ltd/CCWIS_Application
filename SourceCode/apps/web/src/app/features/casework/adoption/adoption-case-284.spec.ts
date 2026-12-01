import { describe, expect, it } from 'vitest';
import type { ServiceCaseRow } from '../../../core/api/casework-types';
import { adoptionCaseColumns, isAdoptionRow } from '../../home/adoption-case-columns';
import { noticeLink, noticeNote, windowChoices } from '../../home/subsidy-notices';
import { serviceCaseMenu } from '../service-case-menu';
import { shownCaseTabs, type TabCase } from '../service-case-tabs';
import {
  adoptionCaseChild,
  adoptionCaseDestination,
  adoptionRailShown,
  agreementDocumentsLink,
  agreementDocumentsMenu,
  agreementDocumentsSub,
} from './adoption-case-agreement';

const keys = (c: TabCase, can: (p: string) => boolean = () => true) => shownCaseTabs(c, can).map(([k]) => k);
const base = { reportId: null, removals: [] as unknown[] };
/** The adoption case type's tabs (`casework.case-config` v22, increment 284; v23 without Assistance, increment 285). */
const ADOPTION_TABS = [
  'relationships',
  'contacts',
  'assessments',
  'plan',
  'services',
  'agreement-documents',
  'payments',
  'court',
  'signatures',
  'closure',
];

describe('the adoption case tabs (increment 284, ADP4-36…4-39)', () => {
  it('shows Agreement documents and Payments without a removal, with the agreement read permission', () => {
    const shown = keys({ ...base, tabs: ADOPTION_TABS });
    expect(shown).toEqual(
      expect.arrayContaining(['agreement-documents', 'payments', 'court', 'assessments']),
    );
    const noFinance = keys({ ...base, tabs: ADOPTION_TABS }, (p) => p !== 'finance.agreement.read');
    expect(noFinance).not.toContain('agreement-documents');
    expect(noFinance).not.toContain('payments');
  });

  it('keeps Payments without the retired Assistance tab (increment 285)', () => {
    expect(keys({ ...base, tabs: ADOPTION_TABS })).not.toContain('assistance');
    expect(keys({ ...base, tabs: ['relationships', 'assistance'] })).toContain('payments');
    expect(keys({ ...base, tabs: ['agreement-documents'] })).toContain('payments');
    expect(keys({ ...base, tabs: ['payments'] })).toContain('payments');
  });

  it('puts Agreement documents under Court and permanency with an icon', () => {
    const menu = serviceCaseMenu(
      null,
      shownCaseTabs({ ...base, tabs: ADOPTION_TABS }, () => true),
    );
    const group = menu.find((g) => g.items.some((i) => i.id === 'agreement-documents'));
    expect(group?.label).toBe('Court and permanency');
    expect(group?.items.find((i) => i.id === 'agreement-documents')?.icon).toBeTruthy();
  });

  it('has the six sub-tabs, each with an icon, and reads the sub-tab from the address', () => {
    const items = agreementDocumentsMenu()[0]!.items;
    expect(items.map((i) => i.label)).toEqual([
      'Subsidy agreement',
      'Subsidy rates',
      'Annual reviews',
      'Suspension of payments',
      'Agreement changes',
      'Subsidy downloads',
    ]);
    expect(items.every((i) => i.icon)).toBe(true);
    expect(agreementDocumentsSub('reviews')).toBe('reviews');
    expect(agreementDocumentsSub('anything')).toBe('agreement');
    expect(agreementDocumentsSub(undefined)).toBe('agreement');
  });

  it('finds the child and shows the rail only on an adoption case to agreement readers', () => {
    const c = { programArea: 'adoption', members: [{ personId: 'SYN-P2', roles: ['child'] }] };
    expect(adoptionCaseChild(c as never)).toBe('SYN-P2');
    expect(adoptionRailShown(c, { can: () => true })).toBe(true);
    expect(adoptionRailShown(c, { can: () => false })).toBe(false);
    expect(adoptionRailShown({ programArea: 'child-protection' }, { can: () => true })).toBe(false);
  });

  it('sends an inbox link to the adoption case that holds the agreement, not the foster care case', async () => {
    const api = (programArea: string) => ({ serviceCase: async () => ({ programArea }) as never });
    expect(await adoptionCaseDestination(api('adoption'), 'SYN-C2', 'suspensions')).toEqual(
      agreementDocumentsLink('SYN-C2', 'suspensions'),
    );
    expect(await adoptionCaseDestination(api('child-protection'), 'SYN-C1', 'reviews')).toBeNull();
  });
});

describe('the Workspace panels (increment 284, GAP2-2, ADP4-35)', () => {
  const row = (over: Partial<ServiceCaseRow>): ServiceCaseRow => ({
    id: 'SYN-C2',
    caseNumber: 'SYN-284',
    status: 'open',
    programArea: 'adoption',
    worker: '',
    supervisor: '',
    openedAt: '2026-11-03T15:00:00Z',
    focus: 'Sam S.',
    nextDue: null,
    caseType: 'adoption',
    serviceStartOn: '2025-11-03',
    plannedEndOn: '2032-09-14',
    childName: 'Sam Sample',
    ...over,
  });

  it('lists adoption cases with child, start, planned end, next review and status, dates without times', () => {
    expect(isAdoptionRow(row({}))).toBe(true);
    expect(isAdoptionRow(row({ caseType: 'child-protection', programArea: 'child-protection' }))).toBe(false);
    const open = { key: 'open', label: 'Action', value: () => '' };
    const cols = adoptionCaseColumns((id) => (id === 'SYN-C2' ? '2026-11-03' : null), open);
    const value = (k: string) => cols.find((c) => c.key === k)!.value(row({}));
    expect(cols.map((c) => c.label)).toEqual([
      'Case number',
      'Child name',
      'Start date',
      'Planned end date',
      'Next annual review',
      'Status',
      'Action',
    ]);
    expect(value('c')).toBe('Sam Sample');
    expect(value('s')).not.toMatch(/AM|PM|:/);
    expect(value('st')).toBe('In progress');
  });

  it('words the notices and links adoption notices to the records, guardianship ones to the child', () => {
    expect(noticeNote({ kind: 'agreement-ending' })).toBe('Agreement ends (renewal deadline)');
    expect(
      noticeLink({ caseId: 'SYN-C2', kind: 'review-due', program: 'adoption', childPersonId: 'SYN-P2' }),
    ).toBe('/app/casework/cases/SYN-C2/agreement-documents/reviews?program=adoption&child=SYN-P2');
    expect(
      noticeLink({
        caseId: 'SYN-C1',
        kind: 'suspension-waiting',
        program: 'guardianship',
        childPersonId: 'P',
      }),
    ).toContain('/agreement-documents/suspensions?program=guardianship');
    expect(windowChoices(45)).toEqual([30, 45, 60, 90]);
  });
});
