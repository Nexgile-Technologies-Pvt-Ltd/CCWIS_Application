import { ConcurrencyConflictError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { transitionPlan } from '@ccwis/db';
import type { FormDefinition, FormResponse, GridRow } from '@ccwis/engine-forms';
import { and, desc, eq } from 'drizzle-orm';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import type { CaseworkCheck } from '../casework.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { missingIn } from './transition-plan-sources.js';

/**
 * Increment 240 (B14): the youth transition plan rows and the rules every write shares (the
 * versions of a youth, optimistic updates, the audit entry, the submit checks).
 */
export type TransitionPlanRow = typeof transitionPlan.$inferSelect;

export const TRANSITION_PLAN_WORKFLOW = 'casework.transition-plan';
export const TRANSITION_PLAN_KIND = 'casework.transition-plan';
export const TRANSITION_PLAN_ELIGIBILITY = 'casework.transition-plan-eligibility';
export const PLAN_TIME_FRAME_TABLE = 'casework.plan-time-frame';
export const IN_PROGRESS = ['draft', 'submitted', 'returned'];
export const EDITABLE = ['draft', 'returned'];
/** The document subcategory the "obtained on original document" box needs (B14 YTP MEETING). */
export const YOUTH_SIGNED = 'youth-signed';
export const YOUTH_SIGNED_MESSAGE = 'Please select Youth signed document';

/** Who acts, with the capabilities and the permissions the automatic fields are read with. */
export interface TransitionPlanActor {
  readonly actor: ActorContext;
  readonly caps: readonly string[];
  readonly permissions: ReadonlySet<string>;
}

/** A document uploaded on the YTP MEETING page (the grid's row). */
export interface TransitionPlanDocument {
  readonly documentId: string;
  /** DOCUMENT NAME: the stored document's title. */
  readonly name: string;
  /** DOCUMENT TITLE: what the worker calls it here. */
  readonly title: string;
  /** DOCUMENT DATE: the day it was attached. */
  readonly date: string;
  /** CATEGORY: the document's category key; SUBCATEGORY: a `ytp-document-subcategory` key. */
  readonly category: string;
  readonly subcategory: string;
}

export type Sections = Readonly<Record<string, FormResponse>>;
export const sectionsOf = (p: TransitionPlanRow) => (p.sections ?? {}) as Sections;
export const documentsOf = (p: TransitionPlanRow) => (p.documents ?? []) as TransitionPlanDocument[];

export function fieldError(field: string, code: string, message: string) {
  return new ValidationError(message, [{ field, code, message }]);
}

export async function loadPlan(tx: Tx, id: string): Promise<TransitionPlanRow> {
  const [row] = await tx.db.select().from(transitionPlan).where(eq(transitionPlan.id, id));
  if (!row) throw new NotFoundError('Youth transition plan not found');
  return row;
}

/** Versions of a case (or of one youth), newest first. */
export function planVersions(tx: Tx, caseId: string, youthPersonId?: string): Promise<TransitionPlanRow[]> {
  return tx.db
    .select()
    .from(transitionPlan)
    .where(
      youthPersonId
        ? and(eq(transitionPlan.caseId, caseId), eq(transitionPlan.youthPersonId, youthPersonId))
        : eq(transitionPlan.caseId, caseId),
    )
    .orderBy(desc(transitionPlan.versionNo));
}

export async function updatePlan(
  tx: Tx,
  plan: TransitionPlanRow,
  set: Partial<typeof transitionPlan.$inferInsert>,
) {
  const [updated] = await tx.db
    .update(transitionPlan)
    .set({ ...set, version: plan.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(transitionPlan.id, plan.id), eq(transitionPlan.version, plan.version)))
    .returning();
  if (!updated)
    throw new ConcurrencyConflictError(
      'Someone else changed this youth transition plan. Reload it and try again.',
    );
  return updated;
}

export function auditPlan(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
  return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
}

/** The pages whose required answers are all given (the menu's done marks). */
export function doneSections(form: FormDefinition, plan: TransitionPlanRow): string[] {
  const saved = sectionsOf(plan);
  return form.sections
    .filter((s) => saved[s.key] && missingIn(form, s.key, saved[s.key]).length === 0)
    .map((s) => s.key);
}

/** Whether the youth's signature box needs a youth signed document that is not uploaded yet. */
export function needsSignedDocument(plan: TransitionPlanRow, meeting?: FormResponse): boolean {
  const answers = meeting ?? sectionsOf(plan)['meeting'] ?? {};
  return (
    answers['youthSignedOriginal'] === true && !documentsOf(plan).some((d) => d.subcategory === YOUTH_SIGNED)
  );
}

/** The submit guards: the youth's age, every required answer, and the youth signed document. */
export function planChecks(
  form: FormDefinition,
  plan: TransitionPlanRow,
  ageOk: boolean,
  minAge: number,
): CaseworkCheck[] {
  const saved = sectionsOf(plan);
  const missing = form.sections
    .map((s) => ({ label: s.label, n: missingIn(form, s.key, saved[s.key]).length }))
    .filter((x) => x.n > 0);
  const signed = !needsSignedDocument(plan);
  return [
    {
      key: 'youth-age',
      label: `The youth is ${minAge} or over`,
      met: ageOk,
      detail: ageOk ? 'Old enough for a youth transition plan' : `The youth is under ${minAge}`,
    },
    {
      key: 'required-answered',
      label: 'Every required answer is given',
      met: missing.length === 0,
      detail: missing.length === 0 ? 'All given' : `Missing in ${missing.map((m) => m.label).join(', ')}`,
    },
    {
      key: 'youth-signed-document',
      label: 'The youth signed document is uploaded when the youth signed the original',
      met: signed,
      detail: signed ? 'Nothing missing' : YOUTH_SIGNED_MESSAGE,
    },
  ];
}

/** A grid row list of a stored page (empty when none). */
export const rowsOf = (answers: FormResponse | undefined, key: string) =>
  (Array.isArray(answers?.[key]) ? answers[key] : []) as readonly GridRow[];
