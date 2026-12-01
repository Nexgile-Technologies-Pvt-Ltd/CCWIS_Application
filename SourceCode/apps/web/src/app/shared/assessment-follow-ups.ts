import type { RailFollowUp } from '@ccwis/design/angular';
import type { CaseFollowUp } from '../core/api/casework-assessment-types';

/**
 * Increment 205 (A-19): the form rail's "Linked follow-ups" — every follow-up still open on the
 * case, and the ones the open assessment raised (done or not). An open one whose assessment can be
 * started on the case carries the action "Start the assessment".
 */
export function railFollowUps(
  items: readonly CaseFollowUp[] | undefined,
  instanceId: string | null,
  canStart: (template: string) => boolean,
  date: (iso: string) => string,
): RailFollowUp[] {
  return (items ?? [])
    .filter((f) => f.status === 'open' || (!!instanceId && f.raisedBy === instanceId))
    .map((f) => {
      const done = f.status === 'done';
      const raisedHere = !!instanceId && f.raisedBy === instanceId;
      const detail = [done ? 'done' : `due ${date(f.dueAt)}`, raisedHere ? 'raised by this assessment' : '']
        .filter(Boolean)
        .join(', ');
      return {
        key: f.key,
        label: f.label,
        detail: `(${detail})`,
        done,
        ...(!done && f.template && canStart(f.template) ? { action: 'Start the assessment' } : {}),
      };
    });
}

/** The template a linked follow-up starts, or null. */
export function followUpTemplate(items: readonly CaseFollowUp[] | undefined, key: string): string | null {
  return (items ?? []).find((f) => f.key === key)?.template || null;
}
