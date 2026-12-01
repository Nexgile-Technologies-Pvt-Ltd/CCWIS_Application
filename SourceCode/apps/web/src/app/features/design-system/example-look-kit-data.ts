import type {
  DonutSlice,
  GlanceDay,
  KpiRowTile,
  MetaItem,
  PriorityAlert,
  QueueGroup,
  QueueRowView,
  RecentItem,
  SectionMenuGroup,
  StatusTile,
  UsefulLink,
} from '@ccwis/design/angular';

/**
 * Increment 251 (look kit, docs/design/look-kit.md): synthetic data for the design-system page's
 * look kit examples. Synthetic only: SYN names and ids, example.org links.
 */

export const KIT_TILES: KpiRowTile[] = [
  {
    key: 'overdue',
    label: 'Overdue items',
    value: 3,
    hint: 'Act on these first',
    tone: 'danger',
    icon: 'warning',
  },
  {
    key: 'today',
    label: 'Due today',
    value: 1,
    hint: 'Before the end of today',
    tone: 'warning',
    icon: 'calendar_today',
  },
  {
    key: 'waiting',
    label: 'Waiting for approval',
    value: 2,
    hint: 'Submitted by you',
    tone: 'info',
    icon: 'hourglass_empty',
  },
  {
    key: 'mine',
    label: 'My records',
    value: 12,
    hint: 'Records you created',
    tone: 'success',
    icon: 'folder',
  },
];

export const KIT_FIGURES: KpiRowTile[] = [
  { key: 'late', label: 'Decision past due', value: 0, tone: 'success', icon: 'check_circle' },
  { key: 'prior', label: 'Have prior records', value: 4, tone: 'neutral', icon: 'history' },
];

export const KIT_STATUS: StatusTile[] = [
  { key: 'draft', label: 'Drafts', count: 7, hint: 'Still being recorded', tone: 'neutral', icon: 'edit' },
  {
    key: 'waiting',
    label: 'Waiting',
    count: 2,
    hint: 'With the supervisor',
    tone: 'info',
    icon: 'hourglass_empty',
  },
  { key: 'returned', label: 'Returned', count: 1, hint: 'Changes asked for', tone: 'warning', icon: 'error' },
  {
    key: 'done',
    label: 'Approved',
    count: 3,
    hint: 'Decision recorded',
    tone: 'success',
    icon: 'check_circle',
  },
];

/** One synthetic work item. */
export interface KitItem {
  readonly id: string;
  readonly title: string;
  readonly days: number;
  readonly done: boolean;
}

export const KIT_ITEMS: KitItem[] = Array.from({ length: 14 }, (_, i) => ({
  id: `SYN-REC-${String(101 + i).padStart(4, '0')}`,
  title: i % 3 === 0 ? 'Review the record' : 'Submit the record for approval',
  days: i - 2,
  done: i === 13,
}));

export const KIT_GROUPS: QueueGroup<KitItem>[] = [
  { key: 'overdue', label: 'Overdue', tone: 'danger', icon: 'warning', match: (r) => r.days < 0 },
  { key: 'coming', label: 'Coming up', tone: 'info', icon: 'schedule', match: (r) => r.days >= 0 },
];

/** How a synthetic item reads on the work queue card. */
export function kitView(r: KitItem): QueueRowView {
  const due =
    r.days < 0
      ? `${-r.days} ${r.days === -1 ? 'day' : 'days'} overdue`
      : r.days === 0
        ? 'Due today'
        : `Due in ${r.days} days`;
  return {
    key: r.id,
    id: { label: r.id, link: '/app/design-system' },
    title: r.title,
    detail: `Example record • Received Nov ${(r.days + 10).toString()}, 2026`,
    pills: [
      { label: r.done ? 'Approved' : 'Draft', tone: r.done ? 'success' : 'neutral' },
      { label: due, tone: r.days < 0 ? 'danger' : 'warning' },
    ],
    open: { label: 'Open', link: '/app/design-system', name: r.id },
  };
}

/** Monday to Friday of the example week, moved by `offset` weeks. */
export function kitWeek(offset: number): GlanceDay[] {
  const monday = Date.parse('2026-11-02T12:00:00Z') + offset * 7 * 86_400_000;
  return Array.from({ length: 5 }, (_, n) => {
    const date = new Date(monday + n * 86_400_000).toISOString().slice(0, 10);
    return { date, count: (n * 2 + offset + 5) % 4, today: date === '2026-11-05' };
  });
}

export const KIT_SLICES: DonutSlice[] = [
  { key: 'overdue', label: 'Overdue', count: 3, tone: 'error' },
  { key: 'soon', label: 'Due soon', count: 1, tone: 'warning' },
  { key: 'track', label: 'On track', count: 8, tone: 'success' },
];

export const KIT_ALERTS: PriorityAlert[] = [
  {
    key: 'immediate',
    title: 'Immediate response criteria',
    detail: '1 record has an immediate response.',
    link: '/app/design-system',
  },
  { key: 'overdue', title: 'Overdue work', detail: '3 items are past due.', link: '/app/design-system' },
];

/** Increment 256 (255's append): an alert with no link is a button; the card emits `chosen`. */
export const KIT_IN_PLACE_ALERTS: PriorityAlert[] = [
  { key: 'missing-details', title: 'Missing details', detail: '2 required details are not recorded yet.' },
];

export const KIT_RECENT: RecentItem[] = [
  {
    key: 'r1',
    title: 'SYN-REC-0101',
    link: '/app/design-system',
    detail: 'Draft • Updated Nov 5, 2026, 9:15 AM',
  },
  {
    key: 'r2',
    title: 'SYN-REC-0102',
    link: '/app/design-system',
    detail: 'Approved • Updated Nov 4, 2026, 4:40 PM',
  },
];

export const KIT_EVENTS: RecentItem[] = [
  { key: 'e1', title: 'Submitted for approval', detail: 'Nov 4, 3:01 PM · SYN Case Worker' },
  { key: 'e2', title: 'Record created', detail: 'Nov 4, 2:01 PM · SYN Case Worker' },
];

export const KIT_LINKS: UsefulLink[] = [
  { label: 'Guidelines', url: 'https://example.org/guidelines', icon: 'local_library' },
  { label: 'Policy', url: 'https://example.org/policy', icon: 'topic' },
  { label: 'Forms', url: 'https://example.org/forms', icon: 'file_present' },
  { label: 'Training', url: 'https://example.org/training', icon: 'school' },
];

export const KIT_FACTS: MetaItem[] = [
  { label: 'Received', value: 'Nov 5, 2026, 9:15 AM' },
  { label: 'Worker', value: 'SYN Case Worker' },
  { label: 'Jurisdiction', value: 'SYN County' },
  { label: 'Decided by', value: '—' },
];

export const KIT_STEPS: SectionMenuGroup[] = [
  {
    label: '',
    items: [
      { id: 'kit-record', label: 'Details', icon: 'info', marks: { done: true } },
      { id: 'kit-rail', label: 'People', icon: 'people', marks: { count: 2, countOf: ['person', 'people'] } },
      { id: 'kit-art', label: 'Decision', icon: 'verified_user' },
    ],
  },
];

/**
 * Increment 253 (kit append): numbered steps in groups, as the CPS case record shows them. The
 * links move to sections of this page (the record and the drawings).
 */
export const KIT_GROUPED_STEPS: SectionMenuGroup[] = [
  { label: 'Overview', items: [{ id: 'kit-record', label: 'Record', icon: 'info' }] },
  { label: 'More', items: [{ id: 'kit-art', label: 'Drawings', icon: 'image', marks: { done: true } }] },
];
