import { ValidationError } from '@ccwis/contracts';
import { icpcIncoming } from '@ccwis/db';
import type { Actor } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICPC_INCOMING_RECORD } from '../icpc.api.js';
import { icpcSetting } from './icpc-requests.js';

type Row = typeof icpcIncoming.$inferSelect;

/** Who may supervise a courtesy-supervision case: the supervisors who assign case workers. */
export const CASE_SUPERVISOR = 'casework.case.assign';
const SUPERVISION_TIMER = 'icpc-supervision-report-due';

/**
 * Courtesy supervision of a child another state placed here under ICPC (increment 62, Q50-1 and
 * Q50-2). When the agency approves the placement (and `icpc.settings` courtesy-case is `yes`), the
 * child gets a person record and a courtesy-supervision service case: the local worker is its worker
 * and the supervisor the administrator chose. Visits are then recorded as contacts on the case,
 * under the usual contact rules. Supervision reports are due every `supervision-report-days`
 * (`icpc.timeframes`); each report starts the next due date.
 */
@Injectable()
export class IcpcCourtesy {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  async enabled(tx: Tx): Promise<boolean> {
    return (await icpcSetting(this.defs, tx, 'courtesy-case')) === 'yes';
  }

  supervisors(tx: Tx) {
    return this.users.withCapability(tx, CASE_SUPERVISOR);
  }

  /** On approval: the person record and the case, linked to the incoming request. */
  async open(tx: Tx, row: Row, supervisorId: string | undefined): Promise<void> {
    if (!(await this.enabled(tx)) || row.serviceCaseId) return;
    const message = 'Choose the supervisor of the courtesy supervision case.';
    if (!supervisorId || !(await this.supervisors(tx)).some((u) => u.id === supervisorId))
      throw new ValidationError(message, [{ field: 'supervisorId', code: 'INVALID', message }]);
    const child = await this.persons.register(tx, {
      givenName: row.childGivenName,
      familyName: row.childFamilyName,
      birthDate: row.childBirthDate,
      reason: `Child placed here by ${row.sendingState} under ICPC request ${row.requestNumber}`,
    });
    const opened = await this.cases.openWithoutReport(tx, {
      caseType: 'courtesy-supervision',
      supervisorId,
      ...(row.assignedTo ? { workerId: row.assignedTo } : {}),
      participants: [{ personId: child.id, roles: ['child'] }],
    });
    await tx.db
      .update(icpcIncoming)
      .set({ personId: child.id, serviceCaseId: opened.id, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(icpcIncoming.id, row.id));
    await tx.audit({
      action: 'icpc.courtesy-case-opened',
      entityType: ICPC_INCOMING_RECORD,
      entityId: row.id,
      after: { personId: child.id, serviceCaseId: opened.id, caseNumber: opened.caseNumber },
    });
  }

  /** The next supervision report due date, for the assigned worker (Q50-2). */
  async scheduleReport(tx: Tx, row: Row): Promise<void> {
    await this.timers.satisfy(tx, row.id, SUPERVISION_TIMER);
    const days = Number(
      (await this.defs.decide(tx, 'icpc.timeframes', { setting: 'supervision-report-days' })).outputs[0]?.[
        'days'
      ] ?? 0,
    );
    if (!days || !row.assignedTo) return;
    await this.timers.start(tx, {
      recordType: ICPC_INCOMING_RECORD,
      recordId: row.id,
      key: SUPERVISION_TIMER,
      label: `ICPC supervision report due · ${row.requestNumber}`,
      dueAt: addHours(tx.now, days * 24),
      ownerUserId: row.assignedTo,
      ruleRef: 'icpc.timeframes#supervision-report',
    });
  }

  /**
   * Q62-1 (increment 74): closing the incoming request closes its courtesy-supervision case when
   * `icpc.settings` close-courtesy-case is `yes`; the timers and pending approvals of the case end.
   */
  async close(tx: Tx, row: Row, reason: string, actor: Actor): Promise<void> {
    if (!row.serviceCaseId) return;
    if ((await icpcSetting(this.defs, tx, 'close-courtesy-case')) !== 'yes') return;
    const note = `Closed with ICPC request ${row.requestNumber}: ${reason}`.slice(0, 2000);
    if (!(await this.cases.closeWith(tx, row.serviceCaseId, note, actor))) return;
    await tx.audit({
      action: 'icpc.courtesy-case-closed',
      entityType: ICPC_INCOMING_RECORD,
      entityId: row.id,
      after: { serviceCaseId: row.serviceCaseId },
    });
  }
}
