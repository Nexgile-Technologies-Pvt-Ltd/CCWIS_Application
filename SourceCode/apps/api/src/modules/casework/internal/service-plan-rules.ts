import { ValidationError } from '@ccwis/contracts';
import { planCandidacy, planItem } from '@ccwis/db';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { CaseworkCheck } from '../casework.api.js';
import { eq } from 'drizzle-orm';
import { items, members, type ServicePlanRow } from './casework.store.js';
import { activeRemovals } from './removal.store.js';

/** The per-child candidacy determinations of a plan version (CJAMS candidacy grids). */
export function candidaciesOf(tx: Tx, planId: string) {
  return tx.db.select().from(planCandidacy).where(eq(planCandidacy.planId, planId));
}

export interface PlanItemFields {
  readonly kind: string;
  readonly beneficiaryPersonIds?: readonly string[] | undefined;
  readonly responsiblePersonId?: string | null | undefined;
  /** Increment 236 (OOH-38): the caseworker or a provider named as text. */
  readonly responsible?: string | null | undefined;
  readonly startOn?: string | null | undefined;
  readonly endOn?: string | null | undefined;
  readonly code?: string | null | undefined;
  readonly status?: string | null | undefined;
}

/** The plan version an item belongs to: its case and period (increment 151). */
export interface PlanPeriod {
  readonly caseId: string;
  readonly startOn: string | null;
  readonly endOn: string | null;
}

const LABELS = {
  beneficiaries: ['beneficiaryPersonIds', 'Choose who benefits from the action.'],
  responsiblePerson: ['responsiblePersonId', 'Choose the person responsible.'],
  startOn: ['startOn', 'Give the start date.'],
  endOn: ['endOn', 'Give the target date.'],
  code: ['code', 'Select the goal.'],
  status: ['status', 'Select the status.'],
} as const;

/**
 * Increment 123 (CJAMS Add Action): the fields a plan item needs come from
 * casework.plan-item-required; the people named must be on the case and the target date cannot be
 * before the start. Increment 151 (CJAMS date picker, v3 31m30s): an item's dates lie within the
 * plan version's period.
 */
export async function assertPlanItem(
  tx: Tx,
  defs: DefinitionReader,
  plan: PlanPeriod,
  item: PlanItemFields,
): Promise<void> {
  const caseId = plan.caseId;
  const rule = (await defs.decide(tx, 'casework.plan-item-required', { kind: item.kind })).outputs[0] ?? {};
  const present = {
    beneficiaries: (item.beneficiaryPersonIds?.length ?? 0) > 0,
    // Increment 236 (OOH-38 "persons responsible including the caseworker"): a person on the case,
    // or the caseworker (or a provider) named as text.
    responsiblePerson: Boolean(item.responsiblePersonId || item.responsible?.trim()),
    startOn: Boolean(item.startOn),
    endOn: Boolean(item.endOn),
    code: Boolean(item.code),
    status: Boolean(item.status),
  };
  const details = (Object.keys(LABELS) as (keyof typeof LABELS)[])
    .filter((k) => rule[k] === true && !present[k])
    .map((k) => ({ field: LABELS[k][0], code: 'REQUIRED', message: LABELS[k][1] }));
  if (details.length) throw new ValidationError('Complete the action first.', details);
  if (item.startOn && item.endOn && item.endOn < item.startOn) {
    const message = 'The target date cannot be before the start date.';
    throw new ValidationError(message, [{ field: 'endOn', code: 'BEFORE_START', message }]);
  }
  for (const field of ['startOn', 'endOn'] as const) {
    const day = item[field];
    if (day && ((plan.startOn && day < plan.startOn) || (plan.endOn && day > plan.endOn))) {
      const message = `The dates must be within the plan period (${plan.startOn ?? '…'} to ${plan.endOn ?? '…'}).`;
      throw new ValidationError(message, [{ field, code: 'OUTSIDE_PLAN_PERIOD', message }]);
    }
  }
  const onCase = new Set((await members(tx, caseId)).map((m) => m.personId));
  const named = [
    ...(item.beneficiaryPersonIds ?? []),
    ...(item.responsiblePersonId ? [item.responsiblePersonId] : []),
  ];
  if (named.some((id) => !onCase.has(id)))
    throw new ValidationError('Choose people who are on the case.', [
      { field: 'beneficiaryPersonIds', code: 'NOT_A_MEMBER', message: 'Choose people who are on the case.' },
    ]);
}

/**
 * Demo validation of video 15 (OOH-38): candidacy (prevention services) is for children still at
 * home, so a child with an approved removal in care drops out of the children who need one.
 */
export function childrenStillAtHome<T extends { readonly personId: string }>(
  children: readonly T[],
  removals: readonly { readonly childPersonId: string; readonly status: string }[],
): T[] {
  const inCare = new Set(
    removals.filter((r) => r.status === 'in-care' || r.status === 'exit-requested').map((r) => r.childPersonId),
  );
  return children.filter((c) => !inCare.has(c.personId));
}

/**
 * Increment 123 (CJAMS candidacy grid): every child on the case has a determination on this version.
 * Demo validation (OOH-38): children in out-of-home care are not counted; with every child in care
 * the check is met.
 */
export async function childrenCandidacyCheck(tx: Tx, plan: ServicePlanRow): Promise<CaseworkCheck> {
  const all = (await members(tx, plan.caseId)).filter((m) => m.roles.includes('child'));
  const children = childrenStillAtHome(all, await activeRemovals(tx, plan.caseId));
  const done = new Set((await candidaciesOf(tx, plan.id)).map((c) => c.childPersonId));
  const met = children.filter((c) => done.has(c.personId)).length;
  const inCare = all.length - children.length;
  return {
    key: 'children-candidacy-recorded',
    label: 'Candidacy determination for every child still at home',
    met: all.length > 0 && met === children.length,
    detail:
      `${met} of ${children.length} children` + (inCare ? ` (${inCare} in out-of-home care, not needed)` : ''),
  };
}

/** A copy of a row without its identity, timestamps and plan. */
function fresh<T extends { createdAt: Date; updatedAt: Date; version: number; planId: string }>(row: T) {
  const {
    createdAt: _c,
    updatedAt: _u,
    version: _v,
    planId: _p,
    ...rest
  } = row as T & {
    deletedAt?: Date | null;
  };
  const { deletedAt: _d, ...kept } = rest;
  return kept;
}

/** A new version starts from the last approved one: its goals, objectives, actions and candidacy. */
export async function copyPlan(
  tx: Tx,
  fromPlanId: string,
  toPlanId: string,
  /**
   * Increment 236 (B12 Import Close Plan): items only, after the items already on the version
   * (`sortFrom`), without the candidacy.
   */
  options: { readonly candidacy?: boolean; readonly sortFrom?: number } = {},
): Promise<number> {
  const source = await items(tx, fromPlanId);
  const ids = new Map<string, string>();
  for (const kind of ['goal', 'objective', 'action'] as const) {
    for (const i of source.filter((x) => x.kind === kind)) {
      const { id, parentId, ...rest } = fresh(i);
      const [copy] = await tx.db
        .insert(planItem)
        .values({
          ...rest,
          planId: toPlanId,
          parentId: parentId ? (ids.get(parentId) ?? null) : null,
          sortOrder: (options.sortFrom ?? 0) + rest.sortOrder,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .returning({ id: planItem.id });
      if (copy) ids.set(id, copy.id);
    }
  }
  if (options.candidacy === false) return ids.size;
  for (const c of await candidaciesOf(tx, fromPlanId)) {
    const { id: _id, ...rest } = fresh(c);
    await tx.db.insert(planCandidacy).values({
      ...rest,
      planId: toPlanId,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
  }
  return ids.size;
}
