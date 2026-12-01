import { evaluate } from '@ccwis/engine-rules';
import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { providesAny, type OohFact } from './ooh-fact-port.js';
import {
  addDays,
  addMonths,
  ageAt,
  dayNumber,
  daysBetween,
  evaluateChecklist,
  evaluateItem,
  fromDayNumber,
  nearestDue,
  OOH_PHASE_KEYS,
  type OohChildDates,
  type OohFactAvailability,
  type OohPhaseKey,
  type OohRequirementRow,
  parseRows,
  tally,
} from './ooh-requirements.js';

const CHILD = 'syn-child-1';
const OOH_REQUIREMENTS = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.ooh-requirements')!;
const rows = (phase: OohPhaseKey) => parseRows(phase, evaluate(OOH_REQUIREMENTS, { phase }).outputs);
const row = (phase: OohPhaseKey, item: string) => rows(phase).find((r) => r.item === item)!;
const child = (over: Partial<OohChildDates> = {}): OohChildDates => ({
  childPersonId: CHILD,
  birthDate: '2016-03-10',
  removalOn: '2026-10-01',
  placementOn: '2026-10-02',
  today: '2026-11-05',
  ...over,
});
/** Today's sources: everything but the case plan, the transition plan and the health exams. */
const TODAY_SOURCES = providesAny([
  'assessment',
  'person',
  'court',
  'removal',
  'casework',
  'contact',
  'documents',
]);
const all: OohFactAvailability = { tracked: TODAY_SOURCES, visible: () => true };
const fact = (f: string, on: string | null, over: Partial<OohFact> = {}): OohFact => ({
  fact: f,
  childPersonId: CHILD,
  on,
  label: f,
  recordId: `rec-${f}`,
  ...over,
});
const item = (phase: OohPhaseKey, key: string, facts: OohFact[], c = child(), a = all) =>
  evaluateItem(row(phase, key), facts, c, a);

describe('day arithmetic', () => {
  it('round-trips day numbers and counts days', () => {
    for (const d of ['1970-01-01', '2000-02-29', '2026-11-05', '2099-12-31'])
      expect(fromDayNumber(dayNumber(d))).toBe(d);
    expect(dayNumber('1970-01-01')).toBe(0);
    expect(addDays('2026-12-30', 5)).toBe('2027-01-04');
    expect(daysBetween('2026-10-01', '2026-11-30')).toBe(60);
  });

  it('adds months, keeping the month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-10-01', 6)).toBe('2027-04-01');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2012-11-05', 168)).toBe('2026-11-05');
  });

  it('ages in whole years', () => {
    expect(ageAt('2012-11-05', '2026-11-04')).toBe(13);
    expect(ageAt('2012-11-05', '2026-11-05')).toBe(14);
  });
});

describe('parseRows', () => {
  it('types every phase of the product table, in order', () => {
    for (const p of OOH_PHASE_KEYS) {
      const r = rows(p);
      expect(r.length).toBeGreaterThan(0);
      expect(r.map((x) => x.order)).toEqual([...r.map((x) => x.order)].sort((a, b) => a - b));
      expect(r.every((x) => x.phase === p)).toBe(true);
    }
  });

  it('drops a row with no item or fact (an agency row left half-filled)', () => {
    expect(parseRows('entry', [{ item: 'x' }, { item: 'y', fact: 'court.order' }])).toHaveLength(1);
  });
});

describe('evaluateItem: once items', () => {
  it('done from a matching record about the child, with its evidence', () => {
    const i = item('entry', 'petition', [fact('court.petition', '2026-09-30')]);
    expect(i).toMatchObject({
      status: 'done',
      completedOn: '2026-09-30',
      evidence: { label: 'court.petition', on: '2026-09-30', recordId: 'rec-court.petition' },
      link: 'case/court',
    });
  });

  it('a record about another child does not count; a case-wide one counts for every child', () => {
    expect(
      item('entry', 'petition', [fact('court.petition', '2026-10-01', { childPersonId: 'other' })]).status,
    ).toBe('due');
    expect(
      item('first-60', 'social-history', [
        fact('casework.social-history', '2026-10-20', { childPersonId: null }),
      ]).status,
    ).toBe('done');
  });

  it('count from the anchor: a record before the removal does not meet a first-60 item', () => {
    expect(item('first-60', 'permanency-plan', [fact('casework.permanency-plan', '2026-09-01')]).status).toBe(
      'due',
    );
    expect(item('first-60', 'permanency-plan', [fact('casework.permanency-plan', '2026-10-01')]).status).toBe(
      'done',
    );
  });

  it('a future-dated record does not count yet', () => {
    expect(item('entry', 'petition', [fact('court.petition', '2026-12-01')]).status).toBe('due');
  });

  it('first 60 days: due 60 days after the removal, due soon in the last 14, then overdue', () => {
    expect(item('first-60', 'service-plan', [], child({ today: '2026-11-05' }))).toMatchObject({
      status: 'due',
      dueOn: '2026-11-30',
      dueSoon: false,
      detail: 'Due by 2026-11-30.',
    });
    expect(item('first-60', 'service-plan', [], child({ today: '2026-11-20' }))).toMatchObject({
      status: 'due',
      dueSoon: true,
    });
    expect(item('first-60', 'service-plan', [], child({ today: '2026-12-01' }))).toMatchObject({
      status: 'overdue',
      detail: 'Was due by 2026-11-30.',
    });
  });

  it('adjudication is due 30 days after the removal; a hearing of another type does not meet it', () => {
    const held = fact('court.hearing-held.shelter', '2026-10-02');
    expect(item('first-60', 'adjudication', [held])).toMatchObject({
      status: 'overdue',
      dueOn: '2026-10-31',
    });
    expect(
      item('first-60', 'adjudication', [fact('court.hearing-held.adjudicatory', '2026-10-25')]).status,
    ).toBe('done');
    // Entry "hearing details" takes any held hearing (a sub-key).
    expect(item('entry', 'hearing', [held]).status).toBe('done');
  });

  it('entry items without a time frame are to do, never overdue', () => {
    expect(item('entry', 'citizenship', [], child({ today: '2030-01-01' }))).toMatchObject({
      status: 'due',
      dueOn: null,
      detail: 'To do.',
    });
    // Citizenship has no date: an undated fact meets it.
    expect(item('entry', 'citizenship', [fact('person.citizenship', null)])).toMatchObject({
      status: 'done',
      completedOn: null,
      detail: 'Recorded.',
    });
  });

  it('either alternative meets the placement item', () => {
    expect(item('entry', 'placement', [fact('removal.living-arrangement', '2026-10-02')]).status).toBe(
      'done',
    );
    expect(item('entry', 'placement', [fact('removal.placement', '2026-10-02')]).status).toBe('done');
  });

  it('placement anchor: waits for a placement; counts records from its start', () => {
    expect(item('entry', 'safety-assessment', [], child({ placementOn: null }))).toMatchObject({
      status: 'due',
      dueOn: null,
      detail: 'Counts from the placement: no placement yet.',
    });
    const before = fact('assessment.safe-c-ohp', '2026-10-01');
    expect(item('entry', 'safety-assessment', [before]).status).toBe('due');
    expect(item('entry', 'safety-assessment', [fact('assessment.safe-c-ohp', '2026-10-03')]).status).toBe(
      'done',
    );
  });
});

describe('evaluateItem: conditions, untracked and hidden sources', () => {
  it('school-age items do not apply to an infant, or without a date of birth', () => {
    expect(item('entry', 'new-school', [], child({ birthDate: '2025-06-01' }))).toMatchObject({
      status: 'not-applicable',
      detail: 'Applies from age 5.',
    });
    expect(item('entry', 'new-school', [], child({ birthDate: null })).status).toBe('not-applicable');
    expect(item('entry', 'new-school', []).status).toBe('due');
  });

  it('the 5-day physical, exams, case plan and transition plan are not tracked yet', () => {
    expect(item('entry', 'physical-5-day', [fact('health.exam-5-day', '2026-10-03')])).toMatchObject({
      status: 'not-tracked',
      dueOn: null,
      detail: 'Not tracked yet.',
    });
    for (const k of ['case-plan', 'medical-exam', 'dental-exam', 'vision-exam'])
      expect(item('first-60', k, [], child({ today: '2027-06-01' })).status).toBe('not-tracked');
    expect(item('ongoing', 'transition-plan', [], child({ birthDate: '2010-01-01' })).status).toBe(
      'not-tracked',
    );
  });

  it('a source registered later (the case plan) makes its items count', () => {
    const later: OohFactAvailability = {
      tracked: (f) => TODAY_SOURCES(f) || providesAny(['case-plan'])(f),
      visible: () => true,
    };
    expect(item('first-60', 'case-plan', [], child(), later)).toMatchObject({
      status: 'due',
      dueOn: '2026-11-30',
    });
  });

  it('a source the viewer may not read shows no access, never done or overdue', () => {
    const hidden: OohFactAvailability = { tracked: TODAY_SOURCES, visible: (f) => !f.startsWith('court') };
    expect(item('first-60', 'adjudication', [], child({ today: '2027-01-01' }), hidden)).toMatchObject({
      status: 'no-access',
      dueOn: null,
    });
  });

  it('the transition plan counts from the 14th birthday when that is after the removal', () => {
    const plan: OohFactAvailability = {
      tracked: (f) => TODAY_SOURCES(f) || f.startsWith('transition-plan'),
      visible: () => true,
    };
    const youth = child({ birthDate: '2012-11-05', today: '2026-11-05' });
    // No time frame in the table: to do, with no due date.
    expect(item('ongoing', 'transition-plan', [], youth, plan)).toMatchObject({ status: 'due', dueOn: null });
    const before14 = fact('transition-plan.approved', '2026-10-15');
    expect(item('ongoing', 'transition-plan', [before14], youth, plan).status).toBe('due');
    expect(item('ongoing', 'transition-plan', [], child({ birthDate: '2013-01-01' }), plan).status).toBe(
      'not-applicable',
    );
  });
});

describe('evaluateItem: recurring items', () => {
  it('monthly visit: first due a month after the removal; done until the window before the next', () => {
    expect(item('ongoing', 'caseworker-visit', [], child({ today: '2026-10-20' }))).toMatchObject({
      status: 'due',
      dueOn: '2026-11-01',
    });
    expect(item('ongoing', 'caseworker-visit', [], child({ today: '2026-11-05' }))).toMatchObject({
      status: 'overdue',
      dueOn: '2026-11-01',
    });
    const visit = fact('contact.caseworker-visit', '2026-11-03');
    expect(item('ongoing', 'caseworker-visit', [visit])).toMatchObject({
      status: 'done',
      dueOn: '2026-12-03',
      completedOn: '2026-11-03',
      detail: 'Recorded on 2026-11-03; next due by 2026-12-03.',
    });
    expect(item('ongoing', 'caseworker-visit', [visit], child({ today: '2026-11-28' }))).toMatchObject({
      status: 'due',
      dueSoon: true,
    });
  });

  it('six-monthly: the latest record sets the next due date', () => {
    const facts = [fact('assessment.cans-ohp', '2026-10-10'), fact('assessment.cans-ohp', '2027-04-01')];
    expect(item('ongoing', 'cans-6-month', facts, child({ today: '2027-04-02' }))).toMatchObject({
      status: 'done',
      dueOn: '2027-10-01',
    });
    expect(item('ongoing', 'service-plan-review', [], child({ today: '2027-04-02' }))).toMatchObject({
      status: 'overdue',
      dueOn: '2027-04-01',
    });
  });

  it('throughout items (documents) are met by any record, dated or not', () => {
    expect(item('ongoing', 'documents', [fact('documents.case', null, { childPersonId: null })]).status).toBe(
      'done',
    );
    expect(item('ongoing', 'documents', [])).toMatchObject({ status: 'due', dueOn: null });
  });
});

describe('checklists', () => {
  it('evaluates a phase, tallies it and finds the nearest due items', () => {
    const items = evaluateChecklist(
      rows('first-60'),
      [fact('casework.permanency-plan', '2026-10-05')],
      child(),
      all,
    );
    expect(tally(items)).toMatchObject({ total: 12, done: 1, notTracked: 4 });
    const open = nearestDue(
      items.map((i) => ({ ...i, childPersonId: CHILD })),
      3,
    );
    expect(open.map((i) => i.item)).toEqual(['adjudication', 'disposition', 'cans']);
    expect(open[0]!.status).toBe('overdue');
  });

  it('every product row evaluates for a child with no records without throwing', () => {
    for (const p of OOH_PHASE_KEYS)
      for (const r of rows(p) as OohRequirementRow[])
        expect(['due', 'overdue', 'not-applicable', 'not-tracked']).toContain(
          evaluateItem(r, [], child(), all).status,
        );
  });
});
