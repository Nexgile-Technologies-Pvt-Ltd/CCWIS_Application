import { placement } from '@ccwis/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ProviderView } from '../../provider/provider.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

export const ELIGIBILITY_TABLE = 'casework.placement-eligibility';

/** Error codes per condition; `PROVIDER_SUSPENDED` predates the table (increment 8). */
export const CONDITION_CODE: Record<string, string> = {
  'licence-suspended': 'PROVIDER_SUSPENDED',
  'provisional-non-kin': 'PROVIDER_PROVISIONAL',
  'no-capacity': 'NO_CAPACITY',
  // Increment 250 (spec part B, B6).
  'kinship-child-not-approved': 'KINSHIP_CHILD_NOT_APPROVED',
  'kinship-no-children': 'KINSHIP_NO_CHILDREN',
};

/**
 * Increment 250 (B6): the children being placed and, for a kinship home, the children its provider
 * resource worker approved (null = the provider product has not sent the list; not checked).
 */
export interface Placing {
  readonly childPersonIds: readonly string[];
  readonly kinshipChildren: readonly string[] | null;
}

export interface ProviderCondition {
  readonly condition: string;
  readonly blocks: boolean;
  readonly exceptionAllowed: boolean;
  readonly message: string;
}

/** Children placed with each provider now (approved placements that have not ended). */
export async function occupancy(tx: Tx, providerIds: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (providerIds.length === 0) return counts;
  const rows = await tx.db
    .select({ providerId: placement.providerRefId })
    .from(placement)
    .where(
      and(
        inArray(placement.providerRefId, [...providerIds]),
        eq(placement.status, 'approved'),
        isNull(placement.endAt),
      ),
    );
  for (const r of rows) counts.set(r.providerId, (counts.get(r.providerId) ?? 0) + 1);
  return counts;
}

/**
 * The facts about a provider that matter for a placement (licence, kin, capacity); what each one
 * means is the `casework.placement-eligibility` table (FR4.63, FR4.158). Increment 250 (B6): the
 * vacancy must hold every child being placed, and a kinship home takes only the children approved
 * for it. `{provider}` in a message is the provider's name.
 */
export function placementFacts(provider: ProviderView, occupied: number, placing?: Placing): string[] {
  const facts: string[] = [];
  if (provider.licenceStatus === 'suspended') facts.push('licence-suspended');
  if (provider.licenceStatus === 'provisional' && !provider.kin) facts.push('provisional-non-kin');
  const children = Math.max(1, placing?.childPersonIds.length ?? 0);
  if (occupied + children > provider.capacity) facts.push('no-capacity');
  const approved = placing?.kinshipChildren;
  if (provider.kin && placing && approved) {
    if (approved.length === 0) facts.push('kinship-no-children');
    else if (placing.childPersonIds.some((c) => !approved.includes(c)))
      facts.push('kinship-child-not-approved');
  }
  return facts;
}

export async function conditionsFor(
  tx: Tx,
  defs: DefinitionReader,
  provider: ProviderView,
  occupied: number,
  placing?: Placing,
): Promise<ProviderCondition[]> {
  const facts = placementFacts(provider, occupied, placing);
  const out: ProviderCondition[] = [];
  for (const condition of facts) {
    const rule = (await defs.decide(tx, ELIGIBILITY_TABLE, { condition })).outputs[0] ?? {};
    out.push({
      condition,
      blocks: rule['blocks'] === true,
      exceptionAllowed: rule['exceptionAllowed'] === true,
      message: String(rule['message'] ?? condition).replaceAll('{provider}', provider.name),
    });
  }
  return out;
}

/**
 * Providers ranked for a child (MN placement matching): those that can take the child first, then
 * relatives (kin homes) first, then the most free places, then by name. Increment 250: with the
 * children being placed and the kinship lists, the B6 kinship conditions are checked too.
 */
export async function rankProviders(
  tx: Tx,
  defs: DefinitionReader,
  providers: readonly ProviderView[],
  placing?: { childPersonIds: readonly string[]; kinship: Map<string, readonly string[] | null> },
) {
  const counts = await occupancy(
    tx,
    providers.map((p) => p.id),
  );
  const rows = [];
  for (const p of providers) {
    const occupied = counts.get(p.id) ?? 0;
    const conditions = await conditionsFor(
      tx,
      defs,
      p,
      occupied,
      placing && {
        childPersonIds: placing.childPersonIds,
        kinshipChildren: placing.kinship.get(p.id) ?? null,
      },
    );
    const selectable = conditions.every((c) => !c.blocks || c.exceptionAllowed);
    rows.push({
      provider: p,
      occupied,
      available: Math.max(0, p.capacity - occupied),
      kin: p.kin,
      conditions,
      eligible: conditions.every((c) => !c.blocks),
      selectable,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      Number(b.selectable) - Number(a.selectable) ||
      Number(b.kin) - Number(a.kin) ||
      b.available - a.available ||
      a.provider.name.localeCompare(b.provider.name),
  );
}
