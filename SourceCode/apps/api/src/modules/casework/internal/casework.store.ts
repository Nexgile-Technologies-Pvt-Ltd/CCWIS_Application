import { canOversee } from '../../../common/access-scope.js';
import { ConcurrencyConflictError, ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseAccessGrant, caseMember, planItem, serviceCase, servicePlan } from '@ccwis/db';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { Tx, ActorContext } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { CASE_CONFIG_TABLE, CASEWORK_TIMERS_TABLE } from '../casework.api.js';

/** Persistence helpers for the service case aggregate (no business rules here). */
export type ServiceCaseRow = typeof serviceCase.$inferSelect;
export type ServicePlanRow = typeof servicePlan.$inferSelect;
export type PlanItemRow = typeof planItem.$inferSelect;

export async function loadCase(tx: Tx, id: string): Promise<ServiceCaseRow> {
  const [row] = await tx.db
    .select()
    .from(serviceCase)
    .where(and(eq(serviceCase.id, id), isNull(serviceCase.deletedAt)));
  if (!row) throw new NotFoundError('Service case not found');
  return row;
}

export async function saveCase(
  tx: Tx,
  current: ServiceCaseRow,
  changes: Partial<ServiceCaseRow>,
): Promise<ServiceCaseRow> {
  const [row] = await tx.db
    .update(serviceCase)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(serviceCase.id, current.id), eq(serviceCase.version, current.version)))
    .returning();
  if (!row) throw new ConcurrencyConflictError('Someone else changed this case. Reload it and try again.');
  return row;
}

/** Increment 132 (F4 phase 1): a plan version's own edits (header, candidacy form) bump its version. */
export async function savePlan(
  tx: Tx,
  current: ServicePlanRow,
  changes: Partial<ServicePlanRow>,
): Promise<ServicePlanRow> {
  const [row] = await tx.db
    .update(servicePlan)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(servicePlan.id, current.id), eq(servicePlan.version, current.version)))
    .returning();
  if (!row) throw new ConcurrencyConflictError('Someone else changed this plan. Reload it and try again.');
  return row;
}

/**
 * Data scope v0 (as D1-5): the family worker and the supervisor, plus staff who approve or assign
 * service cases. Everyone else is refused, whatever the UI shows (PR1).
 */
/** Reads sealed cases and members after an adoption broke the link (Q29-2; increment 29). */
export const SEALED_READ = 'casework.sealed.read';

/** A sealed case is closed to everyone without the sealed-records permission (Q29-2). */
export function assertNotSealed(row: ServiceCaseRow, capabilities: readonly string[]): void {
  if (row.sealedAt && !capabilities.includes(SEALED_READ)) throw new ForbiddenError('This case is sealed.');
}

/** Staff who approve or assign service cases see the cases in their data scope (increment 134, F2). */
export const CASEWORK_OVERSIGHT = ['casework.case.approve', 'casework.case.assign'];

/** Who is looking: the user and their data scope (increment 134). */
export type Viewer = Pick<ActorContext, 'userId' | 'access'>;

export function assertCanSee(row: ServiceCaseRow, actor: Viewer, capabilities: readonly string[]): void {
  assertNotSealed(row, capabilities);
  if (!involvedOrOversight(row, actor, capabilities))
    throw new ForbiddenError('This case is not assigned to you.');
}

/** The family worker, the supervisor, or oversight within the user's data scope (increment 134). */
function involvedOrOversight(row: ServiceCaseRow, actor: Viewer, capabilities: readonly string[]): boolean {
  const involved = [row.familyWorkerId, row.supervisorId].includes(actor.userId);
  return involved || canOversee(actor, capabilities, CASEWORK_OVERSIGHT, row.orgUnitId);
}

/**
 * Reading a case (increment 63, Q52-2): as `assertCanSee`, or through an open access grant whose
 * capability the user holds, e.g. a QA reviewer reading a case sampled by an open QA cycle. A grant
 * never allows casework; write paths keep `assertCanSee`.
 */
export async function assertCanRead(
  tx: Tx,
  row: ServiceCaseRow,
  actor: Viewer,
  capabilities: readonly string[],
): Promise<void> {
  assertNotSealed(row, capabilities);
  if (involvedOrOversight(row, actor, capabilities)) return;
  if (!(await hasOpenGrant(tx, row.id, capabilities)))
    throw new ForbiddenError('This case is not assigned to you.');
}

/** Whether an open access grant on the case names a capability the user holds (increment 63). */
export async function hasOpenGrant(
  tx: Tx,
  caseId: string,
  capabilities: readonly string[],
): Promise<boolean> {
  const grants = await tx.db
    .select({ capability: caseAccessGrant.capability })
    .from(caseAccessGrant)
    .where(and(eq(caseAccessGrant.caseId, caseId), isNull(caseAccessGrant.revokedAt)));
  return grants.some((g) => capabilities.includes(g.capability));
}

/** Casework on an open case is done by its family worker (one family worker per case, FD 03). */
export function assertFamilyWorker(
  row: ServiceCaseRow,
  userId: string,
  capabilities: readonly string[],
): void {
  if (row.status !== 'open' || row.sealedAt) throw new ValidationError('The case is not open for casework.');
  if (!capabilities.includes('casework.case.use') || row.familyWorkerId !== userId)
    throw new ForbiddenError('Only the assigned family worker can work on this case.');
}

/** Members of a case; a sealed member (an adopted child's birth identity) only when asked for. */
export function members(tx: Tx, caseId: string, includeSealed = false) {
  return tx.db
    .select()
    .from(caseMember)
    .where(
      and(
        eq(caseMember.caseId, caseId),
        isNull(caseMember.deletedAt),
        includeSealed ? undefined : isNull(caseMember.sealedAt),
      ),
    );
}

/** A case's plan versions, newest first; a deleted draft (increment 151) is left out. */
export function plans(tx: Tx, caseId: string): Promise<ServicePlanRow[]> {
  return tx.db
    .select()
    .from(servicePlan)
    .where(and(eq(servicePlan.caseId, caseId), isNull(servicePlan.deletedAt)))
    .orderBy(desc(servicePlan.versionNo));
}

/** The next version number: after every version, a deleted draft too (the number is not reused). */
export async function nextVersionNo(tx: Tx, caseId: string): Promise<number> {
  const [last] = await tx.db
    .select({ versionNo: servicePlan.versionNo })
    .from(servicePlan)
    .where(eq(servicePlan.caseId, caseId))
    .orderBy(desc(servicePlan.versionNo))
    .limit(1);
  return (last?.versionNo ?? 0) + 1;
}

export async function loadPlan(tx: Tx, id: string): Promise<ServicePlanRow> {
  const [row] = await tx.db
    .select()
    .from(servicePlan)
    .where(and(eq(servicePlan.id, id), isNull(servicePlan.deletedAt)));
  if (!row) throw new NotFoundError('Service plan not found');
  return row;
}

export function items(tx: Tx, planId: string): Promise<PlanItemRow[]> {
  return tx.db
    .select()
    .from(planItem)
    .where(and(eq(planItem.planId, planId), isNull(planItem.deletedAt)))
    .orderBy(asc(planItem.sortOrder), asc(planItem.createdAt));
}

/** What `casework.case-config` configures for a case type (workflow, programme, forms). */
export interface CaseConfig {
  readonly workflowKey: string;
  readonly caseLabel: string;
  readonly programArea: string;
  readonly subProgramArea: string;
  readonly planWorkflow: string;
  readonly candidacyForm: string;
  readonly closureForm: string;
  /** Timer started when the first family worker is assigned ('' for none), and its label. */
  readonly serviceTimer: string;
  readonly serviceTimerLabel: string;
  /** The case type needs an approved Plan of Safe Care to close (SEN). */
  readonly safeCarePlan: boolean;
  /** Tabs the service case page shows for this case type, besides Overview (Q19-2, increment 25). */
  readonly tabs: readonly string[];
  /** Increment 174: the intake's response time runs on the case (CJAMS risk of harm and SEN). */
  readonly responseTimer: boolean;
  /** Increment 175: the supervisor may change Program Area and Sub Area on assignment (not kinship). */
  readonly programEditable: boolean;
  /** Increment 190 (KIN-41): the header's Decision while the case is open ('' reads "In progress"). */
  readonly openDecision: string;
}

/** Every tab, for case-config versions from before increment 25. */
export const ALL_CASE_TABS = [
  'contacts',
  'plan',
  'safe-care',
  'removal',
  'permanency',
  'adoption',
  'court',
  'icwa',
  'closure',
] as const;

export async function caseConfig(tx: Tx, defs: DefinitionReader, caseType: string): Promise<CaseConfig> {
  const out = (await defs.decide(tx, CASE_CONFIG_TABLE, { caseType })).outputs[0];
  if (!out) throw new ValidationError(`No service case configuration for case type ${caseType}.`);
  const text = (k: string) => String(out[k] ?? '');
  return {
    workflowKey: text('workflowKey'),
    caseLabel: text('caseLabel'),
    programArea: text('programArea'),
    subProgramArea: text('subProgramArea'),
    planWorkflow: text('planWorkflow'),
    candidacyForm: text('candidacyForm'),
    closureForm: text('closureForm'),
    // Tables from before increment 8 have no timer column: they keep the in-home services period.
    serviceTimer: out['serviceTimer'] === undefined ? 'cihs-duration' : text('serviceTimer'),
    serviceTimerLabel: text('serviceTimerLabel') || 'In-home services period ends',
    safeCarePlan: out['safeCarePlan'] === true,
    tabs:
      out['tabs'] === undefined
        ? [...ALL_CASE_TABS]
        : text('tabs')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
    responseTimer: out['responseTimer'] === true,
    programEditable: out['programEditable'] !== false,
    openDecision: out['openDecision'] === undefined ? '' : text('openDecision'),
  };
}

/** Hours for a casework timer from `casework.timer-durations` (PR5). */
/** Increment 189: a timer's `workingDays` in `casework.timer-durations` (0 when it counts hours). */
export async function caseworkWorkingDays(tx: Tx, defs: DefinitionReader, timer: string): Promise<number> {
  const r = await defs.decide(tx, CASEWORK_TIMERS_TABLE, { timer });
  return Number(r.outputs[0]?.['workingDays'] ?? 0);
}

export async function caseworkHours(
  tx: Tx,
  defs: DefinitionReader,
  timer: string,
): Promise<{ hours: number; ref: string }> {
  const r = await defs.decide(tx, CASEWORK_TIMERS_TABLE, { timer });
  return { hours: Number(r.outputs[0]?.['hours'] ?? 0), ref: `${r.tableKey}@v${r.tableVersion}` };
}
