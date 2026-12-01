import { describe, expect, it } from 'vitest';
import type {
  Check,
  LivingArrangementView,
  PlacementView,
  RemovalChildCard,
  RemovalView,
  ServiceCaseView,
} from '../../core/api/ccwis-api';
import {
  blockedBeforeChecklist,
  canCreatePlacement,
  canStartRemoval,
  checklistItems,
  checklistPasses,
  childCards,
  dateTimeIso,
  DEFAULT_REMOVAL_TYPE,
  namesText,
  placementGridRows,
  rateCategoryText,
  ticked,
} from './removal-workspace';

/** Increment 228: the pure rules of the removal and placement workspace (synthetic data). */
const person = (id: string, givenName: string) => ({
  id,
  personNumber: `P-26-${id}`,
  givenName,
  familyName: 'Testcase',
  birthDate: '2016-04-01',
  sex: null,
  county: null,
});
const check = (key: string, met: boolean, advisory = false): Check => ({
  key,
  label: `server ${key}`,
  met,
  detail: met ? 'Recorded' : `Fix ${key}`,
  ...(advisory ? { advisory } : {}),
});
const placement = (id: string, over: Partial<PlacementView> = {}): PlacementView => ({
  id,
  status: 'approved',
  statusLabel: 'Approved',
  provider: {
    id: 'prv1',
    externalId: 'SYN-PRV-1',
    name: 'SYN Home',
    type: 'foster-home',
    licenceStatus: 'licensed',
    capacity: 2,
    county: null,
    address: '1 SYN Way',
  },
  setting: 'foster-family-non-relative',
  startAt: '2026-10-02T15:00:00.000Z',
  endAt: null,
  endReason: null,
  justification: null,
  decisionNote: null,
  ...over,
});
const removal = (id: string, childPersonId: string, status: string, over: Partial<RemovalView> = {}) =>
  ({
    id,
    childPersonId,
    status,
    statusLabel: status,
    child: person(childPersonId, childPersonId === 'c1' ? 'Avery' : 'Riley'),
    removedAt: '2026-10-01T15:00:00.000Z',
    placements: [],
    livingArrangements: [],
    checks: [],
    ...over,
  }) as unknown as RemovalView;
const caseOf = (over: Partial<ServiceCaseView>) =>
  ({
    members: [
      { personId: 'c1', roles: ['child'], person: person('c1', 'Avery') },
      { personId: 'c2', roles: ['child'], person: person('c2', 'Riley') },
      { personId: 'p1', roles: ['parent'], person: person('p1', 'Sasha') },
    ],
    removals: [],
    ...over,
  }) as unknown as ServiceCaseView;
const card = (personId: string, inCare: boolean): RemovalChildCard => ({
  personId,
  child: person(personId, personId),
  safetyRecommendation: null,
  removalDate: inCare ? '2026-10-01T15:00:00.000Z' : null,
  removal: null,
  inCare,
  placement: null,
});

describe('child cards', () => {
  it('uses the view cards when the case view has them', () => {
    const cards = [card('c1', true)];
    expect(childCards(caseOf({ removalChildren: cards }))).toBe(cards);
  });

  it('builds a card per child from the removals for an older payload', () => {
    const c = caseOf({
      removals: [removal('r1', 'c1', 'in-care', { placements: [placement('pl1')] })],
    });
    const cards = childCards(c);
    expect(cards.map((x) => x.personId)).toEqual(['c1', 'c2']);
    expect(cards[0]).toMatchObject({ inCare: true, removalDate: '2026-10-01T15:00:00.000Z' });
    expect(cards[0]!.placement).toMatchObject({ id: 'pl1', providerName: 'SYN Home' });
    expect(cards[1]).toMatchObject({ inCare: false, removalDate: null, removal: null, placement: null });
  });
});

describe('the Removal Start Date Checklist pop-up (B4)', () => {
  // Increment 242: the server sends the start items in the table's order (v3, B4).
  const checks = [
    check('removal-recorded', true),
    check('start-legal-custody', true),
    check('start-under-18', false),
    check('start-citizenship', false, true),
    check('start-birth-date', true),
    check('start-checklist', false, true),
    check('unsafe-or-reason', false),
  ];

  it("lists the start items in the server's order and wording, then other blocking checks", () => {
    const items = checklistItems(checks);
    expect(items.map((i) => i.label)).toEqual([
      'server start-legal-custody',
      'server start-under-18',
      'server start-citizenship',
      'server start-birth-date',
      'server unsafe-or-reason',
    ]);
    expect(items.find((i) => i.key === 'start-under-18')).toMatchObject({
      met: false,
      detail: 'Fix start-under-18',
    });
  });

  it('passes only when every item is met or advice only', () => {
    expect(checklistPasses(checklistItems(checks))).toBe(false);
    const fixed = checks.map((c) =>
      c.key === 'start-under-18' || c.key === 'unsafe-or-reason' ? { ...c, met: true } : c,
    );
    expect(checklistPasses(checklistItems(fixed))).toBe(true);
  });

  it('keeps Send for approval for the checks outside the pop-up', () => {
    expect(blockedBeforeChecklist({ checks })).toBe(true);
    expect(blockedBeforeChecklist({ checks: checks.filter((c) => c.key !== 'unsafe-or-reason') })).toBe(
      false,
    );
  });
});

describe('choosing children', () => {
  it('pre-selects Judicial determination', () => {
    expect(DEFAULT_REMOVAL_TYPE).toBe('court-ordered');
  });

  it('ticks in card order and offers a placement only when every child is in care', () => {
    const cards = [card('c1', true), card('c2', false)];
    expect(ticked(cards, ['c2', 'c1']).map((c) => c.personId)).toEqual(['c1', 'c2']);
    expect(canCreatePlacement(ticked(cards, ['c1']))).toBe(true);
    expect(canCreatePlacement(ticked(cards, ['c1', 'c2']))).toBe(false);
    expect(canCreatePlacement([])).toBe(false);
  });

  it('lets a child with an open removal not be ticked for another', () => {
    const removals = [removal('r1', 'c1', 'submitted'), removal('r2', 'c2', 'ended')];
    expect(canStartRemoval(card('c1', false), removals)).toBe(false);
    expect(canStartRemoval(card('c2', false), removals)).toBe(true);
  });
});

describe('placement form helpers', () => {
  it('words the read-only rate category', () => {
    expect(rateCategoryText({ category: 'basic', label: 'Basic board rate', period: 'day' })).toBe(
      'Basic board rate (paid per day)',
    );
    expect(rateCategoryText({ category: 'tfc', label: 'Treatment rate', period: 'month' })).toBe(
      'Treatment rate (paid per month)',
    );
    expect(rateCategoryText(undefined)).toBe('No rate category for this placement structure');
    expect(rateCategoryText({ category: '', label: '', period: '' })).toBe(
      'No rate category for this placement structure',
    );
  });

  it('joins names and the two begin fields', () => {
    expect(namesText(['Avery'])).toBe('Avery');
    expect(namesText(['Avery', 'Riley', 'Sam'])).toBe('Avery, Riley and Sam');
    expect(dateTimeIso('', '10:00')).toBe('');
    expect(dateTimeIso('2026-10-02', '10:30')).toBe(new Date('2026-10-02T10:30').toISOString());
  });
});

describe('the child placement grid (OOH-D-33)', () => {
  it('holds the child placements and living arrangements, newest first', () => {
    const arrangement = {
      id: 'la1',
      version: 1,
      removalId: 'r1',
      childPersonId: 'c1',
      type: 'runaway',
      startAt: '2026-10-05T10:00:00.000Z',
      endAt: null,
      note: null,
      reportedAt: null,
      reportReference: null,
      status: 'submitted',
      statusLabel: 'Review',
      name: 'SYN Caregiver',
      address: '2 SYN Road',
    } as LivingArrangementView;
    const c = caseOf({
      removals: [
        removal('r1', 'c1', 'in-care', {
          placements: [
            placement('pl1', { endAt: '2026-10-04T10:00:00.000Z', status: 'ended', statusLabel: 'Ended' }),
            placement('pl2', { startAt: '2026-10-04T10:00:00.000Z', name: 'SYN Kin Home', address: null }),
          ],
        }),
        removal('r2', 'c2', 'in-care', { placements: [placement('pl3')] }),
      ],
      livingArrangements: [arrangement, { ...arrangement, id: 'la2', childPersonId: 'c2', removalId: 'r2' }],
    });
    const rows = placementGridRows(c, 'c1', {
      placement: (p) => `Placement ${p.id}`,
      arrangement: (a) => `Living arrangement ${a.type}`,
    });
    expect(rows.map((r) => [r.kind, r.id, r.type])).toEqual([
      ['living-arrangement', 'la1', 'Living arrangement runaway'],
      ['placement', 'pl2', 'Placement pl2'],
      ['placement', 'pl1', 'Placement pl1'],
    ]);
    expect(rows[1]).toMatchObject({ name: 'SYN Kin Home', address: '1 SYN Way', statusLabel: 'Approved' });
    expect(rows[0]).toMatchObject({ name: 'SYN Caregiver', address: '2 SYN Road', statusLabel: 'Review' });
    expect(rows[2]!.removal?.id).toBe('r1');
  });
});
