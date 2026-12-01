import { timer } from '@ccwis/db';
import { and, desc, eq, inArray, like } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DecisionResult, Scalar } from '@ccwis/engine-rules';
import { FOLLOW_UP_TIMER, followUpOf, sourceOf } from './follow-up-dates.js';

/** The rule reader (`DefinitionReader.decide`), typed here so workflow.api can re-export this file. */
type Reader = {
  decide(tx: Tx, key: string, facts: Readonly<Record<string, Scalar>>): Promise<DecisionResult>;
};
const OPEN = ['open', 'overdue'] as const;
const TEMPLATE_RULE = 'assessment.follow-up-template';
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The assessment that fulfils a follow-up kind, its label and when it counts as done (rule data). */
export async function followUpTemplate(tx: Tx, defs: Reader, followUp: string) {
  const r = await defs.decide(tx, TEMPLATE_RULE, { followUp });
  const row = r.outputs[0] ?? {};
  return {
    template: text(row['template']),
    label: text(row['label']) || followUp,
    doneOn: text(row['doneOn']) === 'saved' ? ('saved' as const) : ('approved' as const),
  };
}

/**
 * Increment 205: a follow-up assessment saved, completed or approved on a record marks the open
 * follow-up due items it fulfils as done (`assessment.follow-up-template`: the template, and
 * whether saving it is enough or it must be approved; `completed` counts as approved).
 */
export async function followUpsDone(
  tx: Tx,
  defs: Reader,
  input: { readonly recordId: string; readonly template: string; readonly status: string },
): Promise<string[]> {
  const open = await tx.db
    .select({ id: timer.id, key: timer.key, recordType: timer.recordType })
    .from(timer)
    .where(
      and(
        eq(timer.recordId, input.recordId),
        like(timer.key, `${FOLLOW_UP_TIMER}:%`),
        inArray(timer.status, [...OPEN]),
      ),
    );
  const approved = input.status === 'approved' || input.status === 'completed';
  const done: string[] = [];
  for (const t of open) {
    const rule = await followUpTemplate(tx, defs, followUpOf(t.key));
    if (rule.template !== input.template || (rule.doneOn === 'approved' && !approved)) continue;
    await tx.db
      .update(timer)
      .set({ status: 'satisfied', satisfiedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(timer.id, t.id));
    done.push(followUpOf(t.key));
    await tx.audit({
      action: 'workflow.assessment-follow-up-done',
      entityType: t.recordType,
      entityId: input.recordId,
      after: { followUp: followUpOf(t.key), template: input.template, status: input.status },
    });
  }
  return done;
}

/** One follow-up due item on a case, for the form rail's "linked follow-ups" (increment 205). */
export interface CaseFollowUp {
  readonly key: string;
  readonly followUp: string;
  readonly label: string;
  /** The assessment that fulfils it (start it from the rail). */
  readonly template: string;
  readonly dueAt: string;
  readonly status: 'open' | 'done';
  /** The assessment instance (or person record) that raised it. */
  readonly raisedBy: string | null;
}

/** The record's follow-up due items: every open one and the ones done, newest first. */
export async function caseFollowUps(tx: Tx, defs: Reader, recordId: string): Promise<CaseFollowUp[]> {
  const rows = await tx.db
    .select()
    .from(timer)
    .where(
      and(
        eq(timer.recordId, recordId),
        like(timer.key, `${FOLLOW_UP_TIMER}:%`),
        inArray(timer.status, [...OPEN, 'satisfied']),
      ),
    )
    .orderBy(desc(timer.createdAt))
    .limit(50);
  const out: CaseFollowUp[] = [];
  for (const r of rows) {
    const rule = await followUpTemplate(tx, defs, followUpOf(r.key));
    out.push({
      key: r.key,
      followUp: followUpOf(r.key),
      label: r.label.split(' · ')[0] ?? r.label,
      template: rule.template,
      dueAt: r.dueAt.toISOString(),
      status: r.status === 'satisfied' ? 'done' : 'open',
      raisedBy: sourceOf(r.key),
    });
  }
  return out;
}
