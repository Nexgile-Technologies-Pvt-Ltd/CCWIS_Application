import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { exitBound, exitTypeRule, localDay } from './placement-form.js';
import type { RemovalListeners } from './removal-listeners.js';
import { fieldError, loadRemoval, type PlacementRow } from './removal.store.js';

export interface PlacementExitInput {
  readonly exitAt: string;
  readonly exitType: string;
  readonly exitReason: string;
  readonly comments?: string | undefined;
  /** AFCARS (g)(4) when the exit reason means a transfer (code transfer-agency). */
  readonly transferAgency?: string | undefined;
  /**
   * Increment 266 (GAP2-31, GAP4-27, ADP4-11): "Did the child have luggage before their removal was
   * exited?" and the least restrictive explanation (pre-filled from the placement). Optional in the
   * API so integrations keep working; the screen asks both, as the reference does.
   */
  readonly luggage?: { had: 'yes' | 'no'; comments?: string | undefined } | undefined;
  readonly justification?: string | undefined;
}

/** Increment 266: what the exit form offers for each exit type (`casework.placement-exit-type`). */
export interface ExitTypeOption {
  readonly key: string;
  readonly endsRemoval: boolean;
  readonly confirm: boolean;
  /** The Reason for exit keys offered, in order; empty offers every value. */
  readonly reasons: readonly string[];
}

/** Increment 266: the exit's own answers, kept under `details.exit` (no new column). */
export function exitDetails(input: PlacementExitInput): Record<string, unknown> {
  const comments = input.luggage?.comments?.trim();
  return {
    ...(input.luggage ? { luggage: { had: input.luggage.had, ...(comments ? { comments } : {}) } } : {}),
    ...(input.justification?.trim() ? { justification: input.justification.trim() } : {}),
  };
}

/** Increment 266: the Reason for exit must be one the exit type offers (an empty list offers all). */
export function assertReasonOffered(offered: readonly string[], reason: string): void {
  if (offered.length && !offered.includes(reason))
    throw fieldError('exitReason', 'NOT_FOR_EXIT_TYPE', 'Choose a reason for exit this exit type offers.');
}

/** Increment 266: a returned exit leaves nothing of itself on the placement. */
export const CLEARED_EXIT = {
  exitAt: null,
  exitType: null,
  exitReason: null,
  exitComments: null,
  revision: null,
} as const;
export function withoutExit(details: unknown): Record<string, unknown> {
  const { exit: _returned, ...rest } = (details ?? {}) as Record<string, unknown>;
  return rest;
}

export interface ExitOptionDeps {
  readonly codes: CodeTableReader;
  readonly defs: DefinitionReader;
  readonly calendar: TenantCalendar;
  readonly listeners: RemovalListeners;
}

/**
 * Increment 266 (GAP2-31, GAP4-26, ADP4-11): what the Exit form needs: the exit types with the
 * reasons each offers and whether it ends the removal (confirm first), today in the agency's time
 * zone (no future exit dates), the earliest exit (the placement start) and the child's subsidy
 * agreement start, which the exit may not pass (no overlap between care and the agreement).
 *
 * HOOK (increments 274/282): `agreementStartOn` comes from the registered PlacementDateSource. The
 * new guardianship/adoption subsidy model registers its own source (agreement start = court order
 * date for guardianship, first payment day for adoption); nothing here changes when it does.
 */
export async function exitOptionsFor(tx: Tx, deps: ExitOptionDeps, row: PlacementRow) {
  const types: ExitTypeOption[] = [];
  for (const t of await deps.codes.values(tx, 'placement-exit-type')) {
    const rule = await exitTypeRule(tx, deps.defs, t.key);
    types.push({ key: t.key, endsRemoval: rule.endsRemoval, confirm: rule.confirm, reasons: rule.reasons });
  }
  const removal = await loadRemoval(tx, row.episodeId);
  const tz = await deps.calendar.timeZone(tx);
  const dates = await deps.listeners.placementDates(tx, removal.childPersonId);
  return {
    types,
    today: localDay(tx.now, tz),
    earliestOn: localDay(row.startAt, tz),
    // Increment 286: no bound for an exit from a re-entry after the agreement start (exitBound).
    agreementStartOn: exitBound(dates.agreementStartOn, localDay(removal.removedAt, tz)),
    justification: row.justification,
  };
}
