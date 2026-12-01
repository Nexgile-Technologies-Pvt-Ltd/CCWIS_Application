import { startResponseTimer } from './case-response-timer.js';
import { assertAssignable } from '../../../common/access-scope.js';
import { recordTeam } from '../../../common/assign-candidates.js';
import { listedSubArea } from './program-sub-areas.js';
import { caseMember, serviceCase } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  PERSON_DIRECTORY,
  type PersonDirectory,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertVersion } from '../../../common/zod-body.js';
import { CASE_ASSIGNMENTS, type CaseAssignments } from '../../workflow/workflow.api.js';
import { endCaseAssignments, reopenCase, trackAssignment } from './case-assignment-hooks.js';
import { CourtLink } from './court-link.js';
import { CaseQuickPersons } from './case-quick-persons.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import {
  type OpenServiceCase,
  SERVICE_CASE_PORT_BINDING,
  type ServiceCasePortBinding,
} from '../../intake/intake.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  type PendingApproval,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { CASEWORK_EVENTS, type CaseworkCheck, SERVICE_CASE_RECORD } from '../casework.api.js';
import {
  assertCanSee,
  assertFamilyWorker,
  caseConfig,
  caseworkHours,
  loadCase,
  saveCase,
  type ServiceCaseRow,
} from './casework.store.js';
import { checkClosureRequest, type ClosureRequestInput } from './case-closure-extras.js';
import { closureChecksOf } from './service-case-closure-checks.js';
import { validatedForm } from './validated-form.js';

/** How report roles carry over to the service case (FD 03 adds child, parents and caregivers). */
const MEMBER_ROLE: Record<string, string> = {
  child: 'child',
  'alleged-victim': 'child',
  parent: 'parent',
  'alleged-maltreator': 'parent',
  caregiver: 'caregiver',
  // Video 10 validation (C-1.3): the card's initial-contact-caregiver mark on the service case.
  'initial-contact-caregiver': 'initial-contact-caregiver',
};

/**
 * The service case lifecycle (model2.json `rfs` stages 2 and 7): opened by an approved request for
 * services, assigned to a family worker, closed with supervisor approval, reopened on new information.
 */
@Injectable()
export class ServiceCaseService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(SERVICE_CASE_PORT_BINDING) private readonly binding: ServiceCasePortBinding,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    private readonly court: CourtLink,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    private readonly quickPersons: CaseQuickPersons,
  ) {}

  onModuleInit(): void {
    this.binding.bindServiceCase({
      open: (tx, input) => this.open(tx, input),
      cancel: (tx, id, reason) => this.cancel(tx, id, reason),
    });
    this.registry.register({
      kinds: ['casework.closure'],
      decide: (tx, r, d, n, a) => this.decideClosure(tx, r, d, n, a),
    });
  }

  /** Screen-in of a request for services opens the case "to be assigned" with the supervisor. */
  /** Opens a case; the confidential adoption case (increment 29) has no report behind it. */
  async open(
    tx: Tx,
    input: Omit<OpenServiceCase, 'reportId'> & { reportId: string | null },
  ): Promise<{ id: string; caseNumber: string }> {
    const config = await caseConfig(tx, this.defs, input.caseType);
    const { definition, version } = await this.defs.currentWorkflow(tx, config.workflowKey);
    const [row] = await tx.db
      .insert(serviceCase)
      .values({
        agencyId: tx.actor.agencyId,
        caseNumber: await this.numbering.next(tx, 'service-case'),
        reportId: input.reportId,
        status: definition.initial,
        caseType: input.caseType,
        workflowKey: config.workflowKey,
        workflowVersion: version,
        programArea: config.programArea,
        // Increment 145: an intake answer that is no sub area of the program keeps the default.
        subProgramArea:
          (await listedSubArea(tx, this.defs, config.programArea, input.subProgramArea)) ||
          config.subProgramArea ||
          null,
        supervisorId: input.supervisorId,
        openedAt: tx.now,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (!row) throw new Error('Insert returned nothing');
    for (const p of input.participants) {
      await tx.db.insert(caseMember).values({
        agencyId: tx.actor.agencyId,
        caseId: row.id,
        personId: p.personId,
        roles: [...new Set(p.roles.map((r) => MEMBER_ROLE[r] ?? 'other'))],
        personRole: p.personRole ?? null,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
    }
    await this.quickPersons.carry(tx, row.id, input.quickPersons); // Increment 190 (ROH-27)
    await this.programs.open(tx, {
      recordType: 'casework.service-case',
      recordId: row.id,
      personIds: input.participants.map((p) => p.personId),
      programArea: config.programArea,
      subProgramArea: row.subProgramArea,
    });
    await tx.audit({
      action: 'casework.case-opened',
      entityType: SERVICE_CASE_RECORD,
      entityId: row.id,
      after: { caseNumber: row.caseNumber, reportId: input.reportId, programArea: config.programArea },
    });
    await tx.publish({
      name: CASEWORK_EVENTS.opened,
      aggregateId: row.id,
      payload: { reportId: input.reportId },
    });
    // Increment 120 (CJAMS ASSIGNMENTS): the supervisor holds the case until a family worker is assigned.
    await trackAssignment(this.assignments, tx, row.id, input.supervisorId, 'supervisor');
    await startResponseTimer(this.timers, tx, row, config, input.responseHours); // increment 174
    if (input.workerId) await this.assignIn(tx, row, input.workerId, ['casework.case.assign']);
    return { id: row.id, caseNumber: row.caseNumber };
  }

  async cancel(tx: Tx, id: string, reason: string): Promise<void> {
    const row = await loadCase(tx, id);
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    planTransition(definition, row.status, 'cancel', {
      userId: tx.actor.userId,
      roles: ['intake.report.decide'],
    });
    await saveCase(tx, row, { status: 'cancelled', closureNote: reason });
    await this.timers.cancelAll(tx, id);
    // Increment 120: an overridden intake ends the case's assignments.
    await endCaseAssignments(this.assignments, this.programs, tx, id, 'case-cancelled');
    await this.approvals.cancelFor(tx, id);
    await tx.audit({
      action: 'casework.case-cancelled',
      entityType: SERVICE_CASE_RECORD,
      entityId: id,
      after: { reason },
    });
    await tx.publish({ name: CASEWORK_EVENTS.cancelled, aggregateId: id, payload: {} });
  }

  /**
   * Closes a case together with the record it serves (increment 74, Q62-1: the courtesy-supervision
   * case closes with its incoming ICPC request), under the workflow's `close-with-reference`
   * transition and the closer's roles. A case already closed is left alone.
   */
  async closeWith(tx: Tx, id: string, note: string, actor: Actor): Promise<boolean> {
    const row = await loadCase(tx, id);
    if (row.status === 'closed' || row.status === 'cancelled') return false;
    let definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    let version = row.workflowVersion;
    if (!definition.transitions.some((t) => t.action === 'close-with-reference'))
      ({ definition, version } = await this.defs.currentWorkflow(tx, row.workflowKey));
    const plan = planTransition(definition, row.status, 'close-with-reference', actor);
    await saveCase(tx, row, {
      status: plan.to,
      closedAt: tx.now,
      closureNote: note,
      workflowVersion: version,
    });
    await this.timers.cancelAll(tx, id);
    await this.approvals.cancelFor(tx, id);
    // Increment 120: closing with a reference also ends the assignments.
    await endCaseAssignments(this.assignments, this.programs, tx, id, 'case-closed');
    await tx.audit({
      action: 'casework.case-closed',
      entityType: SERVICE_CASE_RECORD,
      entityId: id,
      after: { note, with: 'reference' },
    });
    await tx.publish({ name: CASEWORK_EVENTS.closed, aggregateId: id, payload: {} });
    return true;
  }

  /** The supervisor assigns (or reassigns) the family worker; a new worker replaces the old (FD 03). */
  assign(actor: ActorContext, id: string, workerId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      // Increment 138: an assigner limited to a unit assigns within it.
      assertAssignable(actor, 'casework.case.assign', workerId, await this.users.homeUnit(tx, workerId));
      return this.assignIn(tx, await loadCase(tx, id), workerId, caps);
    });
  }

  /**
   * Assigns the case's worker; increment 145 (Assign Service Case): with `team`, every chosen worker
   * is recorded with their responsibility instead of the one family-worker assignment.
   */
  async assignIn(
    tx: Tx,
    row: ServiceCaseRow,
    workerId: string,
    caps: readonly string[],
    team?: readonly { userId: string; responsibility: string }[],
  ) {
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    const plan = planTransition(definition, row.status, 'assign', { userId: tx.actor.userId, roles: caps });
    const firstStart = !row.serviceStartOn;
    const updated = await saveCase(tx, row, {
      status: plan.to,
      familyWorkerId: workerId,
      orgUnitId: await this.users.homeUnit(tx, workerId), // increment 133: the worker's team
      ...(firstStart ? { serviceStartOn: await this.calendar.today(tx) } : {}),
    });
    const config = await caseConfig(tx, this.defs, row.caseType);
    if (firstStart && config.serviceTimer) {
      const cihs = await caseworkHours(tx, this.defs, config.serviceTimer);
      await this.timers.start(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: row.id,
        key: config.serviceTimer,
        label: `${config.serviceTimerLabel} · ${row.caseNumber}`,
        dueAt: addHours(tx.now, cihs.hours),
        ownerUserId: workerId,
        ruleRef: cihs.ref,
      });
    } else if (!firstStart) {
      await this.timers.reassign(tx, row.id, workerId);
    }
    // Increment 120: one family worker at a time; a new one ends the old (CJAMS FD 03).
    if (team) await recordTeam(tx, this.assignments, SERVICE_CASE_RECORD, row.id, team);
    else await trackAssignment(this.assignments, tx, row.id, workerId, 'family');
    await tx.audit({
      action: 'casework.case-assigned',
      entityType: SERVICE_CASE_RECORD,
      entityId: row.id,
      before: { familyWorkerId: row.familyWorkerId, status: row.status },
      after: { familyWorkerId: workerId, status: plan.to, ...(team ? { team } : {}) },
    });
    await tx.publish({ name: CASEWORK_EVENTS.assigned, aggregateId: row.id, payload: { workerId } });
    return updated;
  }

  /** The closure record the case needs before closure is requested (FD 03 closure checklist). */
  saveClosure(actor: ActorContext, id: string, answers: FormResponse, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      assertFamilyWorker(row, actor.userId, caps);
      // Increment 132 (F4 phase 1): an If-Match names the case version the worker opened.
      assertVersion(row.version, ver, 'case');
      const config = await caseConfig(tx, this.defs, row.caseType);
      const { definition, version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        config.closureForm,
        answers,
      );
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: SERVICE_CASE_RECORD,
        subjectId: id,
        answers,
      });
      const updated = await saveCase(tx, row, { closureResponseId: responseId });
      await tx.audit({
        action: 'casework.closure-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: id,
        after: {},
      });
      return updated;
    });
  }

  /** Closure prerequisites, evaluated live; the same answers are the workflow guards. */
  /** The closure checklist (split out to service-case-closure-checks.ts, increment 138). */
  closureChecks(tx: Tx, row: ServiceCaseRow): Promise<CaseworkCheck[]> {
    return closureChecksOf(tx, this.defs, this.court, row, this.persons);
  }

  /**
   * CJAMS Status/Decision, then the Case Closure Checklist and CONFIRM CLOSURE (v3 45m04s–45m36s):
   * the request goes to the chosen supervisor; the case reads "Open" until approval (workflow v7).
   */
  requestClosure(actor: ActorContext, id: string, caps: readonly string[], input: ClosureRequestInput) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      assertFamilyWorker(row, actor.userId, caps);
      const checks = await this.closureChecks(tx, row);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(
        definition,
        row.status,
        'request-closure',
        { userId: actor.userId, roles: caps },
        (g) => checks.find((c) => c.key === g)?.met ?? false,
      );
      // Increment 93 (CJAMS Status/Decision): the decision and the supervisor it goes to.
      await checkClosureRequest(tx, this.codes, this.users, actor.userId, input);
      const updated = await saveCase(tx, row, { status: plan.to, closureDecision: input.decision });
      const due = await caseworkHours(tx, this.defs, 'closure-approval');
      const label = async (table: string, key: string) => (await this.codes.labelOf(tx, table, key)) ?? key;
      await this.approvals.submit(tx, {
        subjectType: SERVICE_CASE_RECORD,
        subjectId: id,
        recordType: SERVICE_CASE_RECORD,
        recordId: id,
        kind: 'casework.closure',
        title: `Case closure · ${row.caseNumber}`,
        // Increment 156 (CJAMS Decision tab row): "Closed / Close case" and the Review Comments.
        summary: `${await label('closure-status', input.status)} / ${await label('closure-decision', input.decision)}`,
        dueAt: addHours(tx.now, due.hours),
        assignedTo: input.supervisorId ?? null,
        details: {
          status: input.status,
          recommendation: input.decision,
          ...(input.comments ? { comments: input.comments } : {}),
        },
      });
      await tx.audit({
        action: 'casework.closure-requested',
        entityType: SERVICE_CASE_RECORD,
        entityId: id,
        before: { status: row.status },
        after: {
          status: plan.to,
          closureStatus: input.status,
          decision: input.decision,
          comments: input.comments ?? null,
        },
      });
      await tx.publish({ name: CASEWORK_EVENTS.closureRequested, aggregateId: id, payload: {} });
      return updated;
    });
  }

  private async decideClosure(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const row = await loadCase(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    if (decision === 'return') {
      const plan = planTransition(definition, row.status, 'reject-closure', actor);
      await saveCase(tx, row, { status: plan.to });
      await tx.audit({
        action: 'casework.closure-returned',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.id,
        after: { status: plan.to, note },
      });
      return;
    }
    const plan = planTransition(definition, row.status, 'approve-closure', actor);
    assertCanApprove(definition, 'approve-closure', request.submittedBy, actor);
    await saveCase(tx, row, { status: plan.to, closedAt: tx.now, closureNote: note ?? null });
    await this.timers.cancelAll(tx, row.id);
    // Increment 120 (CJAMS FD 03: closing end-dates every worker assignment, family worker included).
    await endCaseAssignments(this.assignments, this.programs, tx, row.id, 'case-closed');
    await tx.audit({
      action: 'casework.case-closed',
      entityType: SERVICE_CASE_RECORD,
      entityId: row.id,
      before: { status: row.status },
      after: { status: plan.to, note },
    });
    await tx.publish({ name: CASEWORK_EVENTS.closed, aggregateId: row.id, payload: {} });
  }

  /** Reopen on new information; the case goes back to "to be assigned" (FD 03). */
  reopen(actor: ActorContext, id: string, reason: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      assertCanSee(row, actor, caps);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(definition, row.status, 'reopen', { userId: actor.userId, roles: caps });
      return reopenCase(tx, this.assignments, row, plan.to, reason);
    });
  }
}
