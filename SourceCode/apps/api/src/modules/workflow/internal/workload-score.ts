import { ValidationError } from '@ccwis/contracts';
import { type DecisionTable, evaluate } from '@ccwis/engine-rules';

/**
 * Increment 165: the arithmetic of the workload view, from configuration (PR5). Weights come from
 * `work.workload-weights`, the standard from `work.caseload-standards`, the due-soon window and the
 * "near" share from `work.workload-settings`. Pure: no database, no clock.
 */
export interface WorkloadConfig {
  readonly weights: DecisionTable | null;
  readonly standards: DecisionTable | null;
  readonly dueSoonDays: number;
  readonly nearPercent: number;
}

export type StandardStatus = 'no-standard' | 'within' | 'near' | 'over';
export type DueState = 'overdue' | 'due-soon' | 'later';

/** The text a supervisor reads (never colour alone). */
export const STANDARD_LABEL: Record<StandardStatus, string> = {
  'no-standard': 'No standard set',
  within: 'Within standard',
  near: 'Near standard',
  over: 'Over standard',
};

const DAY = 86_400_000;

/** An item's weight: the first matching row of the weights table, 1 when there is no table. */
export function weightOf(config: WorkloadConfig, kind: string, subKind: string | null): number {
  if (!config.weights) return 1;
  const value = evaluate(config.weights, { kind, subKind }).outputs[0]?.['weight'];
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    const message = `work.workload-weights gives an invalid weight for ${kind}.`;
    throw new ValidationError(message, [{ field: 'weight', code: 'INVALID', message }]);
  }
  return value;
}

/** The worker's standard: the lowest any of their roles sets; null when none sets one. */
export function standardOf(config: WorkloadConfig, roleKeys: readonly string[]): number | null {
  if (!config.standards) return null;
  let lowest: number | null = null;
  for (const role of roleKeys) {
    const value = evaluate(config.standards, { role }).outputs[0]?.['standard'];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0)
      lowest = lowest === null ? value : Math.min(lowest, value);
  }
  return lowest;
}

/** The score against the standard: over above it, near from `nearPercent` of it, else within. */
export function standardStatus(score: number, standard: number | null, nearPercent: number): StandardStatus {
  if (standard === null) return 'no-standard';
  if (score > standard) return 'over';
  if (score * 100 >= standard * nearPercent) return 'near';
  return 'within';
}

/** A due date against now: overdue, due within the window, or later. */
export function dueState(dueAt: Date, now: Date, dueSoonDays: number): DueState {
  if (dueAt < now) return 'overdue';
  if (dueAt.getTime() < now.getTime() + dueSoonDays * DAY) return 'due-soon';
  return 'later';
}

/** Scores are shown to one decimal (weights may be fractional, e.g. 1.5). */
export const roundScore = (n: number): number => Math.round(n * 10) / 10;
