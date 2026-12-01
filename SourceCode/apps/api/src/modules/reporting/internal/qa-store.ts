import { ConcurrencyConflictError, NotFoundError } from '@ccwis/contracts';
import { qaCycle, qaReview } from '@ccwis/db';
import type { FormDefinition } from '@ccwis/engine-forms';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** Shared reads and writes of QA cycles and reviews (increments 52, 163). */
export type Cycle = typeof qaCycle.$inferSelect;
export type Review = typeof qaReview.$inferSelect;

/** The instrument of cycles created before increment 163. */
export const LEGACY_INSTRUMENT = 'reporting.qa-case-review';
export const REVIEW_WORKFLOW = 'reporting.qa-review';
export const SETTINGS = 'reporting.qa-review-settings';
export const APPLICABILITY = 'reporting.qa-item-applicability';
export const ROLLUP = 'reporting.qa-outcome-rollup';

export async function loadCycle(tx: Tx, id: string): Promise<Cycle> {
  const [row] = await tx.db.select().from(qaCycle).where(eq(qaCycle.id, id));
  if (!row) throw new NotFoundError('QA cycle not found');
  return row;
}

export async function loadReview(tx: Tx, id: string): Promise<Review> {
  const [row] = await tx.db.select().from(qaReview).where(eq(qaReview.id, id));
  if (!row) throw new NotFoundError('Review not found');
  return row;
}

/** A setting of `reporting.qa-review-settings` (instrument, share-with-case-team). */
export async function reviewSetting(tx: Tx, defs: DefinitionReader, setting: string): Promise<string> {
  return String((await defs.decide(tx, SETTINGS, { setting })).outputs[0]?.['value'] ?? '');
}

/** The cycle's instrument at the version fixed when it was created. */
export async function instrumentOf(
  tx: Tx,
  defs: DefinitionReader,
  cycle: Cycle,
): Promise<{ key: string; version: number; form: FormDefinition }> {
  const key = cycle.instrumentKey ?? LEGACY_INSTRUMENT;
  if (cycle.instrumentVersion === null) {
    const current = await defs.form(tx, key);
    return { key, version: current.version, form: current.definition };
  }
  return { key, version: cycle.instrumentVersion, form: await defs.formAt(tx, key, cycle.instrumentVersion) };
}

/** The review workflow the cycle's reviews follow (current for cycles before increment 163). */
export async function reviewWorkflowOf(
  tx: Tx,
  defs: DefinitionReader,
  cycle: Cycle,
): Promise<WorkflowDefinition> {
  return cycle.reviewWorkflowVersion === null
    ? (await defs.currentWorkflow(tx, REVIEW_WORKFLOW)).definition
    : defs.workflowAt(tx, REVIEW_WORKFLOW, cycle.reviewWorkflowVersion);
}

/** Saves a review at the version read (optimistic lock, §4). */
export async function saveReview(tx: Tx, current: Review, changes: Partial<Review>): Promise<Review> {
  const [row] = await tx.db
    .update(qaReview)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(qaReview.id, current.id), eq(qaReview.version, current.version)))
    .returning();
  if (!row) throw new ConcurrencyConflictError('Someone else changed this review. Reload it.');
  return row;
}
