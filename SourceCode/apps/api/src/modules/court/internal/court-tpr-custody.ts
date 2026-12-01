import { NotFoundError } from '@ccwis/contracts';
import { courtOrder, hearing, legalAction, legalCustody, parentalRights } from '@ccwis/db';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { fieldError } from './court.access.js';
import { decideOrNone } from './court-guidance.js';
import type { HearingDetails } from './court-cjams.js';

/** Increment 267 (D12): who holds a legal custody (`court.custodian-holder`). */
export type CustodyHolderKind = 'agency' | 'other-agency' | 'person' | 'none';
export interface CustodyHolder {
  readonly holder: CustodyHolderKind;
  readonly nameRequired: boolean;
}

const KINDS: readonly CustodyHolderKind[] = ['agency', 'other-agency', 'person', 'none'];

/** The holder of one custody value; a table the agency has not loaded names a person, not required. */
export async function custodyHolder(
  tx: Tx,
  defs: DefinitionReader,
  custodian: string,
): Promise<CustodyHolder> {
  const out = await decideOrNone(tx, defs, 'court.custodian-holder', { custodian });
  const holder = KINDS.find((k) => k === out?.['holder']) ?? 'person';
  return { holder, nameRequired: out?.['nameRequired'] === true };
}

/** The holder of every custody value of the agency's list, for the custody form and grid. */
export async function custodyHolders(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
): Promise<Record<string, CustodyHolder>> {
  const keys = await codes.keys(tx, 'custodian-type');
  const entries = await Promise.all(keys.map(async (k) => [k, await custodyHolder(tx, defs, k)] as const));
  return Object.fromEntries(entries);
}

/**
 * Increment 267 (GAP2-33, ADP4-8; defect D12): a custody held by a person names that person: one on
 * the case or a typed name. A custody held by an agency takes no person.
 */
export async function assertCustodian(
  tx: Tx,
  defs: DefinitionReader,
  input: { custodian: string; custodianPersonId?: string | undefined; custodianName?: string | undefined },
): Promise<void> {
  const { holder, nameRequired } = await custodyHolder(tx, defs, input.custodian);
  const named = !!input.custodianPersonId || !!input.custodianName?.trim();
  if (nameRequired && !named)
    throw fieldError(
      'custodianPersonId',
      'CUSTODIAN_REQUIRED',
      'Name the person who holds this custody: choose a person on the case or type the name.',
    );
  if ((holder === 'agency' || holder === 'other-agency') && input.custodianPersonId)
    throw fieldError(
      'custodianPersonId',
      'AGENCY_CUSTODY',
      'An agency holds this custody; leave the person empty.',
    );
}

interface Period {
  readonly id: string;
  readonly childPersonId: string;
  readonly fromOn: string;
  readonly toOn: string | null;
}
/** Two periods share a day; an open end runs on (a period ends on the day the next one starts). */
export const periodsOverlap = (
  a: Omit<Period, 'id' | 'childPersonId'>,
  b: Omit<Period, 'id' | 'childPersonId'>,
) => a.fromOn < (b.toOn ?? '9999-12-31') && b.fromOn < (a.toOn ?? '9999-12-31');

/** Increment 267 (D12): for each record, the other records of the same child it overlaps. */
export function overlapsOf(rows: readonly Period[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of rows)
    for (const b of rows)
      if (a.id !== b.id && a.childPersonId === b.childPersonId && periodsOverlap(a, b))
        (out[a.id] ??= []).push(b.id);
  return out;
}

/**
 * Increment 267 (D12): the children's live custody on OTHER cases of the agency that overlaps a live
 * period on this case, or is open while this case has none: the screen warns, the worker decides.
 */
export async function custodyElsewhere(
  tx: Tx,
  caseId: string,
  here: readonly Period[],
  childIds: readonly string[],
): Promise<{ childPersonId: string; custodian: string; fromOn: string; toOn: string | null }[]> {
  if (!childIds.length) return [];
  const other = await tx.db
    .select({
      id: legalCustody.id,
      childPersonId: legalCustody.childPersonId,
      custodian: legalCustody.custodian,
      fromOn: legalCustody.fromOn,
      toOn: legalCustody.toOn,
    })
    .from(legalCustody)
    .where(
      and(
        inArray(legalCustody.childPersonId, [...childIds]),
        ne(legalCustody.caseId, caseId),
        isNull(legalCustody.deletedAt),
      ),
    );
  return other
    .filter((o) => {
      const mine = here.filter((h) => h.childPersonId === o.childPersonId);
      return mine.length ? mine.some((h) => periodsOverlap(h, o)) : !o.toOn;
    })
    .map(({ childPersonId, custodian, fromOn, toOn }) => ({ childPersonId, custodian, fromOn, toOn }));
}

/** Increment 267 (ADP1-24): what the TPR detail opens with after a TPR order is saved. */
export interface TprPrefill {
  readonly orderId: string;
  readonly childPersonId: string;
  /** granted | denied from the order's outcomes (`court.tpr-detail-prompt`); null: no TPR detail. */
  readonly decision: 'granted' | 'denied' | null;
  /** yes | no from the hearing type (`court.tpr-contested`); null when the type does not say. */
  readonly contested: 'yes' | 'no' | null;
  /** The petition date. */
  readonly petitionOn: string;
  /** The court order date. */
  readonly decisionOn: string;
  /** The parents whose TPR detail is still to record, with what they are to the child. */
  readonly parents: readonly { parentPersonId: string; recorded: boolean }[];
}

/**
 * The parents of the TPR detail are the parents named on the petition (Other Clients); a petition
 * naming none takes every parent on the case.
 */
export async function tprPrefill(
  tx: Tx,
  defs: DefinitionReader,
  orderId: string,
  caseParentsOf: (caseId: string) => Promise<readonly string[]>,
): Promise<TprPrefill> {
  const [row] = await tx.db
    .select({ order: courtOrder, hearing, action: legalAction })
    .from(courtOrder)
    .innerJoin(hearing, eq(hearing.id, courtOrder.hearingId))
    .innerJoin(legalAction, eq(legalAction.id, hearing.legalActionId))
    .where(eq(courtOrder.id, orderId));
  if (!row) throw new NotFoundError('Court order not found');
  const { order, action } = row;
  const caseParents = await caseParentsOf(order.caseId);
  let decision: TprPrefill['decision'] = null;
  for (const outcome of order.outcomes ?? []) {
    const d = (await decideOrNone(tx, defs, 'court.tpr-detail-prompt', { outcome }))?.['decision'];
    if (d === 'granted' || d === 'denied') {
      decision = d;
      if (d === 'granted') break;
    }
  }
  const types = [row.hearing.type, ...((row.hearing.details as HearingDetails | null)?.hearingTypes ?? [])];
  let contested: TprPrefill['contested'] = null;
  for (const hearingType of types) {
    const c = (await decideOrNone(tx, defs, 'court.tpr-contested', { hearingType }))?.['contested'];
    if (c === 'yes' || c === 'no') {
      contested = c;
      break;
    }
  }
  const named = action.otherClientPersonIds.filter((id) => caseParents.includes(id));
  const parentIds = named.length ? named : [...caseParents];
  const recorded = parentIds.length
    ? await tx.db
        .select({ parentPersonId: parentalRights.parentPersonId })
        .from(parentalRights)
        .where(
          and(
            eq(parentalRights.childPersonId, action.childPersonId),
            inArray(parentalRights.parentPersonId, parentIds),
          ),
        )
    : [];
  return {
    orderId,
    childPersonId: action.childPersonId,
    decision,
    contested,
    petitionOn: action.filedOn,
    decisionOn: order.orderedOn,
    parents: parentIds.map((parentPersonId) => ({
      parentPersonId,
      recorded: recorded.some((r) => r.parentPersonId === parentPersonId),
    })),
  };
}
