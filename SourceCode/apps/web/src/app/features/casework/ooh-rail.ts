import type { CheckItem, CheckState, DonutSlice, Tone, TimelineEntry } from '@ccwis/design/angular';
import type {
  OohChildKpis,
  OohChildRequirements,
  OohItemStatus,
  OohNextStep,
  OohPhase,
  OohRequirementItem,
  OohSummaryView,
  OohTally,
  OohTimelineEntry,
} from '../../core/api/ooh-types';

/**
 * Increment 244 (OOH-2, OOH-3, OOH-4 and the UI section of the out-of-home spec): the mapping from
 * increment 233's summary (`GET /casework/cases/:id/out-of-home/summary`) to the service case's
 * out-of-home rail. Pure, so it is unit tested; every figure, tick and date comes from the summary
 * (the server's `today` included), and "not tracked yet" and "no access" stay what they are.
 */

/** The removal statuses of a current out-of-home episode (233: `ACTIVE_EPISODE`). */
const CURRENT_REMOVAL = new Set(['submitted', 'in-care', 'exit-requested']);

/** True when the case has a child with a current removal: only then is the summary asked for. */
export function hasChildInCare(
  c: { readonly removals?: readonly { readonly status: string }[] } | null,
): boolean {
  return Boolean(c?.removals?.some((r) => CURRENT_REMOVAL.has(r.status)));
}

/** Days from `from` to `to` (YYYY-MM-DD dates; negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const at = (d: string) =>
    Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((at(to) - at(from)) / 86_400_000);
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** The design-system check state of a requirement (233's status, with "due soon" from its window). */
export function checkState(i: { readonly status: OohItemStatus; readonly dueSoon: boolean }): CheckState {
  return i.status === 'due' && i.dueSoon ? 'due-soon' : i.status;
}

/** The due line in words, counted from the server's today; empty when the item has no date to show. */
export function dueText(
  i: Pick<OohRequirementItem, 'status' | 'dueOn' | 'completedOn' | 'recurrenceMonths'>,
  today: string,
  date: (d: string) => string,
): string {
  if (i.status === 'overdue' && i.dueOn)
    return `Was due ${date(i.dueOn)} · ${days(daysBetween(i.dueOn, today))} overdue`;
  if (i.status === 'due' && i.dueOn) {
    const left = daysBetween(today, i.dueOn);
    return `Due ${date(i.dueOn)} · ${left === 0 ? 'today' : `in ${days(left)}`}`;
  }
  if (i.status === 'done' && i.recurrenceMonths > 0 && i.dueOn) return `Next due ${date(i.dueOn)}`;
  return '';
}

/** The detail line: the record that met the item, or why the item cannot be told. */
export function detailText(i: OohRequirementItem, date: (d: string) => string): string {
  if (i.status === 'done' && i.evidence)
    return i.evidence.on ? `${i.evidence.label} · ${date(i.evidence.on)}` : i.evidence.label;
  if (i.status === 'done') return 'Recorded.';
  if (i.status === 'not-applicable' || i.status === 'no-access') return i.detail;
  if (i.status === 'not-tracked') return 'The product does not record this yet.';
  // Due or overdue: the API's own words only when they say more than the pill and the date do.
  return i.dueOn || i.detail === 'To do.' || i.detail === 'Not started.' ? '' : i.detail;
}

/** Where an item's `link` leads: a service case tab the viewer has, or a section of the child's profile. */
export type RailTarget =
  | { readonly kind: 'tab'; readonly tab: string }
  | { readonly kind: 'person'; readonly link: readonly unknown[]; readonly query: Record<string, string> }
  | { readonly kind: 'none' };

/** 233's person sections against the person profile's section ids. */
const PERSON_SECTION: ReadonlyMap<string, string> = new Map([
  ['profile', 'overview'],
  ['health', 'health'],
  ['education', 'education'],
]);

export function targetOf(link: string, childPersonId: string, tabs: ReadonlySet<string>): RailTarget {
  const [area, where = ''] = link.split('/');
  if (area === 'case' && tabs.has(where)) return { kind: 'tab', tab: where };
  const section = area === 'person' ? PERSON_SECTION.get(where) : undefined;
  if (section) return { kind: 'person', link: ['/app/persons', childPersonId], query: { section } };
  // A tab the case type does not show, the viewer may not open, or that does not exist yet.
  return { kind: 'none' };
}

/** The case tab an item's link opens, or null. */
function tabOf(link: string, childPersonId: string, tabs: ReadonlySet<string>): string | null {
  const t = targetOf(link, childPersonId, tabs);
  return t.kind === 'tab' ? t.tab : null;
}

/** A person-record target (the 5-day physical is on the child's Health record), as tile fields. */
function personOf(link: string | undefined, childPersonId: string, tabs: ReadonlySet<string>) {
  const t = link ? targetOf(link, childPersonId, tabs) : null;
  return t?.kind === 'person' ? { person: { link: t.link, query: t.query } } : {};
}

/** The `ds-checklist` row of a requirement. Tab links carry the key `tab:<tab>` (the rail opens it). */
export function checkItem(
  i: Pick<OohRequirementItem, 'item' | 'label' | 'link' | 'status' | 'dueOn' | 'dueSoon' | 'completedOn'> &
    Partial<Pick<OohRequirementItem, 'recurrenceMonths' | 'evidence' | 'detail'>>,
  childPersonId: string,
  today: string,
  tabs: ReadonlySet<string>,
  date: (d: string) => string,
  detail?: string,
): CheckItem {
  const target = targetOf(i.link, childPersonId, tabs);
  const full = {
    recurrenceMonths: 0,
    evidence: null,
    detail: '',
    phase: 'entry' as OohPhase,
    order: 0,
    ...i,
  };
  return {
    label: i.label,
    met: i.status === 'done',
    detail: detail ?? detailText(full, date),
    state: checkState(i),
    due: dueText(full, today, date),
    ...(target.kind === 'tab' ? { key: `tab:${target.tab}` } : {}),
    ...(target.kind === 'person' ? { link: target.link, query: target.query } : {}),
  };
}

/** "6 of 14 done · 2 overdue · 3 not tracked yet": the header line of a checklist, from its tally. */
export function tallyText(t: OohChildRequirements['tallies']['entry']): string {
  const applicable = t.total - t.notApplicable;
  const parts = [`${t.done} of ${applicable} done`];
  if (t.overdue) parts.push(`${t.overdue} overdue`);
  if (t.notTracked) parts.push(`${t.notTracked} not tracked yet`);
  if (t.noAccess) parts.push(`${t.noAccess} no access`);
  return parts.join(' · ');
}

/** The donut of one child's three checklists by state (items that do not apply are left out). */
export function requirementSlices(c: OohChildRequirements): DonutSlice[] {
  const lists = [c.tallies.entry, c.tallies.first60, c.tallies.ongoing];
  const sum = (pick: (t: OohTally) => number) => lists.reduce((n, t) => n + pick(t), 0);
  const slices: DonutSlice[] = [
    { key: 'done', label: 'Done', count: sum((t) => t.done), tone: 'success' },
    { key: 'due', label: 'To do', count: sum((t) => t.due), tone: 'info' },
    { key: 'overdue', label: 'Overdue', count: sum((t) => t.overdue), tone: 'error' },
    { key: 'not-tracked', label: 'Not tracked yet', count: sum((t) => t.notTracked), tone: 'neutral' },
    { key: 'no-access', label: 'No access', count: sum((t) => t.noAccess), tone: 'warning' },
  ];
  // The first three always show (0 is a real count); the honest "cannot tell" slices only when present.
  return slices.filter((s, i) => i < 3 || s.count > 0);
}

/** One KPI tile of the rail. */
export interface RailTile {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly context: string;
  readonly tone: Tone;
  readonly icon: string;
  /** The service case tab the tile opens, when the viewer has it. */
  readonly tab: string | null;
  /** Or the child's person record section it opens (a Health item, demo validation video 15). */
  readonly person?: { readonly link: readonly unknown[]; readonly query: Record<string, string> };
}

/** What the tiles of one child read: the summary, the child's KPIs, the tabs and the formatters. */
interface TileInput {
  readonly view: OohSummaryView;
  readonly child: OohChildRequirements;
  readonly k: OohChildKpis | undefined;
  readonly tab: (t: string) => string | null;
  readonly tabs: ReadonlySet<string>;
  readonly date: (d: string) => string;
  readonly nameOf: (childPersonId: string) => string;
}

const sinceText = (date: (d: string) => string, on: string | null | undefined) =>
  on ? `since ${date(on)}` : '';
const NO_COURT = 'You may not read court records';

function daysTile({ child, k, tab, date }: TileInput): RailTile {
  const n = k?.daysInCare;
  return {
    key: 'days',
    label: 'Days in care',
    value: n === null || n === undefined ? '—' : String(n),
    context: child.inCare ? `Removed ${date(child.removalOn)}` : 'Removal waiting for approval',
    tone: 'info',
    icon: 'schedule',
    tab: tab('removal'),
  };
}

function placementTile({ k, tab, date }: TileInput): RailTile {
  const p = k?.currentPlacement ?? null;
  const kind = p?.kind === 'placement' ? 'Placement' : 'Living arrangement';
  return {
    key: 'placement',
    label: 'Current placement',
    value: p ? p.name : 'None',
    context: p
      ? [kind, p.detail, sinceText(date, p.startOn)].filter(Boolean).join(' · ')
      : 'No current placement or living arrangement',
    tone: p ? 'info' : 'warning',
    icon: 'home',
    tab: tab('removal'),
  };
}

function legalTile({ view, k, tab, date }: TileInput): RailTile {
  const court = view.kpis.courtVisible;
  const legal = k?.legalStatus ?? null;
  const context = legal
    ? [legal.detail, sinceText(date, legal.fromOn)].filter(Boolean).join(' · ')
    : 'No legal custody recorded';
  return {
    key: 'legal',
    label: 'Legal status',
    value: !court ? 'No access' : (legal?.label ?? 'Not recorded'),
    context: court ? context : NO_COURT,
    tone: 'neutral',
    icon: court ? 'account_balance' : 'lock',
    tab: court ? tab('court') : null,
  };
}

function hearingTile({ view, child, tab, date, nameOf }: TileInput): RailTile {
  const court = view.kpis.courtVisible;
  const h = view.kpis.nextHearing;
  // The case's earliest hearing may be another child's: say whose.
  const whose =
    h?.childPersonId && h.childPersonId !== child.childPersonId ? ` · ${nameOf(h.childPersonId)}` : '';
  return {
    key: 'hearing',
    label: 'Next hearing',
    value: !court ? 'No access' : h ? date(h.on) : 'None',
    context: !court ? NO_COURT : h ? `${h.label}${whose}` : 'No hearing scheduled',
    tone: 'neutral',
    icon: court ? 'event' : 'lock',
    tab: court ? tab('court') : null,
  };
}

function nextDueTile({ view, child, tabs, date }: TileInput): RailTile {
  const next = view.kpis.nextDue.find((i) => i.childPersonId === child.childPersonId) ?? null;
  const overdue = next?.status === 'overdue';
  return {
    key: 'next-due',
    label: 'Next due',
    value: next?.dueOn ? date(next.dueOn) : 'None',
    context: next ? `${next.label}${overdue ? ' · overdue' : ''}` : 'Nothing due with a date',
    tone: overdue ? 'error' : next?.dueSoon ? 'warning' : 'success',
    icon: overdue ? 'error' : 'event',
    tab: next ? tabOf(next.link, child.childPersonId, tabs) : null,
    ...personOf(next?.link, child.childPersonId, tabs),
  };
}

/** The five tiles for one child: days in care, current placement, legal status, next hearing, next due. */
export function railTiles(
  view: OohSummaryView,
  child: OohChildRequirements,
  tabs: ReadonlySet<string>,
  date: (d: string) => string,
  nameOf: (childPersonId: string) => string,
): RailTile[] {
  const input: TileInput = {
    view,
    child,
    k: view.kpis.children.find((x) => x.childPersonId === child.childPersonId),
    tab: (t) => (tabs.has(t) ? t : null),
    tabs,
    date,
    nameOf,
  };
  return [daysTile, placementTile, legalTile, hearingTile, nextDueTile].map((tile) => tile(input));
}

const PHASE_WORDS: Readonly<Record<OohPhase, string>> = {
  entry: 'Out-of-home entry',
  'first-60': 'First 60 days',
  ongoing: 'Ongoing',
  'next-step': 'Placement next step',
};

/** The next steps of one child (B6's placement steps, then the nearest checklist items) as rows. */
export function nextStepItems(
  steps: readonly OohNextStep[],
  child: OohChildRequirements,
  today: string,
  tabs: ReadonlySet<string>,
  date: (d: string) => string,
): CheckItem[] {
  const childPersonId = child.childPersonId;
  const lists = child.checklists;
  // The step's own checklist item gives its "due soon" window (233 keeps it on the item).
  const itemOf = (s: OohNextStep) =>
    (s.source === 'placement'
      ? lists.nextSteps
      : s.phase === 'entry'
        ? lists.entry
        : s.phase === 'first-60'
          ? lists.first60
          : lists.ongoing
    ).find((i) => i.item === s.item);
  return steps
    .filter((s) => s.childPersonId === childPersonId)
    .map((s) =>
      checkItem(
        { ...s, dueSoon: itemOf(s)?.dueSoon ?? false, completedOn: null },
        childPersonId,
        today,
        tabs,
        date,
        s.source === 'placement' ? PHASE_WORDS['next-step'] : PHASE_WORDS[s.phase],
      ),
    );
}

const KIND: Readonly<Record<OohTimelineEntry['kind'], { icon: string; category: string }>> = {
  removal: { icon: 'home', category: 'Removal' },
  placement: { icon: 'home', category: 'Placement' },
  'living-arrangement': { icon: 'hotel', category: 'Placement' },
  custody: { icon: 'account_balance', category: 'Legal custody' },
  petition: { icon: 'topic', category: 'Court' },
  hearing: { icon: 'event', category: 'Court' },
  order: { icon: 'verified', category: 'Court' },
};

/** The placement, legal custody and court timeline of one child (and the case-wide court events). */
export function timelineEntries(
  entries: readonly OohTimelineEntry[],
  childPersonId: string,
  date: (d: string) => string,
): TimelineEntry[] {
  return entries
    .filter((e) => e.on && (e.childPersonId === null || e.childPersonId === childPersonId))
    .map((e) => {
      const k = KIND[e.kind];
      const scheduled = e.kind === 'hearing' && e.status === 'scheduled';
      const detail = [
        k.category,
        e.detail,
        scheduled ? 'Scheduled' : e.kind === 'petition' && e.status ? e.status : null,
        e.until ? `until ${date(e.until)}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        at: e.on!,
        title: e.label,
        detail,
        category: k.category,
        icon: k.icon,
        tone: scheduled ? 'info' : e.kind === 'removal' ? 'warning' : 'neutral',
      };
    });
}
