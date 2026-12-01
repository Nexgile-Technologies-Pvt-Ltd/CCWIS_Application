import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { ADOPTION_STOP_ORDER_V3 as ADOPTION_STOP_ORDER } from '@ccwis/model';
import { evaluate } from '@ccwis/engine-rules';
import { permanencyPlan } from '@ccwis/db';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { FormResponses } from '../../forms/forms.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { CaseworkCheck, CaseworkCourtPort, RemovalListenerBinding } from '../casework.api.js';
import type { AdoptionRow } from './adoption-checks.js';
import { members } from './casework.store.js';

/** Increment 280: the stop-order decision table and the TPR recommendation's form and subject. */
export const STOP_ORDER_TABLE = 'casework.adoption-stop-order';
export const TPR_FORM = 'casework.adoption-tpr-recommendation';
export const TPR_SUBJECT = 'casework.adoption-tpr-recommendation';
const ENDED_RIGHTS = new Set(['terminated', 'relinquished', 'deceased-parent']);

export interface StopsDeps {
  readonly defs: DefinitionReader;
  readonly court: CaseworkCourtPort;
  readonly responses: FormResponses;
  /** Increment 282: the children's subsidy agreements (finance), for `subsidy-approved`. */
  readonly subsidies?: Pick<RemovalListenerBinding, 'subsidyAgreements'>;
}

/** Increment 282: the statuses of an adoption subsidy agreement that complete the subsidy stop. */
const SUBSIDY_DONE = new Set(['approved', 'ended']);

/** One stop of the adoption planning page (`casework.adoption-stop-order`). */
export interface StopRow {
  readonly key: string;
  readonly order: number;
  readonly label: string;
  readonly requires: readonly string[];
  readonly complete: string;
}

export interface StopState extends Omit<StopRow, 'requires' | 'complete'> {
  readonly done: boolean;
  readonly locked: boolean;
  /** The labels of the stops to complete first (empty when open). */
  readonly waitingFor: readonly string[];
}

/** A TPR recommendation item from the records (ADP1-13): the starred items are required. */
export interface TprItem extends CaseworkCheck {
  readonly required: boolean;
  /** The message under the item when it is not met (ADP1-30). */
  readonly message: string;
}

/** The stops in order; a tenant provisioned before increment 280 uses the product default. */
export async function stopOrder(tx: Tx, defs: DefinitionReader): Promise<StopRow[]> {
  let outputs: readonly Readonly<Record<string, unknown>>[];
  try {
    outputs = (await defs.decide(tx, STOP_ORDER_TABLE, { program: 'adoption' })).outputs;
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
    outputs = evaluate(ADOPTION_STOP_ORDER, { program: 'adoption' }).outputs;
  }
  return outputs
    .map((o) => ({
      key: String(o['stop'] ?? ''),
      order: Number(o['order'] ?? 0),
      label: String(o['label'] ?? ''),
      requires: String(o['requires'] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      complete: String(o['complete'] ?? ''),
    }))
    .filter((s) => s.key)
    .sort((a, b) => a.order - b.order);
}

/** Every case parent with their parental rights for the child, and whether the child is legally free. */
export async function rightsOf(tx: Tx, court: CaseworkCourtPort, row: AdoptionRow) {
  const parents = (await members(tx, row.caseId))
    .filter((m) => m.roles.includes('parent'))
    .map((m) => m.personId);
  const rights = await court.parentalRightsForChild(tx, row.childPersonId);
  const ended = (p: string) =>
    rights.find((r) => r.parentPersonId === p && ENDED_RIGHTS.has(r.status) && !r.appealed);
  const free = parents.length > 0 && parents.every((p) => ended(p));
  const dates = parents.map((p) => ended(p)?.effectiveOn ?? '').filter(Boolean);
  return {
    parents,
    rights,
    legallyFree: free,
    // The child is legally free on the day the last parent's rights ended.
    legallyFreeOn: free && dates.length ? [...dates].sort().at(-1)! : null,
  };
}

/** Whether the TPR recommendation is saved, and its answers (ADP1-30). */
export async function savedRecommendation(tx: Tx, responses: FormResponses, adoptionId: string) {
  const list = await responses.list(tx, TPR_SUBJECT, adoptionId);
  return list.at(-1) ?? null;
}

/**
 * The TPR recommendation items the system fills from the records (ADP1-13, ADP1-30): court order of
 * TPR for parents, petition for TPR sent to court (a TPR or Guardianship/TPR petition), court hearing
 * occurs, primary permanency plan is adoption. All four are required to save the recommendation.
 */
export async function tprItems(
  tx: Tx,
  deps: Pick<StopsDeps, 'defs' | 'court'>,
  row: AdoptionRow,
  goalIn: (tx: Tx, defs: DefinitionReader, goal: string | null, family: string) => Promise<boolean>,
): Promise<TprItem[]> {
  const orders = await deps.court.ordersForChild(tx, row.caseId, row.childPersonId);
  const petitions = await deps.court.petitionTypesForChild(tx, row.caseId, row.childPersonId);
  const plans = await tx.db
    .select({ primary: permanencyPlan.primaryGoal })
    .from(permanencyPlan)
    .where(
      and(
        eq(permanencyPlan.caseId, row.caseId),
        eq(permanencyPlan.childPersonId, row.childPersonId),
        eq(permanencyPlan.status, 'approved'),
      ),
    );
  let primaryAdoption = false;
  for (const p of plans) if (await goalIn(tx, deps.defs, p.primary, 'adoption')) primaryAdoption = true;
  const c = (key: string, label: string, met: boolean): TprItem => ({
    key,
    label,
    met,
    detail: met ? 'From the records' : 'Not yet',
    required: true,
    message: `Please update ${label}`,
  });
  return [
    c(
      'tpr-order',
      'Court order of TPR for parents',
      orders.some((o) => o.type === 'tpr-granted'),
    ),
    c(
      'tpr-petition',
      'Petition for TPR sent to court',
      petitions.some((p) => p === 'tpr' || p === 'guardianship-tpr'),
    ),
    c('hearing', 'Court hearing occurs', orders.length > 0),
    c('primary-adoption', 'Primary permanency plan is adoption', primaryAdoption),
  ];
}

/** Whether a stop's completing fact holds (`complete` column of the stop-order table). */
async function completed(tx: Tx, deps: StopsDeps, row: AdoptionRow, fact: string): Promise<boolean> {
  if (fact === 'recommendation-saved') return Boolean(await savedRecommendation(tx, deps.responses, row.id));
  if (fact.startsWith('custody:')) {
    const values = new Set(fact.slice('custody:'.length).split('|'));
    return (await deps.court.openCustodyOnCase(tx, row.caseId)).some(
      (c) => c.childPersonId === row.childPersonId && values.has(c.custodian),
    );
  }
  if (fact === 'legally-free') return (await rightsOf(tx, deps.court, row)).legallyFree;
  // Increment 281: the planning approval is the disclosure checklist's approval (ADP3-18).
  if (fact === 'planning-approved' || fact === 'disclosure-approved')
    return row.disclosureStatus === 'approved';
  if (fact === 'break-approved') return row.breakStatus === 'approved';
  // Increment 282 (ADP3-32): the child's adoption subsidy agreement on the case is approved. Once the
  // link is broken the agreement follows the child to the adoption case (272), so the stop stays done.
  if (fact === 'subsidy-approved') return subsidyApproved(tx, deps, row);
  // Unknown facts never hold.
  return false;
}

/** Increment 282: whether the adoption's subsidy agreement is approved (the subsidy stop is done). */
export async function subsidyApproved(tx: Tx, deps: StopsDeps, row: AdoptionRow): Promise<boolean> {
  if (row.breakStatus === 'approved') return true;
  const all = (await deps.subsidies?.subsidyAgreements?.(tx, [row.childPersonId])) ?? [];
  return all.some((a) => a.program === 'adoption' && a.caseId === row.caseId && SUBSIDY_DONE.has(a.status));
}

/** Each stop with done / locked: a stop is locked until the stops it requires are done. */
export async function stopStates(tx: Tx, deps: StopsDeps, row: AdoptionRow): Promise<StopState[]> {
  const stops = await stopOrder(tx, deps.defs);
  const done = new Map<string, boolean>();
  for (const s of stops) done.set(s.key, await completed(tx, deps, row, s.complete));
  return stops.map((s) => {
    const waiting = s.requires.filter((r) => !done.get(r));
    return {
      key: s.key,
      order: s.order,
      label: s.label,
      done: Boolean(done.get(s.key)),
      locked: waiting.length > 0,
      waitingFor: waiting.map((r) => stops.find((x) => x.key === r)?.label ?? r),
    };
  });
}

/**
 * The step-order guard (increment 280): a write in a stop is refused until the stops it requires are
 * done, e.g. "Complete the TPR recommendation first." A stop the table does not list is not guarded.
 */
export async function assertStopOpen(tx: Tx, deps: StopsDeps, row: AdoptionRow, stop: string): Promise<void> {
  const stops = await stopOrder(tx, deps.defs);
  const s = stops.find((x) => x.key === stop);
  if (!s) return;
  const waiting: string[] = [];
  for (const r of s.requires) {
    const req = stops.find((x) => x.key === r);
    if (req && !(await completed(tx, deps, row, req.complete))) waiting.push(req.label);
  }
  if (waiting.length) {
    const message = `Complete the ${waiting.map((w) => w.toLowerCase()).join(' and the ')} first.`;
    throw new ValidationError(message, [{ field: 'stop', code: 'STOP_LOCKED', message }]);
  }
}

/** Increment 280: the adoption planning page at a stop (approval inbox deep links). */
export function adoptionStopLink(
  caseId: string,
  adoptionId: string | undefined,
  stop: string,
  subStep?: string,
) {
  // Increment 281: a sub-step of the stop (the adoption planning stop's Disclosure checklist).
  const sub = subStep ? `/${subStep}` : '';
  return adoptionId ? `/app/casework/cases/${caseId}/adoption/${adoptionId}/${stop}${sub}` : undefined;
}
