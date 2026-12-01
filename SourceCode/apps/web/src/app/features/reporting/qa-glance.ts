import type { StripItem, TimelineEntry, WidgetAlert, WidgetPerson } from '@ccwis/design/angular';
import type { CycleView, ReviewView } from './qa-types';

const APPROVED = ['approved', 'completed'];

/**
 * Increment 196: the right rails of a QA review and of a QA review cycle, from the view each page
 * already loads. Counts, people and dates only; no server behaviour.
 */
export function reviewFigures(r: ReviewView): StripItem[] {
  const ratings = Object.values(r.outcomeRatings ?? {});
  const strengths = ratings.reduce((n, o) => n + o.strengths, 0);
  const improve = ratings.reduce((n, o) => n + o.needsImprovement, 0);
  const notApplicable = r.items.filter((i) => !i.applicable).length;
  return [
    {
      key: 'items',
      label: 'Items',
      value: r.items.length,
      tone: 'neutral',
      icon: 'checklist',
      hint: notApplicable ? `${notApplicable} do not apply` : undefined,
    },
    ...(r.outcomeRatings
      ? [
          { key: 'str', label: 'Strengths', value: strengths, tone: 'success' as const, icon: 'thumb_up' },
          {
            key: 'ani',
            label: 'Needing improvement',
            value: improve,
            tone: improve ? ('warning' as const) : ('neutral' as const),
            icon: 'trending_up',
          },
        ]
      : []),
  ];
}

export function reviewAlerts(r: ReviewView): WidgetAlert[] {
  return [
    ...(r.status === 'returned'
      ? [{ key: 'ret', tone: 'warning' as const, title: 'Changes asked for', icon: 'undo' }]
      : []),
    ...(r.canDecide
      ? [{ key: 'decide', tone: 'info' as const, title: 'Your decision is needed', icon: 'gavel' }]
      : []),
    ...(r.reviewerName
      ? []
      : [{ key: 'none', tone: 'warning' as const, title: 'No reviewer yet', icon: 'person_off' }]),
  ];
}

export function reviewPeople(r: ReviewView): WidgetPerson[] {
  return [
    ...(r.reviewerName ? [{ id: 'rv', name: r.reviewerName, roles: ['QA reviewer'] }] : []),
    ...(r.decidedByName ? [{ id: 'dc', name: r.decidedByName, roles: ['QA supervisor'] }] : []),
  ];
}

export function cycleFigures(c: CycleView): StripItem[] {
  const count = (s: string) => c.reviews.filter((r) => r.status === s).length;
  const approved = c.reviews.filter((r) => APPROVED.includes(r.status)).length;
  const unassigned = c.reviews.filter((r) => !r.reviewerId).length;
  return [
    {
      key: 'qr-h',
      label: 'Approved',
      value: `${approved} of ${c.reviews.length}`,
      tone: c.reviews.length && approved === c.reviews.length ? 'success' : 'info',
      icon: 'task_alt',
      action: true,
    },
    {
      key: 'wait',
      label: 'Awaiting approval',
      value: count('submitted'),
      tone: count('submitted') ? 'warning' : 'neutral',
      icon: 'hourglass_empty',
    },
    {
      key: 'ret',
      label: 'Sent back',
      value: count('returned'),
      tone: count('returned') ? 'warning' : 'neutral',
      icon: 'undo',
    },
    {
      key: 'none',
      label: 'Without reviewer',
      value: unassigned,
      tone: unassigned ? 'warning' : 'success',
      icon: 'person_off',
    },
  ];
}

export function cycleAlerts(c: CycleView): WidgetAlert[] {
  const unassigned = c.reviews.filter((r) => !r.reviewerId).length;
  const approved = c.reviews.filter((r) => APPROVED.includes(r.status)).length;
  return [
    ...(c.status === 'configured'
      ? [{ key: 'draw', tone: 'info' as const, title: 'Sample not drawn yet', icon: 'casino' }]
      : []),
    ...(c.status === 'sampled' && unassigned
      ? [
          {
            key: 'none',
            tone: 'warning' as const,
            title: `${unassigned} sampled ${unassigned === 1 ? 'case needs' : 'cases need'} a reviewer`,
            icon: 'person_off',
          },
        ]
      : []),
    ...(c.status === 'sampled' && c.reviews.length && approved === c.reviews.length
      ? [{ key: 'close', tone: 'success' as const, title: 'Every review approved: ready to close' }]
      : []),
  ];
}

/** The cycle's reviewers with how many sampled cases each holds. */
export function cycleReviewers(c: CycleView): WidgetPerson[] {
  const by = new Map<string, { name: string; n: number }>();
  for (const r of c.reviews) {
    if (!r.reviewerId || !r.reviewerName) continue;
    const e = by.get(r.reviewerId) ?? { name: r.reviewerName, n: 0 };
    by.set(r.reviewerId, { ...e, n: e.n + 1 });
  }
  return [...by].map(([id, e]) => ({
    id,
    name: e.name,
    roles: [`${e.n} ${e.n === 1 ? 'sampled case' : 'sampled cases'}`],
  }));
}

/** Review assignments, submissions and approvals of the cycle, newest first in the timeline. */
export function cycleActivity(c: CycleView): TimelineEntry[] {
  return c.reviews.flatMap((r) =>
    [
      ...(r.assignedAt
        ? [{ at: r.assignedAt, title: 'Reviewer assigned', icon: 'person_add', tone: 'info' as const }]
        : []),
      ...(r.submittedAt
        ? [{ at: r.submittedAt, title: 'Review sent for approval', icon: 'send', tone: 'info' as const }]
        : []),
      ...(r.completedAt
        ? [{ at: r.completedAt, title: 'Review approved', icon: 'task_alt', tone: 'success' as const }]
        : []),
    ].map((e) => ({ ...e, detail: `Sampled case ${r.caseNumber}`, category: 'Review' })),
  );
}
