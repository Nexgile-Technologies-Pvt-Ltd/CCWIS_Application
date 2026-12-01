import { ValidationError } from '@ccwis/contracts';
import { caseAssessment, caseMember, serviceLog } from '@ccwis/db';
import { Controller, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { type CaseworkCheck, type CaseworkCourtPort, SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, members, type ServiceCaseRow } from './casework.store.js';

/** The case's service logs, oldest first. */
export function serviceLogsOf(tx: Tx, caseId: string) {
  return tx.db
    .select()
    .from(serviceLog)
    .where(and(eq(serviceLog.caseId, caseId), isNull(serviceLog.deletedAt)))
    .orderBy(asc(serviceLog.plannedStart));
}

/**
 * CJAMS closure checklist items (increment 93), each switchable in casework.closure-settings:
 * everyone on the case confirmed, and every service log with its actual start and end.
 */
export async function closureChecksCjams(
  tx: Tx,
  defs: DefinitionReader,
  row: ServiceCaseRow,
  court: Pick<CaseworkCourtPort, 'openCustodyOnCase'>,
): Promise<CaseworkCheck[]> {
  const on = async (setting: string) =>
    (await defs.decide(tx, 'casework.closure-settings', { setting, caseType: row.caseType })).outputs[0]?.[
      'value'
    ] !== false;
  const people = await members(tx, row.id);
  const confirmed = people.filter((p) => p.confirmedAt).length;
  const logs = await serviceLogsOf(tx, row.id);
  const open = logs.filter((l) => !l.actualStart || !l.actualEnd).length;
  const confirmRequired = await on('persons-confirmed');
  const logsRequired = await on('service-logs-complete');
  // Increment 121 (CJAMS closure checklist items 1 and 2): no open custody that keeps the child with
  // the agency (casework.closure-custody, by custodian), and no assessment waiting for approval.
  const custody = [];
  for (const c of await court.openCustodyOnCase(tx, row.id)) {
    const blocks = (await defs.decide(tx, 'casework.closure-custody', { custodian: c.custodian })).outputs[0];
    if (blocks?.['blocks'] === true) custody.push(c);
  }
  const pending = await tx.db
    .select({ id: caseAssessment.id })
    .from(caseAssessment)
    .where(and(eq(caseAssessment.caseId, row.id), eq(caseAssessment.status, 'submitted')));
  return [
    {
      key: 'no-open-custody',
      label: 'No child is still in the legal custody of the agency or another public agency',
      met: custody.length === 0,
      detail: custody.length ? `${custody.length} open custody record(s)` : 'None open',
    },
    {
      key: 'assessments-decided',
      label: 'No assessment is waiting for supervisor approval',
      met: pending.length === 0,
      detail: pending.length ? `${pending.length} waiting` : 'None waiting',
    },
    {
      key: 'persons-confirmed',
      label: 'Everyone on the case is confirmed',
      met: !confirmRequired || confirmed === people.length,
      detail: confirmRequired ? `${confirmed} of ${people.length} confirmed` : 'Not required',
    },
    {
      key: 'service-logs-complete',
      label: 'Every service log has its actual start and end',
      met: !logsRequired || open === 0,
      detail: logsRequired
        ? open
          ? `${open} of ${logs.length} without actual dates`
          : `${logs.length} complete`
        : 'Not required',
    },
  ];
}

/** Confirming case members (increment 93; CJAMS service case). The service log moved to service-log.ts (237). */
@Injectable()
export class CaseClosureExtrasService {
  constructor(private readonly uow: UnitOfWork) {}

  confirm(actor: ActorContext, caseId: string, personId: string, caps: readonly string[]) {
    return this.work(actor, caseId, caps, async (tx) => {
      const [m] = await tx.db
        .select()
        .from(caseMember)
        .where(
          and(eq(caseMember.caseId, caseId), eq(caseMember.personId, personId), isNull(caseMember.deletedAt)),
        );
      if (!m) throw new ValidationError('That person is not on this case.');
      if (m.confirmedAt) return;
      await tx.db
        .update(caseMember)
        .set({ confirmedAt: tx.now, confirmedBy: actor.userId, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(caseMember.id, m.id));
      await tx.audit({
        action: 'casework.member-confirmed',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { personId },
      });
    });
  }

  private work(actor: ActorContext, caseId: string, caps: readonly string[], fn: (tx: Tx) => Promise<void>) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open' && row.status !== 'closure-requested')
        throw new ValidationError('The case is not open.');
      await fn(tx);
      return { id: caseId };
    });
  }
}

@Controller('casework')
export class CaseClosureExtrasController {
  constructor(private readonly extras: CaseClosureExtrasService) {}

  @Post('cases/:id/members/:personId/confirm')
  @RequirePermission('casework.case.use', 'use')
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.extras.confirm(a, id, personId, capabilitiesOf(p.permissions));
  }
}

/** What the CJAMS Status/Decision dialog sends (increment 93; increment 156: Status and comments). */
export interface ClosureRequestInput {
  readonly status: string;
  readonly decision: string;
  readonly supervisorId?: string | undefined;
  readonly comments?: string | undefined;
}

/**
 * Increment 93 (CJAMS closure Status/Decision): the decision is a code; the supervisor approves
 * service cases. Increment 156 (v3 45m04s–45m24s): Status* and Decision* are both required codes.
 */
export async function checkClosureRequest(
  tx: Tx,
  codes: CodeTableReader,
  users: UserDirectory,
  actorId: string,
  input: ClosureRequestInput,
): Promise<void> {
  await assertCodes(tx, codes, [
    { field: 'status', table: 'closure-status', value: input.status },
    { field: 'decision', table: 'closure-decision', value: input.decision },
  ]);
  await checkSupervisor(tx, users, actorId, input.supervisorId);
}

/** The supervisor a worker sends something to approves service cases and is not the worker (PR3). */
export async function checkSupervisor(
  tx: Tx,
  users: UserDirectory,
  actorId: string,
  supervisorId: string | undefined,
): Promise<void> {
  if (!supervisorId) return;
  const approvers = await users.withCapability(tx, 'casework.case.approve');
  if (supervisorId === actorId || !approvers.some((u) => u.id === supervisorId)) {
    const message = 'Choose a supervisor who approves service cases.';
    throw new ValidationError(message, [{ field: 'supervisorId', code: 'INVALID', message }]);
  }
}
