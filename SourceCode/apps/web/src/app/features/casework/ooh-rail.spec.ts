import { describe, expect, it } from 'vitest';
import type {
  OohChildRequirements,
  OohRequirementItem,
  OohSummaryView,
  OohTally,
} from '../../core/api/ooh-types';
import {
  checkItem,
  checkState,
  daysBetween,
  detailText,
  dueText,
  hasChildInCare,
  nextStepItems,
  railTiles,
  requirementSlices,
  tallyText,
  targetOf,
  timelineEntries,
} from './ooh-rail';

/** Synthetic data only (increment 244). */
const CHILD = 'SYN-0199c000-child-0001';
const OTHER = 'SYN-0199c000-child-0002';
const TODAY = '2026-11-05';
const date = (d: string) => `<${d}>`;
const TABS = new Set(['overview', 'removal', 'court', 'assessments', 'contacts', 'plan']);

const item = (over: Partial<OohRequirementItem>): OohRequirementItem => ({
  phase: 'entry',
  item: 'syn-item',
  label: 'SYN item',
  order: 1,
  link: 'case/assessments',
  status: 'due',
  dueOn: null,
  dueSoon: false,
  completedOn: null,
  evidence: null,
  recurrenceMonths: 0,
  detail: 'To do.',
  ...over,
});
const tally = (over: Partial<OohTally> = {}): OohTally => ({
  total: 0,
  done: 0,
  due: 0,
  overdue: 0,
  notApplicable: 0,
  notTracked: 0,
  noAccess: 0,
  ...over,
});
const child = (over: Partial<OohChildRequirements> = {}): OohChildRequirements => ({
  childPersonId: CHILD,
  child: null,
  removalId: 'SYN-removal-1',
  removalOn: '2026-10-01',
  inCare: true,
  placementOn: '2026-10-02',
  checklists: { entry: [], first60: [], ongoing: [], nextSteps: [] },
  tallies: { entry: tally(), first60: tally(), ongoing: tally(), nextSteps: tally() },
  ...over,
});
const view = (over: Partial<OohSummaryView> = {}): OohSummaryView => ({
  caseId: 'SYN-case-1',
  today: TODAY,
  table: { key: 'casework.ooh-requirements', version: 1 },
  sources: [],
  children: [child()],
  kpis: { children: [], nextHearing: null, nextDue: [], courtVisible: true },
  timeline: [],
  nextSteps: [],
  ...over,
});

describe('out-of-home rail mapping (increment 244)', () => {
  it('shows only while a child has a current removal', () => {
    expect(hasChildInCare(null)).toBe(false);
    expect(hasChildInCare({ removals: [] })).toBe(false);
    expect(hasChildInCare({ removals: [{ status: 'ended' }, { status: 'draft' }] })).toBe(false);
    for (const status of ['submitted', 'in-care', 'exit-requested'])
      expect(hasChildInCare({ removals: [{ status }] })).toBe(true);
  });

  it('counts days between calendar dates across months and years', () => {
    expect(daysBetween('2026-10-30', '2026-11-05')).toBe(6);
    expect(daysBetween('2026-11-05', '2026-11-05')).toBe(0);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-11-05', '2026-11-01')).toBe(-4);
  });

  it('maps every 233 status to a check state, with due soon from its window', () => {
    expect(checkState({ status: 'due', dueSoon: true })).toBe('due-soon');
    for (const s of ['done', 'due', 'overdue', 'not-applicable', 'not-tracked', 'no-access'] as const)
      expect(checkState({ status: s, dueSoon: false })).toBe(s);
  });

  it('words the due line from the server date: overdue, due, due today, next due, none', () => {
    expect(dueText(item({ status: 'overdue', dueOn: '2026-10-31' }), TODAY, date)).toBe(
      'Was due <2026-10-31> · 5 days overdue',
    );
    expect(dueText(item({ status: 'overdue', dueOn: '2026-11-04' }), TODAY, date)).toContain('1 day overdue');
    expect(dueText(item({ status: 'due', dueOn: '2026-11-08' }), TODAY, date)).toBe(
      'Due <2026-11-08> · in 3 days',
    );
    expect(dueText(item({ status: 'due', dueOn: TODAY }), TODAY, date)).toBe(`Due <${TODAY}> · today`);
    expect(dueText(item({ status: 'done', dueOn: '2026-12-01', recurrenceMonths: 1 }), TODAY, date)).toBe(
      'Next due <2026-12-01>',
    );
    expect(dueText(item({ status: 'done', dueOn: '2026-10-06' }), TODAY, date)).toBe('');
    expect(dueText(item({ status: 'due', dueOn: null }), TODAY, date)).toBe('');
    expect(dueText(item({ status: 'not-tracked', dueOn: null }), TODAY, date)).toBe('');
  });

  it('says what met an item, or honestly why it cannot be told', () => {
    expect(
      detailText(
        item({ status: 'done', evidence: { label: 'SYN petition', on: '2026-10-01', recordId: 'r1' } }),
        date,
      ),
    ).toBe('SYN petition · <2026-10-01>');
    expect(
      detailText(
        item({ status: 'done', evidence: { label: 'Citizenship', on: null, recordId: null } }),
        date,
      ),
    ).toBe('Citizenship');
    expect(detailText(item({ status: 'not-tracked', detail: 'Not tracked yet.' }), date)).toBe(
      'The product does not record this yet.',
    );
    expect(
      detailText(item({ status: 'no-access', detail: 'You do not have access to these records.' }), date),
    ).toBe('You do not have access to these records.');
    expect(detailText(item({ status: 'not-applicable', detail: 'Applies from age 5.' }), date)).toBe(
      'Applies from age 5.',
    );
    expect(
      detailText(item({ status: 'due', detail: 'Counts from the placement: no placement yet.' }), date),
    ).toBe('Counts from the placement: no placement yet.');
    expect(detailText(item({ status: 'due', detail: 'To do.' }), date)).toBe('');
    expect(
      detailText(item({ status: 'overdue', dueOn: '2026-10-31', detail: 'Was due by 2026-10-31.' }), date),
    ).toBe('');
  });

  it('links to a tab the viewer has, or to the child profile section; otherwise no link', () => {
    expect(targetOf('case/court', CHILD, TABS)).toEqual({ kind: 'tab', tab: 'court' });
    expect(targetOf('case/case-plan', CHILD, TABS)).toEqual({ kind: 'none' });
    expect(targetOf('case/signatures', CHILD, TABS)).toEqual({ kind: 'none' });
    expect(targetOf('person/health', CHILD, TABS)).toEqual({
      kind: 'person',
      link: ['/app/persons', CHILD],
      query: { section: 'health' },
    });
    expect(targetOf('person/profile', CHILD, TABS)).toMatchObject({ query: { section: 'overview' } });
    expect(targetOf('person/unknown', CHILD, TABS)).toEqual({ kind: 'none' });
  });

  it('builds a checklist row with its state, due line and link', () => {
    const row = checkItem(
      item({ status: 'overdue', dueOn: '2026-10-31', link: 'case/court', label: 'Court order' }),
      CHILD,
      TODAY,
      TABS,
      date,
    );
    expect(row).toMatchObject({
      label: 'Court order',
      met: false,
      state: 'overdue',
      due: 'Was due <2026-10-31> · 5 days overdue',
      key: 'tab:court',
    });
    const health = checkItem(item({ status: 'no-access', link: 'person/health' }), CHILD, TODAY, TABS, date);
    expect(health.state).toBe('no-access');
    expect(health.met).toBe(false);
    expect(health.link).toEqual(['/app/persons', CHILD]);
    expect(checkItem(item({ status: 'done' }), CHILD, TODAY, TABS, date).met).toBe(true);
  });

  it('writes the tally line without counting items that do not apply', () => {
    expect(
      tallyText(tally({ total: 15, done: 6, due: 4, overdue: 2, notApplicable: 2, notTracked: 1 })),
    ).toBe('6 of 13 done · 2 overdue · 1 not tracked yet');
    expect(tallyText(tally({ total: 3, done: 1, due: 1, noAccess: 1 }))).toBe('1 of 3 done · 1 no access');
  });

  it('sums the donut over the three checklists, with honest slices only when present', () => {
    const c = child({
      tallies: {
        entry: tally({ total: 4, done: 2, due: 1, notTracked: 1 }),
        first60: tally({ total: 2, overdue: 1, due: 1 }),
        ongoing: tally({ total: 1, done: 1 }),
        nextSteps: tally({ total: 6, due: 6 }),
      },
    });
    expect(requirementSlices(c).map((s) => [s.key, s.count])).toEqual([
      ['done', 3],
      ['due', 2],
      ['overdue', 1],
      ['not-tracked', 1],
    ]);
  });

  it('fills the five tiles from the KPIs, and says no access for court figures', () => {
    const v = view({
      kpis: {
        children: [
          {
            childPersonId: CHILD,
            daysInCare: 35,
            currentPlacement: {
              kind: 'placement',
              name: 'SYN Foster Home',
              detail: 'Family foster home',
              startOn: '2026-10-02',
              recordId: 'p1',
            },
            legalStatus: {
              label: 'Agency',
              detail: 'SYN County agency',
              fromOn: '2026-10-01',
              recordId: 'c1',
            },
          },
        ],
        nextHearing: { on: '2026-11-20', label: 'Adjudication', childPersonId: OTHER, recordId: 'h1' },
        nextDue: [
          {
            ...item({ status: 'overdue', dueOn: '2026-10-31', label: 'Court order', link: 'case/court' }),
            childPersonId: CHILD,
          },
        ],
        courtVisible: true,
      },
    });
    const tiles = railTiles(v, child(), TABS, date, (id) => (id === OTHER ? 'SYN Other' : 'SYN Child'));
    expect(tiles.map((t) => t.key)).toEqual(['days', 'placement', 'legal', 'hearing', 'next-due']);
    expect(tiles[0]).toMatchObject({ value: '35', context: 'Removed <2026-10-01>', tab: 'removal' });
    expect(tiles[1]).toMatchObject({
      value: 'SYN Foster Home',
      context: 'Placement · Family foster home · since <2026-10-02>',
    });
    expect(tiles[2]).toMatchObject({
      value: 'Agency',
      context: 'SYN County agency · since <2026-10-01>',
      tab: 'court',
    });
    expect(tiles[3]).toMatchObject({ value: '<2026-11-20>', context: 'Adjudication · SYN Other' });
    expect(tiles[4]).toMatchObject({
      value: '<2026-10-31>',
      context: 'Court order · overdue',
      tone: 'error',
      tab: 'court',
    });

    const blind = railTiles(
      view({ kpis: { children: [], nextHearing: null, nextDue: [], courtVisible: false } }),
      child({ inCare: false }),
      TABS,
      date,
      () => 'SYN Child',
    );
    expect(blind[0]).toMatchObject({ value: '—', context: 'Removal waiting for approval' });
    expect(blind[1]).toMatchObject({ value: 'None', context: 'No current placement or living arrangement' });
    expect(blind[2]).toMatchObject({ value: 'No access', tab: null });
    expect(blind[3]).toMatchObject({ value: 'No access', tab: null });
    expect(blind[4]).toMatchObject({ value: 'None', context: 'Nothing due with a date' });
  });

  it('opens the child Health record from Next due when the item lives there (demo validation video 15)', () => {
    const v = view({
      kpis: {
        children: [],
        nextHearing: null,
        nextDue: [
          {
            ...item({ status: 'due', dueOn: '2026-11-11', label: '5-day physical', link: 'person/health' }),
            childPersonId: CHILD,
          },
        ],
        courtVisible: true,
      },
    });
    const next = railTiles(v, child(), TABS, date, () => 'SYN Child')[4];
    expect(next).toMatchObject({
      tab: null,
      person: { link: ['/app/persons', CHILD], query: { section: 'health' } },
    });
  });

  it("lists one child's next steps with their source and the item's due-soon window", () => {
    const c = child({
      checklists: {
        entry: [],
        first60: [item({ phase: 'first-60', item: 'cans', dueOn: '2026-11-07', dueSoon: true })],
        ongoing: [],
        nextSteps: [item({ phase: 'next-step', item: 'transport', dueOn: '2026-11-20' })],
      },
    });
    const rows = nextStepItems(
      [
        {
          childPersonId: CHILD,
          source: 'placement',
          phase: 'next-step',
          item: 'transport',
          label: 'Transportation plan',
          link: 'case/removal',
          status: 'due',
          dueOn: '2026-11-20',
        },
        {
          childPersonId: CHILD,
          source: 'checklist',
          phase: 'first-60',
          item: 'cans',
          label: 'CANS out-of-home',
          link: 'case/assessments',
          status: 'due',
          dueOn: '2026-11-07',
        },
        {
          childPersonId: OTHER,
          source: 'checklist',
          phase: 'entry',
          item: 'x',
          label: 'SYN other child item',
          link: 'case/removal',
          status: 'due',
          dueOn: null,
        },
      ],
      c,
      TODAY,
      TABS,
      date,
    );
    expect(rows.map((r) => [r.label, r.detail, r.state])).toEqual([
      ['Transportation plan', 'Placement next step', 'due'],
      ['CANS out-of-home', 'First 60 days', 'due-soon'],
    ]);
  });

  it("draws the child's placement, custody and court events with calendar dates", () => {
    const rows = timelineEntries(
      [
        {
          kind: 'hearing',
          childPersonId: null,
          on: '2026-11-20',
          until: null,
          label: 'Adjudication',
          detail: null,
          status: 'scheduled',
          recordId: 'h1',
        },
        {
          kind: 'placement',
          childPersonId: CHILD,
          on: '2026-10-02',
          until: null,
          label: 'SYN Foster Home',
          detail: 'Family foster home',
          status: null,
          recordId: 'p1',
        },
        {
          kind: 'custody',
          childPersonId: CHILD,
          on: '2026-10-01',
          until: '2026-10-31',
          label: 'Agency',
          detail: null,
          status: null,
          recordId: 'c1',
        },
        {
          kind: 'removal',
          childPersonId: OTHER,
          on: '2026-10-01',
          until: null,
          label: 'Removal',
          detail: null,
          status: null,
          recordId: 'r2',
        },
        {
          kind: 'order',
          childPersonId: CHILD,
          on: null,
          until: null,
          label: 'Undated order',
          detail: null,
          status: null,
          recordId: 'o1',
        },
      ],
      CHILD,
      date,
    );
    expect(rows.map((r) => [r.at, r.title, r.detail])).toEqual([
      ['2026-11-20', 'Adjudication', 'Court · Scheduled'],
      ['2026-10-02', 'SYN Foster Home', 'Placement · Family foster home'],
      ['2026-10-01', 'Agency', 'Legal custody · until <2026-10-31>'],
    ]);
  });
});
