import { iveDetermination } from '@ccwis/db';
import { asc, and, eq, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { Inherited } from './ive-inherited.js';
import { placementIn } from './ive-inherited.js';
import { addMonths } from './ive-components.js';

type Row = typeof iveDetermination.$inferSelect;

/**
 * Increment 170: what the IV-E determination page shows beside the worksheet — the facts inherited
 * from the case, court and person records per CJAMS step (FD 11 img26, img33, img23, img37), the
 * people the worksheet's pickers offer, and every review period of the episode (FD 11 img38, img9).
 */
export function inheritedView(inh: Inherited, row: Row) {
  const start = row.periodStart ?? inh.removedOn;
  const end = row.periodNo > 0 ? (row.periodEnd ?? inh.today) : (inh.exitOn ?? inh.today);
  const first = inh.removedFrom[0];
  return {
    legal: {
      removedOn: inh.removedOn,
      manner: inh.facts.manner,
      safeHaven: inh.child.safeHaven,
      exitOn: inh.exitOn,
      addressAfterRemoval: first?.address ?? null,
      removedFrom: inh.removedFrom.map((p) => ({
        personId: p.personId,
        name: p.name,
        personNumber: p.personNumber,
        relationship: p.relationship,
      })),
    },
    orders: inh.orders,
    child: inh.child,
    placements: inh.placements
      .filter((p) => p.startOn <= end && (!p.endOn || p.endOn >= start))
      .map((p) => ({ ...p })),
    placementResult: placementIn(inh.placements, start, end),
    inCareTwelveMonths: inCareTwelveMonths(inh, end),
    /** The worksheet's people pickers ("Name (id) – relationship"). */
    people: {
      'ive.household': inh.household.map((h) => ({
        key: h.personId,
        label: `${h.name} (${h.personNumber})${h.relationship ? ` – ${h.relationship}` : ''}`,
        address: h.address,
      })),
      'ive.parents': (inh.household.some((h) => h.isParent)
        ? inh.household.filter((h) => h.isParent)
        : inh.household
      ).map((h) => ({ key: h.personId, label: `${h.name} (${h.personNumber})` })),
    },
  };
}

/**
 * Increment 188 (IVE-FC-73; FD 11 redetermination Placement "Has the child been in foster care for
 * 12 months or more? : Autopopulated based on the Child's placement"): from the start of the
 * episode's first approved placement (the removal date when none is recorded) to the period end, the
 * exit or today, whichever is first.
 */
export function inCareTwelveMonths(
  inh: Pick<Inherited, 'placements' | 'removedOn' | 'exitOn' | 'today'>,
  end: string,
) {
  const first = inh.placements
    .filter((p) => p.kind !== 'living')
    .map((p) => p.startOn)
    .sort()[0];
  const since = first ?? inh.removedOn;
  const asOf = [end, inh.exitOn ?? end, inh.today].sort()[0]!;
  return { answer: addMonths(since, 12) <= asOf, since, asOf };
}

/** Every review period of the episode, withdrawn ones left out (FD 11: "later periods disappear"). */
export async function periodsOf(tx: Tx, row: Row) {
  const rows = await tx.db
    .select()
    .from(iveDetermination)
    .where(
      and(
        eq(iveDetermination.removalEpisodeId, row.removalEpisodeId),
        eq(iveDetermination.type, row.type),
        ne(iveDetermination.status, 'ended'),
      ),
    )
    .orderBy(asc(iveDetermination.periodNo));
  return rows.map((r) => ({
    id: r.id,
    periodNo: r.periodNo,
    period: r.periodNo === 0 ? 'Initial' : 'Redetermination',
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    status: r.status,
    outcome: r.outcome,
    determinedAt: r.determinedAt?.toISOString() ?? null,
  }));
}
