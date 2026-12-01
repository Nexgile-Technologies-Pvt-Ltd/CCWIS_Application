import { canOversee, RESTRICTED_READ } from '../../../common/access-scope.js';
import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
} from '@ccwis/contracts';
import {
  allegationFinding,
  assessment,
  caseRequest,
  contact,
  investigation,
  investigationParticipant,
} from '@ccwis/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Tx, ActorContext } from '../../../infrastructure/unit-of-work.js';
import { INVESTIGATION_EXPUNGED_READ } from '../investigation.api.js';

export type InvestigationRow = typeof investigation.$inferSelect;

/** Who is looking: the user and their data scope (increment 134). */
export type Viewer = Pick<ActorContext, 'userId' | 'access'>;

export async function loadInvestigation(tx: Tx, id: string): Promise<InvestigationRow> {
  const [row] = await tx.db
    .select()
    .from(investigation)
    .where(and(eq(investigation.id, id), isNull(investigation.deletedAt)));
  if (!row) throw new NotFoundError('Case not found');
  return row;
}

/** Closed records an appeal worker may read for retention review. */
const CLOSED = new Set(['completed', 'appeal-decided']);

export const EXPUNGED_READ = INVESTIGATION_EXPUNGED_READ;

/** Staff who approve or assign CPS cases see the cases in their data scope (increment 134, F2). */
export const INVESTIGATION_OVERSIGHT = ['investigation.case.approve', 'investigation.case.assign'];

/**
 * Who may see a CPS case: the assigned worker, the supervisor, the appeal worker, and staff who
 * approve or assign cases within their data scope (increment 134, F2: the case's team must be in the
 * scope their role grants for that permission; agency scope sees all, as before). Appeal workers
 * also read closed records for retention review. Everyone else is refused, whatever the UI shows (PR1).
 *
 * Increment 172 (CJAMS SuperUserExpungement TC001): an expunged record is closed to everyone, the
 * people once assigned included, except holders of `investigation.expunged.read`, who may open any
 * expunged record of the agency (the restricted check still applies).
 */
export function assertCanSee(row: InvestigationRow, actor: Viewer, capabilities: readonly string[]): void {
  if (row.status === 'expunged') {
    if (!capabilities.includes(EXPUNGED_READ)) throw new ForbiddenError('This record has been expunged.');
    return;
  }
  const involved = [row.workerId, row.supervisorId, row.appealWorkerId].includes(actor.userId);
  const oversight = canOversee(actor, capabilities, INVESTIGATION_OVERSIGHT, row.orgUnitId);
  // Appeal workers review closed records for retention and expungement (increment 6), not open casework.
  const retentionReview = capabilities.includes('appeal.case.use') && CLOSED.has(row.status);
  if (!involved && !oversight && !retentionReview)
    throw new ForbiddenError('This case is not assigned to you.');
}

/**
 * Increment 134 (F2-b): a case opened from a restricted report is seen only by its worker,
 * supervisor and appeal worker, and by holders of `case.restricted.read`; oversight alone is not
 * enough.
 */
export function canSeeRestricted(
  row: Pick<InvestigationRow, 'workerId' | 'supervisorId' | 'appealWorkerId'>,
  actor: Viewer,
  capabilities: readonly string[],
): boolean {
  return (
    [row.workerId, row.supervisorId, row.appealWorkerId].includes(actor.userId) ||
    capabilities.includes(RESTRICTED_READ)
  );
}

export async function saveInvestigation(
  tx: Tx,
  current: InvestigationRow,
  changes: Partial<InvestigationRow>,
): Promise<InvestigationRow> {
  const [row] = await tx.db
    .update(investigation)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(investigation.id, current.id), eq(investigation.version, current.version)))
    .returning();
  if (!row) throw new ConcurrencyConflictError('Someone else changed this case. Reload it and try again.');
  return row;
}

export function participants(tx: Tx, id: string) {
  return tx.db
    .select()
    .from(investigationParticipant)
    .where(and(eq(investigationParticipant.investigationId, id), isNull(investigationParticipant.deletedAt)));
}

export function contacts(tx: Tx, id: string) {
  return tx.db.select().from(contact).where(eq(contact.investigationId, id)).orderBy(asc(contact.occurredAt));
}

export function assessments(tx: Tx, id: string) {
  return (
    tx.db
      .select()
      .from(assessment)
      // Increment 147: a deleted draft is not on the case.
      .where(and(eq(assessment.investigationId, id), isNull(assessment.deletedAt)))
      .orderBy(asc(assessment.createdAt))
  );
}

export function findings(tx: Tx, id: string) {
  return tx.db.select().from(allegationFinding).where(eq(allegationFinding.investigationId, id));
}

export function requests(tx: Tx, id: string) {
  return tx.db
    .select()
    .from(caseRequest)
    .where(eq(caseRequest.investigationId, id))
    .orderBy(asc(caseRequest.createdAt));
}

/**
 * Increment 117 (CJAMS CPS-AR: "no formal finding"): findings and their elements and explanations
 * are recorded only on a pathway whose workflow completes on findings (IR), never on a family
 * assessment (AR).
 */
export async function assertFindingsAllowed(
  tx: Tx,
  defs: {
    workflowAt(
      tx: Tx,
      key: string,
      version: number,
    ): Promise<{ transitions: readonly { guards?: readonly string[] }[] }>;
  },
  row: InvestigationRow,
): Promise<void> {
  const definition = await defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
  if (!definition.transitions.some((t) => t.guards?.includes('findings-recorded')))
    throw new InvalidTransitionError('A family assessment ends with a summary, not findings.');
}
