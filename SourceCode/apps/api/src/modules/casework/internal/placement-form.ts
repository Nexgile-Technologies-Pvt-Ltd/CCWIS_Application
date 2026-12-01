import { placement, removalEpisode } from '@ccwis/db';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { arrangements, fieldError } from './removal.store.js';

/**
 * Increment 176: the CJAMS Add Provider form (FD 15 ¶178-184, img9; MAP r252-257; S-GAP r56):
 * referral, response, structure, relationship and luggage. Optional in the API so integrations keep
 * working; the screen asks every field CJAMS marks required.
 */
const code = z.string().trim().min(1).max(64);
const yesNo = z.enum(['yes', 'no']);
export const PlacementDetailsBody = z.object({
  referralSentOn: z.string().date().optional(),
  description: z.string().trim().max(4000).optional(),
  responseAccepted: yesNo.optional(),
  declineReason: code.optional(),
  responseComments: z.string().trim().max(4000).optional(),
  structure: code.optional(),
  relationshipToChild: code.optional(),
  luggage: z
    .object({ had: yesNo, newPurchased: yesNo.optional(), comments: z.string().trim().max(4000).optional() })
    .optional(),
  /**
   * Increment 243 (B6): "Child has been placed with a provider outside his/her jurisdiction". The
   * AFCARS location and jurisdiction stay on the placement; the check box opens them.
   */
  outsideJurisdiction: z.boolean().optional(),
});
export type PlacementDetails = z.infer<typeof PlacementDetailsBody>;

/** Increment 266: the exit's own answers, kept under `details.exit` by the exit request. */
export interface PlacementExitPart {
  readonly luggage?: { had: 'yes' | 'no'; comments?: string };
  readonly justification?: string;
}
export const exitPart = (details: unknown): PlacementExitPart =>
  ((details as { exit?: PlacementExitPart } | null)?.exit ?? {}) as PlacementExitPart;

/** Placements that hold the child's time: everything but a declined referral and a voided record. */
const HOLDS_TIME = ['submitted', 'approved', 'returned', 'ended'];

/** Checks the CJAMS fields given; a declined response needs its reason (S-GAP r56). */
export async function validateDetails(tx: Tx, codes: CodeTableReader, d: PlacementDetails, today: string) {
  if (d.responseAccepted === 'no' && !d.declineReason)
    throw fieldError('declineReason', 'REQUIRED', 'Give the reason the provider declined.');
  // Increment 243 (B6): a decline needs Reason for Decline* and Comments*.
  if (d.responseAccepted === 'no' && !d.responseComments?.trim())
    throw fieldError('responseComments', 'REQUIRED', 'Add comments about the provider’s decline.');
  if (d.referralSentOn && d.referralSentOn > today)
    throw fieldError('referralSentOn', 'IN_FUTURE', 'The referral date cannot be in the future.');
  await assertCodes(tx, codes, [
    { field: 'declineReason', table: 'placement-decline-reason', value: d.declineReason ?? null },
    { field: 'structure', table: 'placement-structure', value: d.structure ?? null },
    { field: 'relationshipToChild', table: 'placement-relationship', value: d.relationshipToChild ?? null },
  ]);
}

/** The AFCARS setting a CJAMS structure stands for (`casework.placement-structure`), or ''. */
export async function settingOfStructure(tx: Tx, defs: DefinitionReader, structure: string): Promise<string> {
  const out = (await defs.decide(tx, 'casework.placement-structure', { structure })).outputs[0];
  return String(out?.['setting'] ?? '');
}

/**
 * No overlapping placements for the same child (FD 15 ¶196): the range [start, end) may not meet
 * any other placement's range on any of the child's removals; an open placement runs on, and one
 * with a pending exit runs to its exit.
 */
export async function assertNoOverlap(
  tx: Tx,
  childPersonId: string,
  startAt: Date,
  endAt: Date | null,
  exceptId?: string,
): Promise<void> {
  const rows = await tx.db
    .select({
      id: placement.id,
      startAt: placement.startAt,
      endAt: placement.endAt,
      exitAt: placement.exitAt,
      pendingAction: placement.pendingAction,
    })
    .from(placement)
    .innerJoin(removalEpisode, eq(removalEpisode.id, placement.episodeId))
    .where(
      and(
        eq(removalEpisode.childPersonId, childPersonId),
        inArray(placement.status, HOLDS_TIME),
        exceptId ? ne(placement.id, exceptId) : undefined,
      ),
    );
  for (const r of rows) {
    const otherEnd = r.endAt ?? (r.pendingAction === 'exit' ? r.exitAt : null);
    if (overlapsToMinute(startAt, endAt, r.startAt, otherEnd))
      throw fieldError(
        'startAt',
        'OVERLAP',
        r.endAt || r.pendingAction === 'exit'
          ? 'This placement overlaps another placement of the child. Change the dates.'
          : 'The child has a current placement. Exit the current placement first.',
      );
  }
}

const MINUTE = 60_000;
const toMinute = (at: Date | null) => (at ? Math.floor(at.getTime() / MINUTE) : Infinity);

/**
 * Increment 243 (B6: "An overlap with another placement for the child is blocked, to the minute"):
 * whether [aStart, aEnd) and [bStart, bEnd) share a minute. Seconds are dropped, so a placement may
 * begin in the minute the other one ends, and not a minute earlier; an open end runs on.
 */
export function overlapsToMinute(aStart: Date, aEnd: Date | null, bStart: Date, bEnd: Date | null): boolean {
  return toMinute(aStart) < toMinute(bEnd) && toMinute(bStart) < toMinute(aEnd);
}

/** `YYYY-MM-DD` of an instant in a time zone. */
export const localDay = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

/**
 * What an exit type means (`casework.placement-exit-type`): whether it ends the removal, and the end
 * reason. Increment 266: the reasons it offers (empty: every value) and whether the worker confirms.
 */
export async function exitTypeRule(tx: Tx, defs: DefinitionReader, exitType: string) {
  const out = (await defs.decide(tx, 'casework.placement-exit-type', { exitType })).outputs[0] ?? {};
  return {
    endsRemoval: out['endsRemoval'] === true,
    endReason: String(out['endReason'] ?? ''),
    reasons: String(out['reasons'] ?? '')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean),
    confirm: out['confirm'] === true,
  };
}

/** The AFCARS exit reason (discharge-reason) of a placement exit reason, or '' (`casework.placement-exit-reason`). */
export async function dischargeReasonOf(tx: Tx, defs: DefinitionReader, reason: string): Promise<string> {
  const out = (await defs.decide(tx, 'casework.placement-exit-reason', { reason })).outputs[0];
  return String(out?.['dischargeReason'] ?? '');
}

/**
 * Increment 286 (found by the guardianship live walk, GAP4-17…4-19): the agreement start bounds the
 * exit from the care that the agreement follows only. A re-entry removal that begins after the
 * agreement start (the child comes back into care while the guardianship runs, under a suspension)
 * ends with an exit back to the guardians after that start, so it has no bound. Returns the bound
 * for an exit from a removal that began on `removedOn`, or null.
 */
export function exitBound(agreementStartOn: string | null, removedOn: string): string | null {
  return agreementStartOn && removedOn <= agreementStartOn ? agreementStartOn : null;
}

/**
 * The exit cannot be after the adoption or guardianship agreement start (S-GAP r94, S-ADP r101;
 * ADP4-11 "there can be no overlapping"). Increment 266: worded for the subsidy agreement; the
 * start comes from the registered PlacementDateSource (re-pointed to the new agreement in 274/282).
 */
export async function assertExitBeforeAgreement(
  tx: Tx,
  defs: DefinitionReader,
  startOn: string | null,
  /** The exit's day and the day its removal began (increment 286: exitBound). */
  days: { exitOn: string; removedOn: string },
): Promise<void> {
  const guard = await defs.decide(tx, 'casework.placement-date-guards', { guard: 'exit-before-agreement' });
  const agreementStartOn = exitBound(startOn, days.removedOn);
  if (guard.outputs[0]?.['applies'] !== true || !agreementStartOn || days.exitOn <= agreementStartOn) return;
  throw fieldError(
    'exitAt',
    'AFTER_AGREEMENT_START',
    'The placement exit cannot be after the subsidy agreement start date (' +
      agreementStartOn +
      '): care and the agreement may not overlap.',
  );
}

/**
 * Whether the removal has a living arrangement still open. Increment 184 (OOH-42): a permanent exit
 * is refused when it is sent, as the supervisor's approval would be.
 */
export const OPEN_ARRANGEMENT = () =>
  fieldError(
    'exitType',
    'OPEN_LIVING_ARRANGEMENT',
    'The child has an open living arrangement. End it first; then send this exit.',
  );
export async function hasOpenArrangement(tx: Tx, episodeId: string): Promise<boolean> {
  return (await arrangements(tx, [episodeId])).some((a) => !a.endAt && a.status !== 'returned');
}
