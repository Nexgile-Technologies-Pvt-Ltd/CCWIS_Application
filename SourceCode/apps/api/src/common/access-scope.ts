import { ValidationError } from '@ccwis/contracts';
/**
 * Increment 134 (F2): data scope (ADR-0002, engineering-standard §6.4). A role grants each permission
 * with a scope: own (only records assigned to the user), unit (the user's team and the units below
 * it), county (everything under the user's area unit: the agency's anchor level, the county by
 * default) or agency. The permission guard resolves the user's scopes, home unit and the agency's
 * unit tree once per request; these pure functions answer "is this record's unit in scope".
 *
 * A user holding a permission through several roles gets the widest scope. A record without a unit
 * is in scope only for agency scope. An actor without access data (the system, background jobs) is
 * not limited.
 */
export type DataScope = 'own' | 'unit' | 'county' | 'agency';

export interface ActorAccess {
  readonly homeOrgUnitId: string | null;
  /** Scope per permission key (the widest across the user's roles); missing = agency. */
  readonly scopes: ReadonlyMap<string, DataScope>;
  readonly units: ReadonlyMap<string, { readonly parentId: string | null; readonly level: string }>;
  /** The area level (the county by default). */
  readonly anchorLevel: string;
}

const WIDTH: Record<DataScope, number> = { own: 0, unit: 1, county: 2, agency: 3 };

/** The wider of two scopes (a user with two roles gets the wider). */
export const widerScope = (a: DataScope | undefined, b: DataScope): DataScope =>
  a === undefined || WIDTH[b] > WIDTH[a] ? b : a;

/** The unit whose subtree a scope covers, or 'all' / null (nothing beyond assignment). */
function rootFor(access: ActorAccess, scope: DataScope): string | 'all' | null {
  if (scope === 'agency') return 'all';
  if (scope === 'own' || !access.homeOrgUnitId) return null;
  if (scope === 'unit') return access.homeOrgUnitId;
  // county: the home unit's ancestor at the anchor level (or the home unit when it has none).
  for (let id: string | null = access.homeOrgUnitId; id; id = access.units.get(id)?.parentId ?? null)
    if (access.units.get(id)?.level === access.anchorLevel) return id;
  return access.homeOrgUnitId;
}

/** Whether a record in `orgUnitId` is within the actor's scope for `permissionKey`. */
export function inScope(
  access: ActorAccess | undefined,
  permissionKey: string,
  orgUnitId: string | null | undefined,
): boolean {
  if (!access) return true;
  const root = rootFor(access, access.scopes.get(permissionKey) ?? 'agency');
  if (root === 'all') return true;
  if (!root || !orgUnitId) return false;
  for (let id: string | null = orgUnitId; id; id = access.units.get(id)?.parentId ?? null)
    if (id === root) return true;
  return false;
}

/**
 * The unit ids in scope for list queries: 'all' (no unit filter) or the subtree's ids (possibly
 * empty: only the user's own assignments).
 */
export function unitsInScope(access: ActorAccess | undefined, permissionKey: string): 'all' | string[] {
  if (!access) return 'all';
  const root = rootFor(access, access.scopes.get(permissionKey) ?? 'agency');
  if (root === 'all') return 'all';
  if (!root) return [];
  return [...access.units.keys()].filter((id) => inScope(access, permissionKey, id));
}

/** Oversight of a record: the actor holds one of the keys and the record's unit is in its scope. */
export function canOversee(
  actor: { readonly access?: ActorAccess | undefined },
  capabilities: readonly string[],
  keys: readonly string[],
  orgUnitId: string | null | undefined,
): boolean {
  return keys.some((k) => capabilities.includes(k) && inScope(actor.access, k, orgUnitId));
}

/** Of several oversight keys the user holds, the widest unit set for a list. */
export function oversightUnits(
  actor: { readonly access?: ActorAccess | undefined },
  capabilities: readonly string[],
  keys: readonly string[],
): 'all' | string[] | null {
  const held = keys.filter((k) => capabilities.includes(k));
  if (!held.length) return null;
  const sets = held.map((k) => unitsInScope(actor.access, k));
  if (sets.includes('all')) return 'all';
  return [...new Set(sets.flat() as string[])];
}

/** Reads restricted records (increment 134, F2-b): beyond the assigned worker and supervisor. */
export const RESTRICTED_READ = 'case.restricted.read';

/**
 * Increment 138: the people an assignment picker offers — those whose home unit is in the actor's
 * scope for the assigning permission (a unit-scoped supervisor assigns within the team and the
 * units below it). The actor is always offered (a supervisor may keep a case). Agency scope offers
 * everyone, as before.
 */
export function assignableIn<T extends { readonly id: string; readonly homeUnitId?: string | null }>(
  actor: { readonly userId: string; readonly access?: ActorAccess | undefined },
  permissionKey: string,
  users: readonly T[],
): T[] {
  return users.filter((u) => u.id === actor.userId || inScope(actor.access, permissionKey, u.homeUnitId));
}

/** Increment 138: refuses an assignee outside the assigner's scope (with a field error). */
export function assertAssignable(
  actor: { readonly userId: string; readonly access?: ActorAccess | undefined },
  permissionKey: string,
  userId: string,
  homeUnitId: string | null,
): void {
  if (!assignableIn(actor, permissionKey, [{ id: userId, homeUnitId }]).length) {
    const message = 'Choose someone in your area.';
    throw new ValidationError(message, [{ field: 'workerId', code: 'OUT_OF_SCOPE', message }]);
  }
}
