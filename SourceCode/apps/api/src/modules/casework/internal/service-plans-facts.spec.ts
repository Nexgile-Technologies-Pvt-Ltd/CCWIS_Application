import { describe, expect, it } from 'vitest';
import {
  documentsOf,
  groupSeries,
  isClosedPlan,
  mayClosePlan,
  mayDeletePlan,
  planHistory,
  planProgress,
  seriesKey,
  versionsOfSeries,
  type VersionFacts,
} from './service-plans-facts.js';

const CASE = 'case-1';
const v = (id: string, versionNo: number, over: Partial<VersionFacts> = {}): VersionFacts => ({
  id,
  caseId: CASE,
  seriesId: CASE,
  versionNo,
  status: 'approved',
  name: 'SYN Family Service Plan',
  startOn: '2026-01-01',
  endOn: '2026-06-30',
  decidedAt: null,
  submittedAt: null,
  createdAt: new Date('2026-01-01T12:00:00Z'),
  ...over,
});

/** Increment 236 (spec part B, B12; Q-A12): several service plans per case. */
describe('service plans of a case', () => {
  it('keys a version by its plan, the case for versions from before 236', () => {
    expect(seriesKey({ seriesId: null, caseId: CASE })).toBe(CASE);
    expect(seriesKey({ seriesId: 'p2', caseId: CASE })).toBe('p2');
  });

  it('groups versions by plan, newest plan first', () => {
    const versions = [v('b2', 4, { seriesId: 'p2' }), v('a2', 3), v('b1', 2, { seriesId: 'p2' }), v('a1', 1)];
    expect(groupSeries(versions).map((g) => g.map((x) => x.id))).toEqual([
      ['b2', 'b1'],
      ['a2', 'a1'],
    ]);
    expect(versionsOfSeries(versions, CASE).map((x) => x.id)).toEqual(['a2', 'a1']);
  });

  it('gives the goal progress % and the counts by status (plan card)', () => {
    const goal = (status: string | null) => ({ kind: 'goal', status });
    expect(
      planProgress([
        goal('achieved'),
        goal('not-achieved'),
        goal(null),
        goal('achieved'),
        { kind: 'action', status: 'achieved' },
      ]),
    ).toEqual({ total: 4, achieved: 2, notAchieved: 1, inProgress: 1, percent: 50 });
    expect(planProgress([])).toEqual({ total: 0, achieved: 0, notAchieved: 0, inProgress: 0, percent: 0 });
    expect(planProgress([goal('achieved'), goal('in-progress'), goal('in-progress')]).percent).toBe(33);
  });

  it('deletes only a plan none of whose versions went to the supervisor', () => {
    expect(mayDeletePlan([{ status: 'draft', submittedAt: null }])).toBe(true);
    expect(mayDeletePlan([{ status: 'returned', submittedAt: new Date() }])).toBe(false);
    expect(
      mayDeletePlan([
        { status: 'draft', submittedAt: null },
        { status: 'approved', submittedAt: new Date() },
      ]),
    ).toBe(false);
  });

  it('calls a plan closed when its latest version is approved and its end date is reached', () => {
    expect(isClosedPlan([v('a', 1)], '2026-07-01')).toBe(true);
    expect(isClosedPlan([v('a', 1)], '2026-06-30')).toBe(true);
    expect(isClosedPlan([v('a', 1)], '2026-06-29')).toBe(false);
    expect(isClosedPlan([v('b', 2, { status: 'draft' }), v('a', 1)], '2027-01-01')).toBe(false);
    expect(isClosedPlan([], '2027-01-01')).toBe(false);
  });

  // Demo validation video 3 (C-296, D-28): Close Plan next to Delete and Import.
  it('closes only an approved plan that is still running', () => {
    expect(mayClosePlan([v('a', 1)], '2026-03-01')).toBe(true);
    expect(mayClosePlan([v('a', 1)], '2026-06-30')).toBe(false);
    expect(mayClosePlan([v('b', 2, { status: 'draft' }), v('a', 1)], '2026-03-01')).toBe(false);
    expect(mayClosePlan([v('a', 1, { status: 'submitted' })], '2026-03-01')).toBe(false);
    expect(mayClosePlan([], '2026-03-01')).toBe(false);
  });

  it('reads the documents output, ignoring unknown values', () => {
    expect(documentsOf('in-home,out-of-home')).toEqual(['in-home', 'out-of-home']);
    expect(documentsOf('in-home, other')).toEqual(['in-home']);
    expect(documentsOf(undefined)).toEqual([]);
  });

  it('builds the plan History from the case audit, newest first, this plan only', () => {
    const history = planHistory(
      [
        {
          at: '2026-01-01T10:00:00Z',
          action: 'casework.plan-version-started',
          actorId: 'u1',
          detail: { planId: 'a1' },
        },
        {
          at: '2026-01-02T10:00:00Z',
          action: 'casework.plan-item-added',
          actorId: 'u1',
          detail: { planId: 'a1', kind: 'goal' },
        },
        {
          at: '2026-01-03T10:00:00Z',
          action: 'casework.plan-item-added',
          actorId: 'u1',
          detail: { planId: 'other' },
        },
        {
          at: '2026-01-04T10:00:00Z',
          action: 'casework.contact-added',
          actorId: 'u1',
          detail: { planId: 'a1' },
        },
        {
          at: '2026-01-05T10:00:00Z',
          action: 'casework.plan-returned',
          actorId: 'u2',
          detail: { planId: 'a1', note: 'SYN: add the school goal' },
        },
      ],
      [{ id: 'a1', versionNo: 1 }],
      { u1: 'SYN Worker', u2: 'SYN Supervisor' },
    );
    expect(history).toEqual([
      {
        at: '2026-01-05T10:00:00Z',
        action: 'casework.plan-returned',
        label: 'Rejected',
        versionNo: 1,
        by: 'SYN Supervisor',
        note: 'SYN: add the school goal',
      },
      {
        at: '2026-01-02T10:00:00Z',
        action: 'casework.plan-item-added',
        label: 'Added: goal',
        versionNo: 1,
        by: 'SYN Worker',
        note: null,
      },
      {
        at: '2026-01-01T10:00:00Z',
        action: 'casework.plan-version-started',
        label: 'Version created',
        versionNo: 1,
        by: 'SYN Worker',
        note: null,
      },
    ]);
  });
});
