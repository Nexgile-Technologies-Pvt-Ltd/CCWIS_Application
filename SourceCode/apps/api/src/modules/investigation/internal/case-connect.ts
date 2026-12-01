import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { assessment, caseRequest, investigation } from '@ccwis/db';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';

/**
 * Increment 225 (OOH-D-1, 2, 5): the Case Connect pieces of the CPS case requests
 * (case-items.service.ts): the dialog's facts, the review link and the Unsafe precondition.
 */

/** Approval subject of a Case Connect request (increment 117: the kind is in the subject). */
const CASE_CONNECT_SUBJECT = 'investigation.case-request.service-connection';
const SERVICE_CONNECTION = 'service-connection';
/**
 * OOH-D-2 (Q-1): only a safety assessment the supervisor accepted (or one whose template needs no
 * review) counts as the Unsafe precondition; one still waiting for review does not.
 */
const COMPLETED_ASSESSMENT = ['approved', 'completed'];

export const UNSAFE_REQUIRED =
  'Case Connect needs a safety assessment with the outcome Child Unsafe, accepted by the supervisor.';

/** What the Case Connect dialog needs to know about a CPS case. */
export interface CaseConnectStatus {
  readonly connected: { id: string; caseNumber: string; status: string } | null;
  /** The Case Connect request waiting for the supervisor, if any. */
  readonly request: {
    id: string;
    note: string;
    /** The case the worker suggested (increment 178); null for a new one. */
    existingCaseId: string | null;
    submittedBy: string;
    submittedAt: string;
    mine: boolean;
  } | null;
  /** An accepted safety assessment with the outcome Unsafe exists on the report's CPS cases. */
  readonly unsafeAssessment: boolean;
  /** The agency requires it (`investigation.case-connect-prerequisites`). */
  readonly blocking: boolean;
  /** The family's open service cases the request may connect to instead of a new one. */
  readonly familyCases: readonly {
    id: string;
    caseNumber: string;
    status: string;
    county?: string | null;
    startOn?: string;
    endOn?: string | null;
  }[];
}

/** The case a Case Connect decision opened or linked. */
export interface CaseConnectResult {
  readonly serviceCaseId: string;
  readonly caseNumber: string;
  /** True for a new service case, false when an existing family case was connected. */
  readonly created: boolean;
  /** The case waits for a worker, so Assign Service Case is offered (Q-10). */
  readonly awaitingAssignment: boolean;
}

/**
 * The approval link of a case request. A Case Connect review opens the CPS case with the
 * supervisor's Case Connect dialog (`?connect=<request id>`) for a viewer who can read the case;
 * the other requests keep the case page.
 */
export function caseConnectLink(
  caseId: string,
  granted: readonly string[],
  subject?: { readonly subjectType: string; readonly subjectId: string },
): string | undefined {
  return subject?.subjectType === CASE_CONNECT_SUBJECT && granted.includes('investigation.case.read')
    ? `/app/investigation/cases/${caseId}?connect=${subject.subjectId}`
    : undefined;
}

/** The agency's setting: whether Case Connect needs the accepted Unsafe safety assessment. */
export async function connectBlocking(tx: Tx, defs: DefinitionReader): Promise<boolean> {
  const rule = await defs.decide(tx, 'investigation.case-connect-prerequisites', {
    check: 'unsafe-safe-c',
  });
  return rule.outputs[0]?.['blocking'] === true;
}

/** An accepted (or no-review) safety assessment with the outcome Unsafe on the report's CPS cases. */
export async function hasUnsafeChild(tx: Tx, reportId: string): Promise<boolean> {
  const [row] = await tx.db
    .select({ id: assessment.id })
    .from(assessment)
    .innerJoin(investigation, eq(investigation.id, assessment.investigationId))
    .where(
      and(
        eq(investigation.reportId, reportId),
        eq(assessment.result, 'unsafe'),
        inArray(assessment.status, COMPLETED_ASSESSMENT),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** The Case Connect request of the case waiting for the supervisor, as the dialog shows it. */
export async function pendingConnectRequest(
  tx: Tx,
  investigationId: string,
  userId: string,
): Promise<CaseConnectStatus['request']> {
  const [row] = await tx.db
    .select()
    .from(caseRequest)
    .where(
      and(
        eq(caseRequest.investigationId, investigationId),
        eq(caseRequest.kind, SERVICE_CONNECTION),
        eq(caseRequest.status, 'submitted'),
      ),
    )
    .orderBy(desc(caseRequest.createdAt))
    .limit(1);
  return row
    ? {
        id: row.id,
        note: row.note,
        existingCaseId: row.toValue,
        submittedBy: row.createdBy,
        submittedAt: row.createdAt.toISOString(),
        mine: row.createdBy === userId,
      }
    : null;
}

/** The Case Connect request a supervisor decides: of this case, and still waiting. */
export async function connectRequestToDecide(tx: Tx, investigationId: string, requestId: string) {
  const [row] = await tx.db
    .select()
    .from(caseRequest)
    .where(and(eq(caseRequest.id, requestId), eq(caseRequest.investigationId, investigationId)));
  if (!row || row.kind !== SERVICE_CONNECTION) throw new NotFoundError('Request not found');
  if (row.status !== 'submitted') throw new InvalidTransitionError('This request has already been decided');
  return row;
}

/** The supervisor's choice (a new case: null, or a family case) replaces the worker's suggestion. */
export async function chooseConnectTarget(
  tx: Tx,
  row: { id: string; investigationId: string; toValue: string | null },
  existingCaseId: string | null,
): Promise<void> {
  if (existingCaseId === row.toValue) return;
  await tx.db
    .update(caseRequest)
    .set({ toValue: existingCaseId, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(eq(caseRequest.id, row.id));
  await tx.audit({
    action: 'investigation.service-connection-target-chosen',
    entityType: INVESTIGATION_RECORD,
    entityId: row.investigationId,
    after: { requestId: row.id, from: row.toValue, existingCaseId },
  });
}
