import type { OutOfHomeHistory } from '../../core/api/person-card-types';
import type { PersonProfile } from '../../core/api/person-types';
import { personIdOf } from '../../shared/person-id';
import type { ProfileTimelineEvent } from './profile-menu';

export type RailEvent = ProfileTimelineEvent & { readonly category?: string };

/** The person's own events: record created, substance-exposed newborn changes, death. */
export function personEvents(p: PersonProfile): RailEvent[] {
  return [
    {
      at: p.createdAt,
      title: 'Person record created',
      detail: `Person ID ${personIdOf(p)}`,
      category: 'Person',
      icon: 'person',
      tone: 'info',
    },
    ...(p.senHistory ?? []).map((h): RailEvent => ({
      at: h.on,
      title: h.value ? 'Marked substance-exposed newborn' : 'Substance-exposed newborn cleared',
      detail: h.by,
      category: 'Person',
      icon: 'flag',
      tone: h.value ? 'warning' : 'neutral',
    })),
    ...(p.deathDate
      ? [
          {
            at: p.deathDate,
            title: 'Date of death',
            detail: '',
            category: 'Person',
            icon: 'event',
            tone: 'neutral' as const,
          },
        ]
      : []),
  ];
}

/**
 * Removals and placements (increment 213's out-of-home history: only the cases the viewer may read):
 * each removal, its exit, and each placement start.
 */
export function outOfHomeEvents(
  h: OutOfHomeHistory | null,
  label: (table: string, key: string) => string,
): RailEvent[] {
  if (!h) return [];
  return [
    ...h.removals.flatMap((r): RailEvent[] => [
      {
        at: r.removedAt,
        title: 'Removal',
        detail: `Case ${r.caseNumber}`,
        category: 'Out-of-home care',
        icon: 'directions_walk',
        tone: 'warning',
      },
      ...(r.exitAt
        ? [
            {
              at: r.exitAt,
              title: 'Exited care',
              detail: r.exitReason ? label('discharge-reason', r.exitReason) : `Case ${r.caseNumber}`,
              category: 'Out-of-home care',
              icon: 'event',
              tone: 'neutral' as const,
            },
          ]
        : []),
    ]),
    ...h.placements.map((p): RailEvent => ({
      at: p.startAt,
      title: 'Placement',
      detail: [p.providerName, `Case ${p.caseNumber}`].filter(Boolean).join(' · '),
      category: 'Out-of-home care',
      icon: 'hotel',
      tone: 'info',
    })),
  ];
}
