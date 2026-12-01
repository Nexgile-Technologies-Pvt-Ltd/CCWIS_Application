import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonDirectory } from '../../person/person.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import { addHours, type DefinitionReader, type Timers } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { caseworkHours } from './casework.store.js';
import { REVIEW_DUE_TABLE, type ReviewDueRule, reviewDueOn } from './permanency-plan-facts.js';
import { activeRemovals } from './removal.store.js';

/** The plan's periodic review timer (one per child). */
export const reviewKey = (childId: string) => `permanency-review:${childId}`;

interface Deps {
  readonly defs: DefinitionReader;
  readonly timers: Timers;
  readonly persons: PersonDirectory;
  readonly calendar: TenantCalendar;
}

/** Increment 265 (decision Q4): the review rule for a plan in this status (`casework.permanency-review-due`). */
export async function reviewRule(
  tx: Tx,
  defs: DefinitionReader,
  planStatus: string,
): Promise<ReviewDueRule & { ref: string }> {
  const r = await defs.decide(tx, REVIEW_DUE_TABLE, { planStatus });
  const out = r.outputs[0] ?? {};
  return {
    basis: String(out['basis'] ?? 'none'),
    days: Number(out['days'] ?? 0),
    ref: `${r.tableKey}@v${r.tableVersion}`,
  };
}

/**
 * Increment 265: the start day (agency time zone) of the child's latest open removal: approved
 * and not ended (in care, or an exit waiting for the supervisor). Null without one (GAP4-32).
 */
export async function latestOpenRemovalOn(
  tx: Tx,
  calendar: TenantCalendar,
  caseId: string,
  childPersonId: string,
): Promise<string | null> {
  const latest = (await activeRemovals(tx, caseId))
    .filter((r) => r.childPersonId === childPersonId && r.status !== 'submitted')
    .map((r) => r.removedAt)
    .sort((x, y) => y.getTime() - x.getTime())[0];
  if (!latest) return null;
  const timeZone = await calendar.timeZone(tx);
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(latest);
}

/**
 * The next periodic review is due (approval of a plan or of a review that keeps it; increment 235).
 * Increment 265 (decision Q4): the work list's timer is due on the plan's review due date
 * (`casework.permanency-review-due`): with the default, 180 days after the start of the child's
 * latest open removal, and no timer without an open removal. The basis `plan-approval` keeps
 * the earlier rule (`permanency-review` hours after `from`).
 */
export async function restartReviewTimer(
  tx: Tx,
  deps: Deps,
  plan: { caseId: string; childPersonId: string },
  caseNumber: string,
  from: Date,
): Promise<void> {
  await deps.timers.satisfy(tx, plan.caseId, reviewKey(plan.childPersonId));
  const rule = await reviewRule(tx, deps.defs, 'approved');
  let dueAt: Date;
  let ruleRef: string;
  if (rule.basis === 'plan-approval') {
    const due = await caseworkHours(tx, deps.defs, 'permanency-review');
    dueAt = addHours(from, due.hours);
    ruleRef = due.ref;
  } else {
    const removedOn = await latestOpenRemovalOn(tx, deps.calendar, plan.caseId, plan.childPersonId);
    const dueOn = reviewDueOn(rule, { latestOpenRemovalOn: removedOn, approvedOn: null });
    if (!dueOn) return;
    dueAt = new Date(`${dueOn}T12:00:00Z`);
    ruleRef = rule.ref;
  }
  const [child] = await deps.persons.summaries(tx, [plan.childPersonId]);
  await deps.timers.start(tx, {
    recordType: SERVICE_CASE_RECORD,
    recordId: plan.caseId,
    key: reviewKey(plan.childPersonId),
    label: `Permanency plan review · ${child ? `${child.givenName} ${child.familyName}` : 'child'} · ${caseNumber}`,
    dueAt,
    ownerUserId: tx.actor.userId,
    ruleRef,
  });
}
