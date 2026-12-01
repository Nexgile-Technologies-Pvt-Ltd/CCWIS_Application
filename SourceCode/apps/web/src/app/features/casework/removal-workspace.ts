import type {
  Check,
  LivingArrangementView,
  PlacementView,
  RateCategory,
  RemovalChildCard,
  RemovalView,
  ServiceCaseView,
} from '../../core/api/ccwis-api';

/**
 * Increment 228 (OOH-D-9, 13, 21, 23, 25, 33; spec part B, B4 and B6): the pure rules of the removal
 * and placement workspace, kept out of the components so they can be unit tested.
 */

/**
 * The child cards: the case view's `removalChildren` (increment 226). An older payload without it
 * gets a card per child member, built from the removals the page already has.
 */
export function childCards(c: ServiceCaseView): RemovalChildCard[] {
  if (c.removalChildren) return c.removalChildren;
  return c.members
    .filter((m) => m.roles.includes('child'))
    .map((m) => {
      const r = c.removals.find(
        (x) =>
          x.childPersonId === m.personId && ['submitted', 'in-care', 'exit-requested'].includes(x.status),
      );
      const open = r?.placements.find((p) => !p.endAt && !['declined', 'voided', 'ended'].includes(p.status));
      return {
        personId: m.personId,
        child: m.person,
        safetyRecommendation: null,
        removalDate: r?.removedAt ?? null,
        removal: r ? { id: r.id, status: r.status, statusLabel: r.statusLabel } : null,
        inCare: r?.status === 'in-care' || r?.status === 'exit-requested',
        placement: open
          ? {
              id: open.id,
              status: open.status,
              statusLabel: open.statusLabel,
              providerName: open.provider?.name ?? null,
              startAt: open.startAt,
            }
          : null,
      };
    });
}

export interface ChecklistItem {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
  /** Shown, but it does not stop the removal from being sent (an agency setting). */
  readonly advisory: boolean;
}

/**
 * The pop-up's items for one removal: the start-date items as the server gives them, then any other
 * check that still blocks Send for approval (so OK never sends a removal the server would refuse).
 *
 * Increment 242 (B4): the wording and order are the server's (`casework.removal-start-checklist`
 * v3, the video's words: custody, age, citizenship, birth date); the screen keeps none of its own.
 */
export function checklistItems(checks: readonly Check[]): ChecklistItem[] {
  const item = (c: Check): ChecklistItem => ({
    key: c.key,
    label: c.label,
    met: c.met,
    detail: c.detail,
    advisory: c.advisory === true,
  });
  const start = checks.filter((c) => c.key.startsWith('start-') && c.key !== 'start-checklist');
  const others = checks.filter(
    (c) => !c.key.startsWith('start-') && c.key !== 'start-checklist' && !c.met && !c.advisory,
  );
  return [...start, ...others].map(item);
}

/** Every item is met, or only advises. */
export const checklistPasses = (items: readonly ChecklistItem[]): boolean =>
  items.every((i) => i.met || i.advisory);

/** The removal's checks that block, other than the start-date checklist (that one is the pop-up). */
export function blockedBeforeChecklist(r: Pick<RemovalView, 'checks'>): boolean {
  return r.checks.some((c) => !c.key.startsWith('start-') && !c.met && !c.advisory);
}

/** "Judicial determination" is the default removal type (Q-3, increment 226). */
export const DEFAULT_REMOVAL_TYPE = 'court-ordered';

/** The children ticked on a tab, in card order. */
export function ticked(cards: readonly RemovalChildCard[], selected: readonly string[]): RemovalChildCard[] {
  return cards.filter((c) => selected.includes(c.personId));
}

/** A placement needs an approved removal (B6): every ticked child must be in care. */
export function canCreatePlacement(chosen: readonly RemovalChildCard[]): boolean {
  return chosen.length > 0 && chosen.every((c) => c.inCare);
}

/** A child may be ticked on the Child Removal tab only without a removal that is still open. */
export function canStartRemoval(card: RemovalChildCard, removals: readonly RemovalView[]): boolean {
  return !removals.some((r) => r.childPersonId === card.personId && r.status !== 'ended');
}

/** The read-only rate category (OOH-D-25): its label and how often it is paid. */
export function rateCategoryText(rc: RateCategory | null | undefined): string {
  if (!rc || !rc.category) return 'No rate category for this placement structure';
  const period = rc.period === 'month' ? 'per month' : rc.period === 'day' ? 'per day' : '';
  return period ? `${rc.label} (paid ${period})` : rc.label;
}

/** One row of the child's placement grid (OOH-D-33): a placement or a living arrangement. */
export interface PlacementGridRow {
  readonly kind: 'placement' | 'living-arrangement';
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly address: string;
  readonly startAt: string;
  readonly endAt: string | null;
  readonly statusLabel: string;
  readonly placement: PlacementView | null;
  readonly arrangement: LivingArrangementView | null;
  /** The removal the placement belongs to (null for an arrangement without one). */
  readonly removal: RemovalView | null;
}

/**
 * The grid of one child, newest first: every placement of the child's removals and every living
 * arrangement of the child. `typeOf` turns the codes into labels (the code tables are on the page).
 */
export function placementGridRows(
  c: ServiceCaseView,
  childPersonId: string,
  label: { placement: (p: PlacementView) => string; arrangement: (a: LivingArrangementView) => string },
): PlacementGridRow[] {
  const removals = c.removals.filter((r) => r.childPersonId === childPersonId);
  const placements: PlacementGridRow[] = removals.flatMap((r) =>
    r.placements.map((p) => ({
      kind: 'placement' as const,
      id: p.id,
      type: label.placement(p),
      name: p.name ?? p.provider?.name ?? 'Unknown provider',
      address: p.address ?? p.provider?.address ?? '',
      startAt: p.startAt,
      endAt: p.endAt,
      statusLabel: p.statusLabel,
      placement: p,
      arrangement: null,
      removal: r,
    })),
  );
  const arrangements = arrangementsOf(c, childPersonId, removals).map(([a, r]): PlacementGridRow => ({
    kind: 'living-arrangement',
    id: a.id,
    type: label.arrangement(a),
    name: a.name ?? '',
    address: a.address ?? '',
    startAt: a.startAt,
    endAt: a.endAt,
    statusLabel: a.statusLabel ?? a.status ?? '',
    placement: null,
    arrangement: a,
    removal: r,
  }));
  return [...placements, ...arrangements].sort((a, b) => b.startAt.localeCompare(a.startAt));
}

/**
 * The child's living arrangements with their removal: from the case list (176) by child or removal,
 * else from the child's removals (an older payload).
 */
function arrangementsOf(
  c: ServiceCaseView,
  childPersonId: string,
  removals: readonly RemovalView[],
): [LivingArrangementView, RemovalView | null][] {
  if (!c.livingArrangements)
    return removals.flatMap((r) =>
      (r.livingArrangements ?? []).map((a): [LivingArrangementView, RemovalView] => [a, r]),
    );
  return c.livingArrangements
    .filter(
      (a) =>
        a.childPersonId === childPersonId || (!a.childPersonId && removals.some((r) => r.id === a.removalId)),
    )
    .map((a) => [a, removals.find((r) => r.id === a.removalId) ?? null]);
}

/** "Avery Testcase and Riley Testcase", for legends and messages. */
export function namesText(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A local date and time (two fields, B6 Begin Date and Begin Time) as an ISO instant. */
export function dateTimeIso(on: string, time: string): string {
  return on && time ? new Date(`${on}T${time}`).toISOString() : '';
}
