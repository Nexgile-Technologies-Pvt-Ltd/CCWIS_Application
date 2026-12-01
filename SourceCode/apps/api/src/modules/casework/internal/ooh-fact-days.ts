/** Demo validation of video 15 (B15): the day and the child an out-of-home rail fact counts for. */
import type { OohFactScope } from './ooh-fact-port.js';

/** "Service log (payments)" (B15) counts from the actual start, else the referral day, else the
 * estimated start (a service referred today counted only from tomorrow's estimate before). */
type LogDays = {
  readonly actualStart: string | null;
  readonly referredOn?: string | null;
  readonly plannedStart: string;
};
export const serviceLogFactDay = (l: LogDays): string => l.actualStart ?? l.referredOn ?? l.plannedStart;

/**
 * The child a social history record is about: its `child` answer when it names a child of the
 * scope; a record from before the per-child form (increment 247) is case-wide (null).
 */
type Answers = Readonly<Record<string, unknown>>;
export function socialHistoryChild(
  answers: Answers,
  scope: Pick<OohFactScope, 'childPersonIds'>,
): string | null {
  const child = answers['child'];
  return typeof child === 'string' && scope.childPersonIds.includes(child) ? child : null;
}
